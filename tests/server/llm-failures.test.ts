import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  API_ROUTES,
  LLM_ROUTES,
  fromUpstreamResponse,
  type LabErrorCode,
  type LlmSuccess,
  type SessionInfo,
} from '@shared/index';
import {
  expectFailure,
  labFixture,
  sampleChat,
  sampleRequest,
  successOf,
  type LabResponse,
  type TestLab,
} from './helpers';

const fx = labFixture();
const { connection: CONNECTION, connectionTest: TEST, respond: RESPOND } = LLM_ROUTES;

const RECORDED_HINT =
  'Recorded mode replays Decision answers only. Switch to Live to use the chat model.';

const ok = (response: LabResponse): LlmSuccess => successOf<LlmSuccess>(response);

describe('POST /api/llm/respond: errors from the service', () => {
  const NOT_RETRIED: [status: number, code: LabErrorCode][] = [
    [400, 'bad_request'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [422, 'unprocessable'],
    [500, 'upstream_error'],
    [501, 'upstream_error'],
  ];

  it.each(NOT_RETRIED)('maps a %i to %s and does not retry it', async (status, code) => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({ status, body: { error: { message: 'The service said no' } } });

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), code);

    expect(error.status).toBe(status);
    expect(error.attempts).toBe(1);
    expect(error.detail).toBe('The service said no');
    expect(mock.calls).toHaveLength(1);
    expect(lab.sleeps).toEqual([]);
  });

  it('reports a wrong API key as unauthorized', async () => {
    const { lab, mock } = await fx.llmConnected({ auth: { kind: 'apiKey', apiKey: 'wrong-key' } });

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'unauthorized');

    expect(error.attempts).toBe(1);
    expect(mock.calls).toHaveLength(1);
  });

  it('words a 403 for the chat resource rather than for the Decision deployment', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({ status: 403 });

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'forbidden');

    expect(error.hint).toEqual(expect.any(String));
    expect(error.hint).not.toBe(fromUpstreamResponse(403, '').hint);
  });

  it('tells a missing deployment apart from a wrong endpoint', async () => {
    const missing = await fx.llmConnected({ deployment: 'not-deployed' });
    const lost = await fx.llmConnected();
    lost.mock.failNext({
      status: 404,
      body: { error: { code: '404', message: 'Resource not found' } },
    });

    const noDeployment = expectFailure(await missing.lab.post(RESPOND, sampleChat()), 'not_found');
    const noEndpoint = expectFailure(await lost.lab.post(RESPOND, sampleChat()), 'not_found');

    expect(noDeployment.status).toBe(404);
    expect(noEndpoint.status).toBe(404);
    expect(noDeployment.message).not.toBe(noEndpoint.message);
    expect(noDeployment.hint).not.toBe(noEndpoint.hint);
  });

  it('turns the details of a 422 into field-level issues', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({
      status: 422,
      body: {
        detail: [
          { type: 'value_error', loc: ['body', 'messages', 0, 'content'], msg: 'Bad content' },
          { type: 'missing', loc: ['body', 'model'], msg: 'Field required' },
        ],
      },
    });

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'unprocessable');

    expect(error.issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'upstream.value_error',
        path: 'messages.0.content',
      }),
      expect.objectContaining({ severity: 'error', code: 'upstream.missing', path: 'model' }),
    ]);
  });

  it('passes the request id of the service along', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({ status: 500, headers: { 'x-request-id': 'req-123' } });

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'upstream_error');

    expect(error.requestId).toBe('req-123');
  });

  it('keeps every error in the envelope the rest of the lab uses', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({ status: 500 });

    const response = await lab.post(RESPOND, sampleChat());

    expect(response.json).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'upstream_error' }),
    });
    expect(response.headers['content-type']).toMatch(/^application\/json/);
  });
});

