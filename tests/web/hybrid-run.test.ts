import { describe, expect, it } from 'vitest';
import {
  LlmRequestSchema,
  SavedRunSchema,
  labError,
  runFileName,
  type DatasetRecord,
  type EvalTask,
  type LlmRequest,
  type LlmSuccess,
  type RunConfig,
  type SavedRunRow,
} from '../../shared/index';
import { fail, succeed, type LabClient, type Result } from '../../web/src/api/client';
import { FATAL_STREAK } from '../../web/src/eval/runEvaluation';
import type { PoolClock } from '../../web/src/lib/pool';
import { makeSavedRun } from '../helpers/savedRun';
import { DEFAULT_SYSTEM_PROMPT } from '../../web/src/tabs/hybrid/llmPrompt';
import { FAILURE_MARKERS, classifyRow } from '../../web/src/tabs/hybrid/llmReply';
import {
  CHAT_RUN_NOTE,
  DEFAULT_CHAT_LABEL,
  chatRunFileName,
  costPerThousand,
  isChatModelRun,
  runLlmEvaluation,
  summarizeHealth,
  validReplyRate,
  type LlmRunOptions,
} from '../../web/src/tabs/hybrid/llmRun';

const BASE_TIME = Date.UTC(2026, 0, 15, 9, 15, 0);

const task: EvalTask = {
  datasetId: 'logistics-orders-at-booking',
  stateMode: 'template',
  stateTemplate: 'Order to {{city}}, declared {{declared_value_usd}} USD',
  stateFields: [],
  questions: { fraud: { type: 'noul', instructions: 'Is this order fraudulent?' } },
  targets: [{ kind: 'binary', question: 'fraud', labelColumn: 'is_fraud', positive: true }],
  sliceColumns: [],
  idColumn: 'order_id',
};

function makeRecords(count: number): DatasetRecord[] {
  return Array.from({ length: count }, (_, index) => ({
    order_id: `o${index + 1}`,
    city: index % 2 === 0 ? 'Rotterdam' : 'Antwerp',
    declared_value_usd: 100 + index,
    is_fraud: index % 5 === 0,
  }));
}

const GOOD = { fraud: { answer: true, confidence: 0.9 } };

function reply(overrides: Partial<LlmSuccess> = {}): LlmSuccess {
  return {
    ok: true,
    text: JSON.stringify(GOOD),
    json: GOOD,
    usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110 },
    timing: { upstreamMs: 80, totalMs: 95, attempts: 1 },
    model: { deployment: 'private-deployment', responseModel: 'private-model' },
    finishReason: 'stop',
    warnings: [],
    ...overrides,
  };
}

function answering(answer: boolean, confidence?: number): LlmSuccess {
  const json = { fraud: confidence === undefined ? { answer } : { answer, confidence } };
  return reply({ text: JSON.stringify(json), json });
}

const unreadable = (): LlmSuccess => reply({ text: 'Sure, it looks fine to me.', json: null });

type Respond = (call: number, body: LlmRequest) => Result<LlmSuccess> | Promise<Result<LlmSuccess>>;

/** A client that records each request. `call` counts from 1 in the order the requests were made. */
function fakeClient(respond: Respond = () => succeed(reply())): {
  client: Pick<LabClient, 'llm'>;
  calls: LlmRequest[];
} {
  const calls: LlmRequest[] = [];
  const client = {
    llm: async (body: LlmRequest) => {
      calls.push(body);
      return respond(calls.length, body);
    },
  } as unknown as Pick<LabClient, 'llm'>;
  return { client, calls };
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function ticks(count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) await tick();
}

function fakeClock(): PoolClock & { time: number } {
  const clock = {
    time: 0,
    now: () => clock.time,
    async sleep(ms: number, signal?: AbortSignal): Promise<void> {
      await tick();
      if (signal?.aborted) throw new Error('aborted');
      clock.time += ms;
    },
  };
  return clock;
}

const config = (overrides: Partial<RunConfig> = {}): RunConfig => ({
  concurrency: 1,
  requestsPerMinute: null,
  sampleSize: null,
  seed: null,
  wallMs: null,
  ...overrides,
});

