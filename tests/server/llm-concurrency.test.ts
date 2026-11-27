import { describe, expect, it, vi } from 'vitest';
import { API_ROUTES, LLM_ROUTES, type LlmSuccess } from '@shared/index';
import {
  connectionInput,
  expectFailure,
  labFixture,
  sampleChat,
  sampleRequest,
  successOf,
  type LabResponse,
} from './helpers';

const fx = labFixture();
const RESPOND = LLM_ROUTES.respond;

const ok = (response: LabResponse): LlmSuccess => successOf<LlmSuccess>(response);
const settled = (pending: Promise<unknown>) =>
  pending.then(
    () => 'answered',
    () => 'aborted',
  );

describe('POST /api/llm/respond: concurrency', () => {
  it('never has more calls in flight than the configured limit', async () => {
    const { lab, mock } = await fx.llmConnected({
      lab: { config: { maxConcurrency: 2 } },
      mock: { latencyMs: 60 },
    });

    const responses = await Promise.all(
      Array.from({ length: 6 }, () => lab.post(RESPOND, sampleChat())),
    );
    const bodies = responses.map(ok);

    expect(mock.calls).toHaveLength(6);
    expect(mock.inFlightPeak).toBe(2);
    expect(bodies.some((body) => (body.timing.queuedMs ?? 0) > 0)).toBe(true);
  });

  it('runs one call at a time when the limit is 1', async () => {
    const { lab, mock } = await fx.llmConnected({
      lab: { config: { maxConcurrency: 1 } },
      mock: { latencyMs: 30 },
    });

    const responses = await Promise.all(
      Array.from({ length: 3 }, () => lab.post(RESPOND, sampleChat())),
    );

    responses.forEach(ok);
    expect(mock.inFlightPeak).toBe(1);
  });

  it('reports the time spent waiting for a turn apart from the time spent at the service', async () => {
    const { lab } = await fx.llmConnected({
      lab: { config: { maxConcurrency: 1 } },
      mock: { latencyMs: 40 },
    });

    const bodies = (
      await Promise.all(Array.from({ length: 3 }, () => lab.post(RESPOND, sampleChat())))
    ).map(ok);

    expect(bodies.filter((body) => (body.timing.queuedMs ?? 0) > 0).length).toBeGreaterThanOrEqual(
      2,
    );
    for (const { timing } of bodies) {
      expect(timing.attempts).toBe(1);
      expect(timing.totalMs).toBeGreaterThanOrEqual(
        (timing.upstreamMs ?? 0) + (timing.queuedMs ?? 0) - 2,
      );
    }
  });

  it('frees the slot when a call fails', async () => {
    const { lab, mock } = await fx.llmConnected({ lab: { config: { maxConcurrency: 1 } } });
    mock.failNext({ status: 401 });

    expectFailure(await lab.post(RESPOND, sampleChat()), 'unauthorized');
    ok(await lab.post(RESPOND, sampleChat()));

    expect(lab.lab.state.llmLimiter.active).toBe(0);
    expect(lab.lab.state.llmLimiter.queued).toBe(0);
  });

  it('frees the slot when a call times out', async () => {
    const { lab, mock } = await fx.llmConnected({
      lab: { config: { maxConcurrency: 1, upstreamTimeoutMs: 100, retry: { maxAttempts: 1 } } },
    });
    mock.failNext({ hang: true });

    expectFailure(await lab.post(RESPOND, sampleChat()), 'timeout');
    ok(await lab.post(RESPOND, sampleChat()));

    expect(lab.lab.state.llmLimiter.active).toBe(0);
    expect(lab.lab.state.llmLimiter.queued).toBe(0);
  });

  it('keeps one slot for a call that has to ask twice', async () => {
    const { lab, mock } = await fx.llmConnected({
      lab: { config: { maxConcurrency: 1 } },
      mock: { latencyMs: 20, rejectTemperature: true },
    });

    const responses = await Promise.all(
      Array.from({ length: 3 }, () => lab.post(RESPOND, sampleChat({ temperature: 0.2 }))),
    );

    responses.forEach((response) => expect(ok(response).timing.attempts).toBe(2));
    // Each request makes its second call before the next request starts its first.
    expect(
      mock.calls.map((call) => (call.body as Record<string, unknown>).temperature !== undefined),
    ).toEqual([true, false, true, false, true, false]);
    expect(mock.inFlightPeak).toBe(1);
  });

  it('makes the connection test wait for its turn like any other chat call', async () => {
    const { lab, mock } = await fx.llmConnected({
      lab: { config: { maxConcurrency: 1 } },
      mock: { latencyMs: 10_000 },
    });
    const controller = new AbortController();
    const first = settled(lab.post(RESPOND, sampleChat(), { signal: controller.signal }));
    await vi.waitFor(() => expect(mock.inFlight).toBe(1));
    mock.setLatency(0);
    const test = lab.post(LLM_ROUTES.connectionTest);
    await vi.waitFor(() => expect(lab.lab.state.llmLimiter.queued).toBe(1));
    expect(mock.calls).toHaveLength(1);

    controller.abort();
    await first;

    expect(successOf<{ ok: boolean }>(await test).ok).toBe(true);
    expect(mock.calls).toHaveLength(2);
  });
});