describe('POST /api/llm/respond: why the service refused with a 400', () => {
  const FILTER_MESSAGE =
    "The response was filtered due to the prompt triggering Azure OpenAI's content management policy.";
  const KINDS: [name: string, body: unknown][] = [
    [
      'the content filter',
      {
        error: {
          code: 'content_filter',
          message: FILTER_MESSAGE,
          innererror: {
            code: 'ResponsibleAIPolicyViolation',
            content_filter_result: { hate: { filtered: true, severity: 'high' } },
          },
        },
      },
    ],
    [
      'the JSON schema',
      {
        error: {
          code: 'invalid_json_schema',
          message: "Invalid schema for response_format 'fraud': additionalProperties is required.",
          param: 'response_format',
        },
      },
    ],
    [
      'the length of the prompt',
      {
        error: {
          code: 'context_length_exceeded',
          message: "This model's maximum context length is 128000 tokens.",
          param: 'messages',
        },
      },
    ],
    [
      'something else',
      { error: { code: 'invalid_request_error', message: 'Something else is wrong.' } },
    ],
  ];

  it('gives each kind of 400 its own explanation', async () => {
    const { lab, mock } = await fx.llmConnected();
    const messages: string[] = [];
    const hints: string[] = [];

    for (const [, body] of KINDS) {
      mock.failNext({ status: 400, body });
      const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'bad_request');
      expect(error.status).toBe(400);
      expect(error.attempts).toBe(1);
      messages.push(error.message);
      hints.push(error.hint ?? '');
    }

    expect(new Set(messages).size).toBe(KINDS.length);
    expect(new Set(hints).size).toBe(KINDS.length);
    expect(mock.calls).toHaveLength(KINDS.length);
    expect(lab.sleeps).toEqual([]);
  });

  it('keeps what the service said about a filtered prompt', async () => {
    const { lab, mock } = await fx.llmConnected();
    const [, body] = KINDS[0] ?? [];
    mock.failNext({ status: 400, body });

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'bad_request');

    expect(error.detail).toBe(FILTER_MESSAGE);
  });

  it('explains a schema the service refuses when the real mock refuses it', async () => {
    const { lab, mock } = await fx.llmConnected();
    const open = { type: 'object', properties: { verdict: { type: 'string' } } };

    const error = expectFailure(
      await lab.post(
        RESPOND,
        sampleChat({ format: { type: 'json_schema', name: 'verdict', schema: open } }),
      ),
      'bad_request',
    );

    expect(error.status).toBe(400);
    expect(mock.calls).toHaveLength(1);
    expect(error.message).not.toBe(
      fromUpstreamResponse(400, '{"error":{"message":"Something else is wrong."}}').message,
    );
  });
});