function options(
  client: Pick<LabClient, 'llm'>,
  records: readonly DatasetRecord[],
  overrides: Partial<LlmRunOptions> = {},
): LlmRunOptions {
  return {
    client,
    task,
    records,
    config: config(),
    label: DEFAULT_CHAT_LABEL,
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    now: () => BASE_TIME,
    ...overrides,
  };
}

const PRICE = { inputPerMillionUsd: 1000, outputPerMillionUsd: 0 };

describe('runLlmEvaluation', () => {
  it('sends one structured request per record and saves a run that validates', async () => {
    const records = makeRecords(6);
    const { client, calls } = fakeClient();
    const outcome = await runLlmEvaluation(options(client, records, { runId: 'run-fixed' }));

    expect(calls).toHaveLength(6);
    expect(calls.every((body) => LlmRequestSchema.safeParse(body).success)).toBe(true);
    expect(calls.every((body) => body.format?.type === 'json_schema')).toBe(true);
    expect(
      calls.every((body) => body.meta?.label === 'Chat model' && !('temperature' in body)),
    ).toBe(true);
    expect(calls[0]?.messages[1]?.content).toContain('Order to Rotterdam, declared 100 USD');
    expect(calls[1]?.messages[1]?.content).toContain('Order to Antwerp, declared 101 USD');

    expect(outcome.stopReason).toBeNull();
    expect(outcome.stopCode).toBeNull();
    expect(outcome.end).toBe('completed');
    expect(outcome.counts).toMatchObject({
      total: 6,
      done: 6,
      answered: 6,
      failed: 0,
      inputTokens: 600,
      outputTokens: 60,
    });
    expect(outcome.run).toMatchObject({
      id: 'run-fixed',
      mode: 'live',
      label: 'Chat model',
      createdAt: '2026-01-15T09:15:00.000Z',
    });
    expect(outcome.run.rows.map((row) => row.id)).toEqual(['o1', 'o2', 'o3', 'o4', 'o5', 'o6']);
    expect(outcome.run.rows[0]).toMatchObject({
      latencyMs: 80,
      usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110 },
      answers: { fraud: { type: 'noul', probability: 0.9 } },
    });
    expect(outcome.health).toMatchObject({
      rows: 6,
      ok: 6,
      invalid: 0,
      refused: 0,
      truncated: 0,
      failed: 0,
      usageRows: 6,
      inputTokens: 600,
      outputTokens: 60,
      inputPerCall: 100,
      outputPerCall: 10,
      latencyP50Ms: 80,
      latencyP95Ms: 80,
      spendUsd: null,
    });
    expect(SavedRunSchema.safeParse(outcome.run).success).toBe(true);
  });

  it('keeps the connection details out of the run, because run files are shared', async () => {
    const { client } = fakeClient();
    const outcome = await runLlmEvaluation(options(client, makeRecords(3)));
    expect(JSON.stringify(outcome.run)).not.toMatch(
      /endpoint|api[-_ ]?key|bearer|authorization|credential|private-deployment|private-model/i,
    );
  });

  it('turns each reply into the probability of fraud from its own answer and confidence', async () => {
    const { client } = fakeClient((call) =>
      succeed(
        call === 1 ? answering(false, 0.8) : call === 2 ? answering(true, 0.8) : answering(true),
      ),
    );
    const outcome = await runLlmEvaluation(options(client, makeRecords(3)));
    expect(outcome.run.rows.map((row) => row.answers?.fraud)).toEqual([
      { type: 'noul', probability: 0.2 },
      { type: 'noul', probability: 0.8 },
      { type: 'noul', probability: 1 },
    ]);
  });

  it("puts the person's label, prompt and reply limit into every request", async () => {
    const { client, calls } = fakeClient();
    const outcome = await runLlmEvaluation(
      options(client, makeRecords(2), {
        label: '  Weekend run ',
        systemPrompt: 'Be brief.',
        maxOutputTokens: 900,
      }),
    );
    expect(outcome.run.label).toBe('Weekend run');
    for (const body of calls) {
      expect(body.meta).toEqual({ label: 'Weekend run' });
      expect(body.messages[0]).toEqual({ role: 'system', content: 'Be brief.' });
      expect(body.maxOutputTokens).toBe(900);
    }
  });

  it('names the run "Chat model" when the label is blank, and keeps a long label within the limit', async () => {
    const { client, calls } = fakeClient();
    const blank = await runLlmEvaluation(options(client, makeRecords(1), { label: '   ' }));
    expect(blank.run.label).toBe('Chat model');
    expect(calls[0]?.meta).toEqual({ label: 'Chat model' });
    const long = await runLlmEvaluation(
      options(client, makeRecords(1), { label: 'x'.repeat(250) }),
    );
    expect(long.run.label).toHaveLength(200);
    expect(SavedRunSchema.safeParse(long.run).success).toBe(true);
  });

  it('runs every record it is given and records that it was not a sample', async () => {
    const { client, calls } = fakeClient();
    const outcome = await runLlmEvaluation(
      options(client, makeRecords(12), { config: config({ concurrency: 2, seed: 7 }) }),
    );
    expect(calls).toHaveLength(12);
    expect(outcome.run.config).toMatchObject({ concurrency: 2, sampleSize: null, seed: null });
  });

  it('keeps the order of the rows when replies arrive out of order', async () => {
    const { client } = fakeClient(async (call) => {
      await ticks(4 - (call % 4));
      return succeed(reply());
    });
    const records = makeRecords(9);
    const outcome = await runLlmEvaluation(
      options(client, records, { config: config({ concurrency: 3 }) }),
    );
    expect(outcome.run.rows.map((row) => row.id)).toEqual(records.map((record) => record.order_id));
  });

  it('never has more requests in flight than the concurrency', async () => {
    let active = 0;
    let peak = 0;
    const { client } = fakeClient(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await tick();
      active -= 1;
      return succeed(reply());
    });
    const outcome = await runLlmEvaluation(
      options(client, makeRecords(12), { config: config({ concurrency: 3 }) }),
    );
    expect(peak).toBe(3);
    expect(outcome.run.rows).toHaveLength(12);
  });

  it('keeps to the requests-per-minute limit', async () => {
    const clock = fakeClock();
    const { client } = fakeClient();
    const outcome = await runLlmEvaluation(
      options(client, makeRecords(3), {
        config: config({ requestsPerMinute: 2 }),
        clock,
        now: () => BASE_TIME + clock.time,
      }),
    );
    expect(outcome.run.rows).toHaveLength(3);
    expect(clock.time).toBe(60_000);
    expect(outcome.run.config).toMatchObject({ requestsPerMinute: 2, wallMs: 60_000 });
  });

  it('reports progress after every row, and a broken listener does not break the run', async () => {
    const seen: number[] = [];
    const { client } = fakeClient();
    const outcome = await runLlmEvaluation(
      options(client, makeRecords(3), {
        onProgress: (progress) => {
          seen.push(progress.done);
          throw new Error('The listener broke.');
        },
      }),
    );
    expect(seen).toEqual([0, 1, 2, 3]);
    expect(outcome.run.rows).toHaveLength(3);
  });

  it('does not call the service for a record that lacks a field the state needs', async () => {
    const records = makeRecords(5).map((record, index) => {
      if (index !== 1 && index !== 3) return record;
      const { city: _city, ...rest } = record;
      return rest;
    });
    const { client, calls } = fakeClient();
    const outcome = await runLlmEvaluation(options(client, records));
    expect(calls).toHaveLength(3);
    expect(outcome.counts).toMatchObject({ total: 5, done: 5, answered: 3, failed: 2, notSent: 2 });
    expect(outcome.run.rows[1]).toMatchObject({
      id: 'o2',
      answers: null,
      error: { code: 'invalid_request' },
    });
    expect(outcome.run.rows[1]?.error?.message).toContain('city');
    expect(outcome.health).toMatchObject({ rows: 5, ok: 3, failed: 2 });
  });

  describe('a reply that is not an answer', () => {
    const mixed: Respond = (call) => {
      switch (call) {
        case 2:
          return succeed(unreadable());
        case 3:
          return succeed(
            reply({ text: '', json: null, warnings: ['The chat model refused to answer: "No."'] }),
          );
        case 4:
          return succeed(
            reply({ text: '{"fraud": {"answer": tr', json: null, finishReason: 'length' }),
          );
        case 5:
          return fail(labError('timeout', 'The request timed out.'));
        case 6:
          throw new Error('The network dropped.');
        default:
          return succeed(reply());
      }
    };

    it('is a failed row with a clear reason, never dropped and never given a default answer', async () => {
      const { client } = fakeClient(mixed);
      const outcome = await runLlmEvaluation(options(client, makeRecords(7)));

      expect(outcome.stopReason).toBeNull();
      expect(outcome.run.rows).toHaveLength(7);
      expect(outcome.counts).toMatchObject({ done: 7, answered: 2, failed: 5 });
      const [ok, invalid, refused, truncated, timedOut, thrown, last] = outcome.run.rows as [
        SavedRunRow,
        SavedRunRow,
        SavedRunRow,
        SavedRunRow,
        SavedRunRow,
        SavedRunRow,
        SavedRunRow,
      ];
      expect([ok, last].map(classifyRow)).toEqual(['ok', 'ok']);
      for (const row of [invalid, refused, truncated]) {
        expect(row.answers).toBeNull();
        expect(row.error?.code).toBe('invalid_response');
      }
      expect(invalid.error?.message.startsWith(FAILURE_MARKERS.invalid)).toBe(true);
      expect(refused.error?.message.startsWith(FAILURE_MARKERS.refused)).toBe(true);
      expect(refused.error?.message).toContain('"No."');
      expect(truncated.error?.message.startsWith(FAILURE_MARKERS.truncated)).toBe(true);
      expect([invalid, refused, truncated, timedOut, thrown].map(classifyRow)).toEqual([
        'invalid',
        'refused',
        'truncated',
        'failed',
        'failed',
      ]);
      expect(timedOut).toMatchObject({
        answers: null,
        error: { code: 'timeout' },
        latencyMs: null,
        usage: null,
      });
      expect(thrown).toMatchObject({
        answers: null,
        error: { code: 'internal', message: 'The network dropped.' },
      });
      expect(SavedRunSchema.safeParse(outcome.run).success).toBe(true);
    });

    it('is counted by kind in the health figures, and the first reason is kept', async () => {
      const { client } = fakeClient(mixed);
      const outcome = await runLlmEvaluation(options(client, makeRecords(7)));
      expect(outcome.health).toMatchObject({
        rows: 7,
        ok: 2,
        invalid: 1,
        refused: 1,
        truncated: 1,
        failed: 2,
        usageRows: 5,
        inputTokens: 500,
        outputTokens: 50,
      });
      expect(validReplyRate(outcome.health)).toBeCloseTo(2 / 5, 10);
      expect(outcome.firstError?.code).toBe('invalid_response');
      expect(outcome.firstError?.message.startsWith(FAILURE_MARKERS.invalid)).toBe(true);
    });

    it('still counts its tokens towards the spend, because the call was paid for', async () => {
      const { client, calls } = fakeClient(() => succeed(unreadable()));
      const outcome = await runLlmEvaluation(
        options(client, makeRecords(10), { price: PRICE, budgetUsd: 0.25 }),
      );
      // Each reply used 100 input tokens, which is $0.10 at this price.
      expect(calls).toHaveLength(3);
      expect(outcome.stopReason).toBe('budget');
      expect(outcome.counts.spentUsd).toBeCloseTo(0.3, 10);
    });

    it('does not count towards the run of failures that stops it', async () => {
      const { client } = fakeClient((call) =>
        call % 5 === 0
          ? succeed(unreadable())
          : fail(labError('not_configured', 'No chat model is set up.')),
      );
      const outcome = await runLlmEvaluation(options(client, makeRecords(20)));
      expect(outcome.stopReason).toBeNull();
      expect(outcome.run.rows).toHaveLength(20);
    });
  });

  describe('the budget', () => {
    it('stops starting rows once the spend reaches it, and keeps what finished', async () => {
      const { client, calls } = fakeClient();
      const outcome = await runLlmEvaluation(
        options(client, makeRecords(10), { price: PRICE, budgetUsd: 0.25 }),
      );
      expect(calls).toHaveLength(3);
      expect(outcome.stopReason).toBe('budget');
      expect(outcome.stopCode).toBeNull();
      expect(outcome.end).toBe('halted');
      expect(outcome.counts.spentUsd).toBeCloseTo(0.3, 10);
      expect(outcome.run.rows).toHaveLength(3);
      expect(outcome.run.notes?.startsWith(CHAT_RUN_NOTE)).toBe(true);
      expect(outcome.run.notes).toMatch(/Stopped after 3 of 10 planned rows/);
      expect(outcome.run.notes).toMatch(/budget/);
      expect(SavedRunSchema.safeParse(outcome.run).success).toBe(true);
    });

    it('counts the spend without stopping when there is no budget', async () => {
      const { client } = fakeClient();
      const outcome = await runLlmEvaluation(options(client, makeRecords(4), { price: PRICE }));
      expect(outcome.stopReason).toBeNull();
      expect(outcome.counts.spentUsd).toBeCloseTo(0.4, 10);
      expect(outcome.run.notes).toBe(CHAT_RUN_NOTE);
    });

    it('has no effect without a price, because nothing can be priced', async () => {
      const { client, calls } = fakeClient();
      const outcome = await runLlmEvaluation(options(client, makeRecords(4), { budgetUsd: 0.01 }));
      expect(calls).toHaveLength(4);
      expect(outcome.stopReason).toBeNull();
      expect(outcome.counts.spentUsd).toBeNull();
      expect(outcome.health.spendUsd).toBeNull();
    });

    it('prices input and output tokens separately', async () => {
      const { client } = fakeClient();
      const price = { inputPerMillionUsd: 2000, outputPerMillionUsd: 10_000 };
      const outcome = await runLlmEvaluation(options(client, makeRecords(4), { price }));
      // Per call: 100 input tokens is $0.20 and 10 output tokens is $0.10.
      expect(outcome.health.spendUsd).toBeCloseTo(1.2, 10);
      expect(outcome.counts.spentUsd).toBeCloseTo(1.2, 10);
      expect(costPerThousand(outcome.health)).toBeCloseTo(300, 8);
    });
  });

  describe('a connection that does not work', () => {
    it.each(['not_configured', 'unauthorized'] as const)(
      `stops after ${FATAL_STREAK} "%s" failures in a row, with one message and not a row per order`,
      async (code) => {
        const { client, calls } = fakeClient(() =>
          fail(labError(code, 'The chat model is not usable.')),
        );
        const outcome = await runLlmEvaluation(options(client, makeRecords(40)));

        expect(calls).toHaveLength(FATAL_STREAK);
        expect(outcome.stopReason).toBe('fatal_errors');
        expect(outcome.stopCode).toBe(code);
        expect(outcome.end).toBe('halted');
        expect(outcome.run.rows).toHaveLength(FATAL_STREAK);
        expect(outcome.counts).toMatchObject({
          total: 40,
          done: FATAL_STREAK,
          failed: FATAL_STREAK,
          answered: 0,
        });
        expect(outcome.firstError).toEqual({ code, message: 'The chat model is not usable.' });
        expect(outcome.run.notes?.match(/requests in a row/g)).toHaveLength(1);
        expect(outcome.run.notes).toContain(`${FATAL_STREAK} requests in a row`);
        expect(outcome.run.notes).toContain(`"${code}"`);
        expect(outcome.health).toMatchObject({ rows: FATAL_STREAK, ok: 0, failed: FATAL_STREAK });
      },
    );

    it('does not stop for failures that are about one request', async () => {
      const { client } = fakeClient(() => fail(labError('timeout', 'The request timed out.')));
      const outcome = await runLlmEvaluation(options(client, makeRecords(12)));
      expect(outcome.stopReason).toBeNull();
      expect(outcome.counts).toMatchObject({ done: 12, failed: 12 });
    });

    it('starts the count again after a reply', async () => {
      const { client } = fakeClient((call) =>
        call % 5 === 0 ? succeed(reply()) : fail(labError('forbidden', 'No access.')),
      );
      const outcome = await runLlmEvaluation(options(client, makeRecords(20)));
      expect(outcome.stopReason).toBeNull();
      expect(outcome.counts).toMatchObject({ done: 20, answered: 4, failed: 16 });
    });
  });

  describe('cancelling', () => {
    it('keeps the rows that finished and drops the one that was cancelled in flight', async () => {
      const controller = new AbortController();
      const { client, calls } = fakeClient((call) => {
        if (call < 3) return succeed(reply());
        controller.abort();
        return fail(labError('cancelled', 'The request was cancelled.'));
      });
      const outcome = await runLlmEvaluation(
        options(client, makeRecords(8), { signal: controller.signal }),
      );

      expect(calls).toHaveLength(3);
      expect(outcome.stopReason).toBe('cancelled');
      expect(outcome.end).toBe('aborted');
      expect(outcome.run.rows.map((row) => row.id)).toEqual(['o1', 'o2']);
      expect(outcome.counts).toMatchObject({ total: 8, done: 2, answered: 2, failed: 0 });
      expect(outcome.health.rows).toBe(2);
      expect(outcome.run.notes).toMatch(/Stopped after 2 of 8 planned rows/);
      expect(isChatModelRun(outcome.run)).toBe(true);
      expect(SavedRunSchema.safeParse(outcome.run).success).toBe(true);
    });

    it('does not start anything when it is already cancelled', async () => {
      const controller = new AbortController();
      controller.abort();
      const { client, calls } = fakeClient();
      const outcome = await runLlmEvaluation(
        options(client, makeRecords(3), { signal: controller.signal }),
      );
      expect(calls).toHaveLength(0);
      expect(outcome.stopReason).toBe('cancelled');
      expect(outcome.run.rows).toEqual([]);
      expect(outcome.health).toMatchObject({ rows: 0, ok: 0, spendUsd: null });
    });
  });

  it('measures latency as the call time the server saw, else the whole request time', async () => {
    const { client } = fakeClient((call) =>
      succeed(
        call === 1 ? reply({ timing: { upstreamMs: null, totalMs: 95, attempts: 1 } }) : reply(),
      ),
    );
    const outcome = await runLlmEvaluation(options(client, makeRecords(2)));
    expect(outcome.run.rows.map((row) => row.latencyMs)).toEqual([95, 80]);
  });

  it('leaves usage empty when the service did not report it, and counts no spend for it', async () => {
    const { client } = fakeClient(() => succeed(reply({ usage: null })));
    const outcome = await runLlmEvaluation(options(client, makeRecords(2), { price: PRICE }));
    expect(outcome.run.rows.every((row) => row.usage === null)).toBe(true);
    expect(outcome.health).toMatchObject({
      ok: 2,
      usageRows: 0,
      inputPerCall: null,
      spendUsd: null,
    });
    expect(costPerThousand(outcome.health)).toBeNull();
    expect(SavedRunSchema.safeParse(outcome.run).success).toBe(true);
  });
});