describe('POST /api/llm/respond: cancellation', () => {
  it('abandons the call to the service when the browser disconnects', async () => {
    const { lab, mock } = await fx.llmConnected({ mock: { latencyMs: 10_000 } });
    const controller = new AbortController();
    const pending = settled(lab.post(RESPOND, sampleChat(), { signal: controller.signal }));

    await vi.waitFor(() => expect(mock.inFlight).toBe(1));
    controller.abort();

    expect(await pending).toBe('aborted');
    await vi.waitFor(() => expect(mock.inFlight).toBe(0));
    expect(mock.calls).toHaveLength(1);
    expect(lab.sleeps).toEqual([]);
    await vi.waitFor(() => expect(lab.lab.state.llmLimiter.active).toBe(0));
  });

  it('drops a queued request the browser gave up on before it reached the service', async () => {
    const { lab, mock } = await fx.llmConnected({
      lab: { config: { maxConcurrency: 1 } },
      mock: { latencyMs: 10_000 },
    });
    const { llmLimiter } = lab.lab.state;
    const first = new AbortController();
    const second = new AbortController();
    const firstPending = settled(lab.post(RESPOND, sampleChat(), { signal: first.signal }));
    await vi.waitFor(() => expect(mock.inFlight).toBe(1));
    const secondPending = settled(lab.post(RESPOND, sampleChat(), { signal: second.signal }));
    await vi.waitFor(() => expect(llmLimiter.queued).toBe(1));

    second.abort();
    await secondPending;

    await vi.waitFor(() => expect(llmLimiter.queued).toBe(0));
    expect(mock.calls).toHaveLength(1);

    first.abort();
    await firstPending;
    await vi.waitFor(() => expect(mock.inFlight).toBe(0));
    mock.setLatency(0);
    ok(await lab.post(RESPOND, sampleChat()));
    expect(llmLimiter.active).toBe(0);
  });

  it('stops everything in flight when the app is closed', async () => {
    const { lab, mock } = await fx.llmConnected({ mock: { latencyMs: 10_000 } });
    const pending = settled(lab.post(RESPOND, sampleChat()));
    await vi.waitFor(() => expect(mock.inFlight).toBe(1));

    await lab.lab.close();

    await pending;
    await vi.waitFor(() => expect(mock.inFlight).toBe(0));
  });
});

describe('the chat model next to the Decision service', () => {
  it('does not wait behind a slow Decision batch', async () => {
    const decision = await fx.mock({ latencyMs: 10_000 });
    const { lab, mock } = await fx.llmConnected({ lab: { config: { maxConcurrency: 1 } } });
    expect((await lab.put(API_ROUTES.connection, connectionInput(decision))).status).toBe(200);
    const controller = new AbortController();
    const held = settled(
      lab.post(API_ROUTES.decide, sampleRequest(), { signal: controller.signal }),
    );
    await vi.waitFor(() => expect(decision.inFlight).toBe(1));

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.timing.queuedMs).toBe(0);
    expect(mock.calls).toHaveLength(1);
    expect(lab.lab.state.limiter.active).toBe(1);
    expect(lab.lab.state.llmLimiter.active).toBe(0);

    controller.abort();
    expect(await held).toBe('aborted');
    await vi.waitFor(() => expect(decision.inFlight).toBe(0));
  });

  it('does not hold up Decision calls while a chat call is slow', async () => {
    const decision = await fx.mock();
    const { lab, mock } = await fx.llmConnected({
      lab: { config: { maxConcurrency: 1 } },
      mock: { latencyMs: 10_000 },
    });
    expect((await lab.put(API_ROUTES.connection, connectionInput(decision))).status).toBe(200);
    const controller = new AbortController();
    const held = settled(lab.post(RESPOND, sampleChat(), { signal: controller.signal }));
    await vi.waitFor(() => expect(mock.inFlight).toBe(1));

    const answered = successOf(await lab.post(API_ROUTES.decide, sampleRequest()));

    expect(answered.timing.queuedMs).toBe(0);
    expect(decision.calls).toHaveLength(1);
    expect(lab.lab.state.llmLimiter.active).toBe(1);
    expect(lab.lab.state.limiter.active).toBe(0);

    controller.abort();
    expect(await held).toBe('aborted');
    await vi.waitFor(() => expect(mock.inFlight).toBe(0));
  });
});