describe('POST /api/llm/respond: retries', () => {
  it('waits for Retry-After on a 429 and then succeeds', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({
      status: 429,
      headers: { 'retry-after': '2' },
      body: { error: { message: 'Slow down' } },
    });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.timing.attempts).toBe(2);
    expect(lab.sleeps).toEqual([2000]);
    expect(mock.calls).toHaveLength(2);
  });

  it('prefers retry-after-ms when the service sends it', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({ status: 429, headers: { 'retry-after-ms': '250', 'retry-after': '9' } });

    ok(await lab.post(RESPOND, sampleChat()));

    expect(lab.sleeps).toEqual([250]);
  });

  it('caps a very long Retry-After', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({ status: 429, headers: { 'retry-after': '3600' } });

    ok(await lab.post(RESPOND, sampleChat()));

    expect(lab.sleeps).toEqual([30_000]);
  });

  it('gives up on a 429 after four attempts and says how long the service asked to wait', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({ status: 429, headers: { 'retry-after': '1' }, times: 10 });

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'rate_limited');

    expect(error.attempts).toBe(4);
    expect(error.status).toBe(429);
    expect(error.retryAfterMs).toBe(1000);
    expect(mock.calls).toHaveLength(4);
    expect(lab.sleeps).toEqual([1000, 1000, 1000]);
  });

  it('backs off exponentially with jitter on a 503 and then succeeds', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({ status: 503, times: 2 });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.timing.attempts).toBe(3);
    // baseMs 10 with random() = 0.5: 5 + 0.5 * 5, then 10 + 0.5 * 10.
    expect(lab.sleeps).toEqual([8, 15]);
  });

  it('reports a 503 that does not clear as upstream_error with the attempts made', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({ status: 503, times: 10 });

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'upstream_error');

    expect(error.status).toBe(503);
    expect(error.attempts).toBe(4);
    expect(lab.sleeps).toEqual([8, 15, 30]);
  });

  it.each([408, 502, 504])('retries a %i', async (status) => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({ status });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.timing.attempts).toBe(2);
  });

  it('stops after the number of attempts the operator allows', async () => {
    const { lab, mock } = await fx.llmConnected({ lab: { config: { retry: { maxAttempts: 2 } } } });
    mock.failNext({ status: 503, times: 10 });

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'upstream_error');

    expect(error.attempts).toBe(2);
    expect(lab.sleeps).toEqual([8]);
  });

  it('retries a dropped connection and reports a network error when it keeps happening', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({ destroy: true });
    const recovered = ok(await lab.post(RESPOND, sampleChat()));
    expect(recovered.timing.attempts).toBe(2);

    mock.failNext({ destroy: true, times: 10 });
    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'network');

    expect(error.attempts).toBe(4);
    expect(error.detail).toEqual(expect.any(String));
    expect(error.detail?.length).toBeGreaterThan(0);
  });

  it('reports a service that is not there as a network error', async () => {
    const { lab, mock } = await fx.llmConnected();
    await mock.close();

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'network');

    expect(error.attempts).toBe(4);
    expect(lab.sleeps).toEqual([8, 15, 30]);
  });

  it('times out a call that is never answered and says so', async () => {
    const { lab, mock } = await fx.llmConnected({
      lab: { config: { upstreamTimeoutMs: 100, retry: { maxAttempts: 1 } } },
    });
    mock.failNext({ hang: true });

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'timeout');

    expect(error.attempts).toBe(1);
    await vi.waitFor(() => expect(mock.inFlight).toBe(0));
  });

  it('applies the timeout to each attempt, so a later attempt can still succeed', async () => {
    const { lab, mock } = await fx.llmConnected({ lab: { config: { upstreamTimeoutMs: 150 } } });
    mock.failNext({ hang: true, times: 2 });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.timing.attempts).toBe(3);
    expect(body.timing.upstreamMs).toBeGreaterThanOrEqual(250);
    expect(lab.sleeps).toEqual([8, 15]);
  });

  it.each([301, 302, 303, 307, 308])(
    'does not follow a %i redirect, so credentials stay put',
    async (status) => {
      const { lab, mock } = await fx.llmConnected();
      const elsewhere = await fx.llmMock();
      mock.failNext({
        status,
        headers: { location: `${elsewhere.url}/secret-path?token=abc123` },
        body: '',
      });

      const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'upstream_error');

      expect(error.status).toBe(status);
      expect(error.attempts).toBe(1);
      expect(mock.calls).toHaveLength(1);
      expect(elsewhere.calls).toHaveLength(0);
      expect(JSON.stringify(error)).not.toMatch(/secret-path|abc123/);
    },
  );
});

describe('POST /api/llm/respond: secrets', () => {
  const KEY = 'sk-sentinel-4f9a2c71e0b8';

  it('never repeats an API key that an error message echoes', async () => {
    const { lab, mock } = await fx.llmConnected({
      mock: { apiKeys: [KEY] },
      auth: { kind: 'apiKey', apiKey: KEY },
    });
    mock.failNext({
      status: 401,
      body: { error: { message: `Incorrect API key provided: ${KEY}.` } },
    });

    const response = await lab.post(RESPOND, sampleChat());

    const error = expectFailure(response, 'unauthorized');
    expect(error.detail).toEqual(expect.any(String));
    expect(response.text).not.toContain(KEY);
    expect(lab.logs.join('\n')).not.toContain(KEY);
  });

  it('keeps the key out of an invalid_response detail', async () => {
    const { lab, mock } = await fx.llmConnected({
      mock: { apiKeys: [KEY] },
      auth: { kind: 'apiKey', apiKey: KEY },
    });
    mock.replyNext({ raw: { echoed: KEY } });

    const response = await lab.post(RESPOND, sampleChat());

    expectFailure(response, 'invalid_response');
    expect(response.text).not.toContain(KEY);
    expect(lab.logs.join('\n')).not.toContain(KEY);
  });

  it('sends the key to the service and nowhere else on a successful call', async () => {
    const { lab, mock } = await fx.llmConnected({
      mock: { apiKeys: [KEY] },
      auth: { kind: 'apiKey', apiKey: KEY },
    });

    const response = await lab.post(RESPOND, sampleChat());

    ok(response);
    expect(mock.calls[0]?.headers['api-key']).toBe(KEY);
    expect(mock.calls[0]?.rawBody).not.toContain(KEY);
    expect(response.text).not.toContain(KEY);
    expect(lab.logs.join('\n')).not.toContain(KEY);
  });
});