describe('telling a chat-model run from a Decision run', () => {
  it('goes by the note that every chat-model run starts with', async () => {
    const { client } = fakeClient();
    const outcome = await runLlmEvaluation(options(client, makeRecords(2)));
    expect(isChatModelRun(outcome.run)).toBe(true);
    expect(isChatModelRun(makeSavedRun())).toBe(false);
    expect(isChatModelRun(makeSavedRun({ notes: 'Baseline for the review.' }))).toBe(false);
  });

  it('still works after the run is saved to a file and read back', async () => {
    const { client } = fakeClient();
    const outcome = await runLlmEvaluation(
      options(client, makeRecords(2), { price: PRICE, budgetUsd: 0.1 }),
    );
    const loaded = SavedRunSchema.parse(JSON.parse(JSON.stringify(outcome.run)));
    expect(isChatModelRun(loaded)).toBe(true);
    expect(summarizeHealth(loaded.rows, PRICE)).toEqual(summarizeHealth(outcome.run.rows, PRICE));
  });

  it('names the file of a saved chat-model run apart from the file of a Decision run', () => {
    const run = { createdAt: '2026-01-15T09:15:00.000Z', task };
    expect(runFileName(run)).toBe(
      'decision-lab-run-logistics-orders-at-booking-20260115-091500.json',
    );
    expect(chatRunFileName(run)).toBe(
      'decision-lab-chat-run-logistics-orders-at-booking-20260115-091500.json',
    );
  });

  it("says in plain words that the score is the model's own confidence", () => {
    expect(CHAT_RUN_NOTE).toMatch(/confidence the model stated/);
    expect(CHAT_RUN_NOTE).toMatch(/not a calibrated probability/);
    expect(CHAT_RUN_NOTE.length).toBeLessThan(500);
  });
});