describe('POST /api/llm/respond: without a connection', () => {
  it('answers not_configured with a hint', async () => {
    const lab = await fx.lab();

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'not_configured');

    expect(error.hint).toEqual(expect.any(String));
    expect(error.hint).not.toBe(RECORDED_HINT);
  });

  it('is not configured by a Decision connection alone', async () => {
    const { lab, mock } = await fx.connected();

    expectFailure(await lab.post(RESPOND, sampleChat()), 'not_configured');

    expect(mock.calls).toHaveLength(0);
  });

  it('is not configured any more once the connection is cleared', async () => {
    const { lab, mock } = await fx.llmConnected();
    ok(await lab.post(RESPOND, sampleChat()));

    expect((await lab.del(CONNECTION)).status).toBe(200);

    expectFailure(await lab.post(RESPOND, sampleChat()), 'not_configured');
    expect(mock.calls).toHaveLength(1);
  });
});

describe('the chat model in Recorded mode', () => {
  const switchToRecorded = async (lab: TestLab) =>
    expect((await lab.put(API_ROUTES.mode, { mode: 'recorded' })).status).toBe(200);

  it.each([
    ['respond', RESPOND, sampleChat()],
    ['connection test', TEST, undefined],
  ])(
    'refuses %s with the Recorded mode hint and never calls the service',
    async (_name, route, body) => {
      const { lab, mock } = await fx.llmConnected();
      await switchToRecorded(lab);

      const error = expectFailure(await lab.post(route, body), 'not_configured');

      expect(error.hint).toBe(RECORDED_HINT);
      expect(mock.calls).toHaveLength(0);
    },
  );

  it('gives the Recorded mode hint even when no connection is set', async () => {
    const lab = await fx.lab();
    await switchToRecorded(lab);

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'not_configured');

    expect(error.hint).toBe(RECORDED_HINT);
  });

  it('works again after switching back to Live', async () => {
    const { lab, mock } = await fx.llmConnected();
    await switchToRecorded(lab);
    expectFailure(await lab.post(RESPOND, sampleChat()), 'not_configured');

    expect((await lab.put(API_ROUTES.mode, { mode: 'live' })).status).toBe(200);

    ok(await lab.post(RESPOND, sampleChat()));
    expect(mock.calls).toHaveLength(1);
  });

  it('still checks the request before the mode', async () => {
    const { lab, mock } = await fx.llmConnected();
    await switchToRecorded(lab);

    expectFailure(await lab.post(RESPOND, { messages: [] }), 'invalid_request');

    expect(mock.calls).toHaveLength(0);
  });

  it('lets the connection be managed in Recorded mode', async () => {
    const { lab } = await fx.llmConnected();
    await switchToRecorded(lab);

    const status = successOf<{ configured: boolean }>(await lab.get(CONNECTION));

    expect(status.configured).toBe(true);
    expect((await lab.del(CONNECTION)).status).toBe(200);
  });

  it('never records or replays a chat reply', async () => {
    const { lab, mock } = await fx.llmConnected();
    expect((await lab.post(API_ROUTES.recording, { enabled: true })).status).toBe(200);

    ok(await lab.post(RESPOND, sampleChat()));
    ok(await lab.post(RESPOND, sampleChat()));

    expect(mock.calls).toHaveLength(2);
    const session = successOf<SessionInfo>(await lab.get(API_ROUTES.session));
    expect(session.recording).toEqual({ enabled: true, recordedCount: 0, sampleCount: 0 });
    expect(fs.existsSync(path.join(lab.recordingsDir, 'user'))).toBe(false);
  });

  it('leaves Decision recordings alone when chat calls happen in between', async () => {
    const decision = await fx.mock();
    const { lab } = await fx.llmConnected();
    const connected = await lab.put(API_ROUTES.connection, {
      endpoint: decision.url,
      deployment: 'decision-dev',
      auth: { kind: 'apiKey', apiKey: 'test-key' },
    });
    expect(connected.status).toBe(200);
    expect((await lab.post(API_ROUTES.recording, { enabled: true })).status).toBe(200);

    successOf(await lab.post(API_ROUTES.decide, sampleRequest()));
    ok(await lab.post(RESPOND, sampleChat()));

    const session = successOf<SessionInfo>(await lab.get(API_ROUTES.session));
    expect(session.recording.recordedCount).toBe(1);
    const file = path.join(lab.recordingsDir, 'user', 'recordings.jsonl');
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('Is order A-1001');
  });
});