describe('summarizeHealth', () => {
  const usage = { inputTokens: 100, outputTokens: 10, totalTokens: 110 };
  const answered = (id: string, latencyMs: number): SavedRunRow => ({
    id,
    record: { order_id: id },
    answers: { fraud: { type: 'noul', probability: 0.9 } },
    latencyMs,
    usage,
  });
  const rows: SavedRunRow[] = [
    answered('a', 100),
    answered('b', 200),
    answered('c', 300),
    answered('d', 400),
    {
      id: 'e',
      record: { order_id: 'e' },
      answers: null,
      error: {
        code: 'invalid_response',
        message: `${FAILURE_MARKERS.invalid}: it is not valid JSON.`,
      },
      latencyMs: 500,
      usage,
    },
    {
      id: 'f',
      record: { order_id: 'f' },
      answers: null,
      error: { code: 'timeout', message: 'The request timed out.' },
      latencyMs: null,
      usage: null,
    },
  ];

  it('counts the rows by how they ended', () => {
    expect(summarizeHealth(rows)).toMatchObject({
      rows: 6,
      ok: 4,
      invalid: 1,
      refused: 0,
      truncated: 0,
      failed: 1,
    });
  });

  it('takes latency from the rows that got a reply, by linear interpolation', () => {
    const health = summarizeHealth(rows);
    expect(health.latencyP50Ms).toBe(300);
    expect(health.latencyP95Ms).toBeCloseTo(480, 10);
  });

  it('averages the tokens over the calls that reported usage, not over every row', () => {
    expect(summarizeHealth(rows)).toMatchObject({
      usageRows: 5,
      inputTokens: 500,
      outputTokens: 50,
      inputPerCall: 100,
      outputPerCall: 10,
    });
  });

  it('prices the tokens, and the cost of 1,000 orders is the average call times 1,000', () => {
    const price = { inputPerMillionUsd: 2000, outputPerMillionUsd: 10_000 };
    const health = summarizeHealth(rows, price);
    // 500 input tokens are $1.00 and 50 output tokens are $0.50, over 5 calls that reported usage.
    expect(health.spendUsd).toBeCloseTo(1.5, 10);
    expect(costPerThousand(health)).toBeCloseTo(300, 8);
    expect(costPerThousand(summarizeHealth(rows))).toBeNull();
    expect(costPerThousand(summarizeHealth(rows, null))).toBeNull();
  });

  it('reads an empty run without dividing by zero', () => {
    const health = summarizeHealth([]);
    expect(health).toMatchObject({
      rows: 0,
      ok: 0,
      usageRows: 0,
      inputPerCall: null,
      latencyP50Ms: null,
      latencyP95Ms: null,
      spendUsd: null,
    });
    expect(validReplyRate(health)).toBeNull();
    expect(costPerThousand(health)).toBeNull();
  });

  it('leaves the rows that got no reply out of the valid-reply rate', () => {
    expect(validReplyRate(summarizeHealth(rows))).toBeCloseTo(4 / 5, 10);
    expect(validReplyRate({ rows: 3, ok: 0, failed: 3 })).toBeNull();
  });
});
