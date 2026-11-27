import { describe, expect, it } from 'vitest';
import {
  RUN_ID_PATTERN,
  SavedRunSchema,
  canonicalRequestJson,
  labError,
  planRows,
  type DatasetRecord,
  type DecideBody,
  type DecideSuccess,
  type EvalTask,
  type RunConfig,
} from '../../shared/index';
import { fail, succeed, type LabClient, type Result } from '../../web/src/api/client';
import type { PoolClock } from '../../web/src/lib/pool';
import {
  FATAL_STREAK,
  describeProgress,
  describeStop,
  estimateRun,
  latencyOf,
  makeRunId,
  runEvaluation,
  savedConfig,
  type RunEvaluationOptions,
} from '../../web/src/eval/runEvaluation';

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

function answer(overrides: Partial<DecideSuccess> = {}): DecideSuccess {
  return {
    ok: true,
    result: {
      model: 'test-model',
      answers: { fraud: { type: 'noul', probability: 0.7 } },
      usage: { inputTokens: 100, outputTokens: 4, totalTokens: 104 },
    },
    raw: {},
    timing: { upstreamMs: 80, totalMs: 95, attempts: 1 },
    model: { deployment: 'test', responseModel: null },
    warnings: [],
    source: 'live',
    ...overrides,
  };
}

type Respond = (
  call: number,
  body: DecideBody,
) => Result<DecideSuccess> | Promise<Result<DecideSuccess>>;

/** A client that records each request. `call` counts from 1 in the order the requests were made. */
function fakeClient(respond: Respond = () => succeed(answer())): {
  client: Pick<LabClient, 'decide'>;
  calls: DecideBody[];
} {
  const calls: DecideBody[] = [];
  const client = {
    decide: async (body: DecideBody) => {
      calls.push(body);
      return respond(calls.length, body);
    },
  } as unknown as Pick<LabClient, 'decide'>;
  return { client, calls };
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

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
  client: Pick<LabClient, 'decide'>,
  records: readonly DatasetRecord[],
  overrides: Partial<RunEvaluationOptions> = {},
): RunEvaluationOptions {
  return {
    client,
    task,
    records,
    mode: 'live',
    config: config(),
    label: 'Test run',
    now: () => BASE_TIME,
    ...overrides,
  };
}

describe('runEvaluation', () => {
  it('sends the planned requests and saves a run that validates', async () => {
    const records = makeRecords(6);
    const { client, calls } = fakeClient();
    const outcome = await runEvaluation(
      options(client, records, { runId: 'run-fixed', scenarioId: 'f1-booking' }),
    );

    const planned = planRows(task, records, { sampleSize: null, seed: null });
    expect(calls.map((body) => canonicalRequestJson(body))).toEqual(
      planned.map((row) => canonicalRequestJson(row.request ?? { state: '', questions: {} })),
    );
    expect(
      calls.every(
        (body) => body.meta?.label === 'Test run' && body.meta.scenarioId === 'f1-booking',
      ),
    ).toBe(true);

    expect(outcome.stopReason).toBeNull();
    expect(outcome.end).toBe('completed');
    expect(outcome.counts).toMatchObject({
      total: 6,
      done: 6,
      answered: 6,
      failed: 0,
      inputTokens: 600,
      outputTokens: 24,
    });
    expect(outcome.run.id).toBe('run-fixed');
    expect(outcome.run.mode).toBe('live');
    expect(outcome.run.createdAt).toBe('2026-01-15T09:15:00.000Z');
    expect(outcome.run.rows.map((row) => row.id)).toEqual(['o1', 'o2', 'o3', 'o4', 'o5', 'o6']);
    expect(outcome.run.rows[0]).toMatchObject({
      latencyMs: 80,
      usage: { inputTokens: 100, outputTokens: 4, totalTokens: 104 },
      answers: { fraud: { type: 'noul', probability: 0.7 } },
    });
    expect(SavedRunSchema.safeParse(outcome.run).success).toBe(true);
    expect(JSON.stringify(outcome.run)).not.toMatch(
      /endpoint|api[-_ ]?key|bearer|authorization|credential/i,
    );
  });

  it('leaves the scenario id out of the request when there is none', async () => {
    const { client, calls } = fakeClient();
    await runEvaluation(options(client, makeRecords(1)));
    expect(calls[0]?.meta).toEqual({ label: 'Test run' });
  });

  it('runs a sample of a large dataset and saves the seed that picked it', async () => {
    const records = makeRecords(240);
    const { client, calls } = fakeClient();
    const settings = config({ concurrency: 4, sampleSize: 100, seed: 1 });
    const outcome = await runEvaluation(options(client, records, { config: settings }));
    const planned = planRows(task, records, { sampleSize: 100, seed: 1 });

    expect(calls).toHaveLength(100);
    expect(new Set(calls.map((body) => canonicalRequestJson(body)))).toEqual(
      new Set(
        planned.map((row) => canonicalRequestJson(row.request ?? { state: '', questions: {} })),
      ),
    );
    expect(outcome.run.rows.map((row) => row.id)).toEqual(planned.map((row) => row.id));
    expect(outcome.run.config).toMatchObject({ concurrency: 4, sampleSize: 100, seed: 1 });
  });

  it('never has more requests in flight than the concurrency', async () => {
    let active = 0;
    let peak = 0;
    const { client } = fakeClient(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await tick();
      active -= 1;
      return succeed(answer());
    });
    const outcome = await runEvaluation(
      options(client, makeRecords(12), { config: config({ concurrency: 3 }) }),
    );
    expect(peak).toBe(3);
    expect(outcome.run.rows).toHaveLength(12);
    expect(outcome.run.rows.map((row) => row.id)).toEqual(
      makeRecords(12).map((record) => record.order_id),
    );
  });

  it('keeps to the requests-per-minute limit', async () => {
    const clock = fakeClock();
    const { client } = fakeClient();
    const outcome = await runEvaluation(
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

  it('reports failures as row errors and never throws', async () => {
    const { client } = fakeClient((call) => {
      if (call === 2) throw new Error('The network dropped.');
      if (call === 3) return fail(labError('timeout', 'The request timed out.'));
      return succeed(answer());
    });
    const outcome = await runEvaluation(options(client, makeRecords(4)));
    expect(outcome.stopReason).toBeNull();
    expect(outcome.counts).toMatchObject({ done: 4, answered: 2, failed: 2 });
    expect(outcome.run.rows[1]).toMatchObject({
      answers: null,
      error: { code: 'internal', message: 'The network dropped.' },
    });
    expect(outcome.run.rows[2]).toMatchObject({
      answers: null,
      error: { code: 'timeout' },
      latencyMs: null,
      usage: null,
    });
    expect(outcome.firstError).toEqual({ code: 'internal', message: 'The network dropped.' });
    expect(SavedRunSchema.safeParse(outcome.run).success).toBe(true);
  });

  it('does not call the service for a record that lacks a field the state needs', async () => {
    const records = makeRecords(5).map((record, index) => {
      if (index !== 1 && index !== 3) return record;
      const { city: _city, ...rest } = record;
      return rest;
    });
    const { client, calls } = fakeClient();
    const outcome = await runEvaluation(options(client, records));

    expect(calls).toHaveLength(3);
    expect(outcome.counts).toMatchObject({ total: 5, done: 5, answered: 3, failed: 2, notSent: 2 });
    expect(outcome.run.rows[1]).toMatchObject({
      id: 'o2',
      answers: null,
      error: { code: 'invalid_request' },
    });
    expect(outcome.run.rows[1]?.error?.message).toContain('city');
    expect(outcome.run.rows.map((row) => row.id)).toEqual(['o1', 'o2', 'o3', 'o4', 'o5']);
  });

  it('measures latency on the lab server: upstream time, else the recorded time, else the total', () => {
    const timing = (upstreamMs: number | null, totalMs: number) => ({
      upstreamMs,
      totalMs,
      attempts: 1,
    });
    expect(latencyOf({ timing: timing(80, 95) })).toBe(80);
    expect(latencyOf({ timing: timing(null, 3), recordedUpstreamMs: 77 })).toBe(77);
    expect(latencyOf({ timing: timing(null, 3), recordedUpstreamMs: null })).toBe(3);
    expect(latencyOf({ timing: timing(null, Number.NaN) })).toBeNull();
  });

  describe('the budget', () => {
    const price = { inputPerMillionUsd: 1000, outputPerMillionUsd: 0 };

    it('stops starting rows once the spend reaches it', async () => {
      const { client, calls } = fakeClient();
      const outcome = await runEvaluation(
        options(client, makeRecords(10), { price, budgetUsd: 0.25 }),
      );

      // Each answer used 100 input tokens, which is $0.10 at this price.
      expect(calls).toHaveLength(3);
      expect(outcome.stopReason).toBe('budget');
      expect(outcome.end).toBe('halted');
      expect(outcome.counts.spentUsd).toBeCloseTo(0.3, 10);
      expect(outcome.run.rows).toHaveLength(3);
      expect(outcome.run.notes).toMatch(/Stopped after 3 of 10 planned rows/);
      expect(outcome.run.notes).toMatch(/budget/);
    });

    it('counts the spend without stopping when there is no budget', async () => {
      const { client } = fakeClient();
      const outcome = await runEvaluation(options(client, makeRecords(4), { price }));
      expect(outcome.stopReason).toBeNull();
      expect(outcome.counts.spentUsd).toBeCloseTo(0.4, 10);
      expect(outcome.run.notes).toBeUndefined();
    });

    it('has no effect without a price, because nothing can be priced', async () => {
      const { client, calls } = fakeClient();
      const outcome = await runEvaluation(options(client, makeRecords(4), { budgetUsd: 0.01 }));
      expect(calls).toHaveLength(4);
      expect(outcome.stopReason).toBeNull();
      expect(outcome.counts.spentUsd).toBeNull();
    });
  });

  describe('a connection that does not work', () => {
    it(`stops after ${FATAL_STREAK} failures in a row that retrying cannot fix`, async () => {
      const { client, calls } = fakeClient(() =>
        fail(labError('unauthorized', 'The key was rejected.')),
      );
      const outcome = await runEvaluation(options(client, makeRecords(20)));

      expect(calls).toHaveLength(FATAL_STREAK);
      expect(outcome.stopReason).toBe('fatal_errors');
      expect(outcome.end).toBe('halted');
      expect(outcome.counts).toMatchObject({
        done: FATAL_STREAK,
        failed: FATAL_STREAK,
        answered: 0,
      });
      expect(outcome.firstError).toEqual({
        code: 'unauthorized',
        message: 'The key was rejected.',
      });
      expect(outcome.run.notes).toContain(`${FATAL_STREAK} requests in a row`);
      expect(outcome.run.notes).toContain('"unauthorized"');
      expect(outcome.stopCode).toBe('unauthorized');
    });

    it('names the failures that stopped the run, not the first failure it saw', async () => {
      const { client } = fakeClient((call) =>
        fail(
          call === 1
            ? labError('timeout', 'No answer in time.')
            : labError('forbidden', 'No access.'),
        ),
      );
      const outcome = await runEvaluation(options(client, makeRecords(20)));

      expect(outcome.stopReason).toBe('fatal_errors');
      expect(outcome.firstError?.code).toBe('timeout');
      expect(outcome.stopCode).toBe('forbidden');
      expect(outcome.run.notes).toContain('"forbidden"');
    });

    it('starts the count again after an answer', async () => {
      const { client } = fakeClient((call) =>
        call % 5 === 0 ? succeed(answer()) : fail(labError('forbidden', 'No access.')),
      );
      const outcome = await runEvaluation(options(client, makeRecords(20)));
      expect(outcome.stopReason).toBeNull();
      expect(outcome.counts).toMatchObject({ done: 20, answered: 4, failed: 16 });
    });

    it('does not stop for failures that are about one request', async () => {
      const { client } = fakeClient(() => fail(labError('timeout', 'The request timed out.')));
      const outcome = await runEvaluation(options(client, makeRecords(12)));
      expect(outcome.stopReason).toBeNull();
      expect(outcome.counts).toMatchObject({ done: 12, failed: 12 });
    });
  });

  describe('recorded answers', () => {
    const replayed = (): DecideSuccess =>
      answer({
        source: 'recorded',
        timing: { upstreamMs: null, totalMs: 3, attempts: 1 },
        recordedUpstreamMs: 77,
      });
    const everyOtherRowMissing: Respond = (call) =>
      call % 2 === 0
        ? succeed(replayed())
        : fail(labError('recording_miss', 'There is no recording for this request.'));

    it('counts rows without a recording and carries on', async () => {
      const { client } = fakeClient(everyOtherRowMissing);
      const outcome = await runEvaluation(options(client, makeRecords(10), { mode: 'recorded' }));
      expect(outcome.stopReason).toBeNull();
      expect(outcome.run.mode).toBe('recorded');
      expect(outcome.counts).toMatchObject({
        done: 10,
        answered: 5,
        failed: 5,
        recordingMisses: 5,
      });
      expect(outcome.run.rows.filter((row) => row.latencyMs === 77)).toHaveLength(5);
      expect(outcome.run.rows.filter((row) => row.error?.code === 'recording_miss')).toHaveLength(
        5,
      );
    });

    it('does not count them as misses in live mode', async () => {
      const { client } = fakeClient(everyOtherRowMissing);
      const outcome = await runEvaluation(options(client, makeRecords(10), { mode: 'live' }));
      expect(outcome.counts).toMatchObject({ failed: 5, recordingMisses: 0 });
    });
  });

  describe('cancelling', () => {
    it('keeps the rows that finished and drops the one that was cancelled in flight', async () => {
      const controller = new AbortController();
      const { client, calls } = fakeClient((call) => {
        if (call < 3) return succeed(answer());
        controller.abort();
        return fail(labError('cancelled', 'The request was cancelled.'));
      });
      const outcome = await runEvaluation(
        options(client, makeRecords(8), { signal: controller.signal }),
      );

      expect(calls).toHaveLength(3);
      expect(outcome.stopReason).toBe('cancelled');
      expect(outcome.end).toBe('aborted');
      expect(outcome.run.rows.map((row) => row.id)).toEqual(['o1', 'o2']);
      expect(outcome.counts).toMatchObject({ total: 8, done: 2, answered: 2, failed: 0 });
      expect(outcome.run.notes).toMatch(/Stopped after 2 of 8 planned rows/);
      expect(SavedRunSchema.safeParse(outcome.run).success).toBe(true);
    });

    it('does not start anything when it is already cancelled', async () => {
      const controller = new AbortController();
      controller.abort();
      const { client, calls } = fakeClient();
      const outcome = await runEvaluation(
        options(client, makeRecords(3), { signal: controller.signal }),
      );
      expect(calls).toHaveLength(0);
      expect(outcome.stopReason).toBe('cancelled');
      expect(outcome.run.rows).toEqual([]);
    });
  });

  it('reports progress, and a broken listener does not break the run', async () => {
    const seen: number[] = [];
    const { client } = fakeClient();
    const outcome = await runEvaluation(
      options(client, makeRecords(4), { onProgress: (progress) => seen.push(progress.done) }),
    );
    expect(seen).toEqual([0, 1, 2, 3, 4]);
    expect(outcome.counts.done).toBe(4);

    const broken = await runEvaluation(
      options(client, makeRecords(2), {
        onProgress: () => {
          throw new Error('listener failed');
        },
      }),
    );
    expect(broken.run.rows).toHaveLength(2);
  });

  it('measures how long it took with the clock it is given', async () => {
    let time = BASE_TIME;
    const { client } = fakeClient(() => {
      time += 250;
      return succeed(answer());
    });
    const outcome = await runEvaluation(options(client, makeRecords(2), { now: () => time }));
    expect(outcome.run.config.wallMs).toBe(500);
  });
});

describe('makeRunId', () => {
  it('matches the pattern a saved run needs and sorts by time', () => {
    const early = makeRunId(Date.UTC(2026, 0, 15, 9, 15, 0), () => 0.5);
    const late = makeRunId(Date.UTC(2026, 0, 15, 9, 15, 1), () => 0.5);
    expect(early).toMatch(/^run-20260115-091500-[0-9a-z]{4}$/);
    expect(RUN_ID_PATTERN.test(early)).toBe(true);
    expect(early < late).toBe(true);
  });

  it('copes with random numbers at the ends and with a bad time', () => {
    expect(RUN_ID_PATTERN.test(makeRunId(BASE_TIME, () => 0))).toBe(true);
    expect(RUN_ID_PATTERN.test(makeRunId(BASE_TIME, () => 1))).toBe(true);
    expect(RUN_ID_PATTERN.test(makeRunId(Number.NaN))).toBe(true);
    expect(RUN_ID_PATTERN.test(makeRunId(new Date()))).toBe(true);
  });
});

describe('savedConfig', () => {
  it('saves no sample settings when every record ran', () => {
    expect(savedConfig(config({ concurrency: 4, sampleSize: null, seed: 9 }), 240, 1200)).toEqual({
      concurrency: 4,
      requestsPerMinute: null,
      sampleSize: null,
      seed: null,
      wallMs: 1200,
    });
    expect(savedConfig(config({ sampleSize: 500, seed: 9 }), 240, null)).toMatchObject({
      sampleSize: null,
      seed: null,
    });
  });

  it('saves the seed of a sample, even when the settings left it to the default', () => {
    expect(savedConfig(config({ sampleSize: 100, seed: null }), 240, null)).toMatchObject({
      sampleSize: 100,
      seed: 1,
    });
    expect(savedConfig(config({ sampleSize: 100, seed: 7.9 }), 240, null)).toMatchObject({
      sampleSize: 100,
      seed: 7,
    });
  });

  it('keeps the numbers in range', () => {
    const saved = savedConfig(config({ concurrency: 500, requestsPerMinute: 0 }), 10, null);
    expect(saved.concurrency).toBe(64);
    expect(saved.requestsPerMinute).toBeNull();
    expect(
      savedConfig(config({ concurrency: Number.NaN, requestsPerMinute: 30.8 }), 10, null),
    ).toMatchObject({
      concurrency: 1,
      requestsPerMinute: 30,
    });
  });
});

describe('describeProgress and describeStop', () => {
  const progress = {
    total: 100,
    done: 42,
    answered: 39,
    failed: 3,
    recordingMisses: 0,
    notSent: 0,
    inputTokens: 1234,
    outputTokens: 0,
    spentUsd: 0.0001,
  };

  it('puts the counts in one line, with the cost only when there is a price', () => {
    expect(describeProgress(progress)).toMatch(
      /^42 of 100 rows, 3 failed, 1,234 input tokens, \$0\.0001$/,
    );
    expect(
      describeProgress({
        ...progress,
        total: 1,
        done: 1,
        failed: 0,
        inputTokens: 1,
        spentUsd: null,
      }),
    ).toBe('1 of 1 row, 0 failed, 1 input token');
  });

  it('explains each stop in plain words', () => {
    expect(describeStop('cancelled')).toMatch(/cancelled the run/);
    expect(describeStop('budget', { budgetUsd: 0.5 })).toContain('$0.50');
    expect(describeStop('budget')).toMatch(/budget you set/);
    expect(describeStop('fatal_errors', { code: 'unauthorized' })).toMatch(/"unauthorized"/);
    expect(describeStop('fatal_errors')).toMatch(/connection or its permissions/);
  });
});

describe('estimateRun', () => {
  const price = { inputPerMillionUsd: 2, outputPerMillionUsd: 8 };

  it('counts the rows and input tokens of the planned requests', () => {
    const records = makeRecords(240);
    const estimate = estimateRun({ task, records, config: { sampleSize: 100, seed: 1 }, price });
    expect(estimate.rows).toBe(100);
    expect(estimate.requests).toBe(100);
    expect(estimate.estimatedInputTokens).toBeGreaterThan(100);
    expect(estimate.estimatedUsd).toBeCloseTo(
      (estimate.estimatedInputTokens * price.inputPerMillionUsd) / 1_000_000,
      8,
    );
    expect(estimate.warnings).toEqual([]);
    expect(estimate.budget).toBeNull();
  });

  it('gives no cost without a price', () => {
    const estimate = estimateRun({
      task,
      records: makeRecords(10),
      config: { sampleSize: null, seed: null },
    });
    expect(estimate.rows).toBe(10);
    expect(estimate.estimatedUsd).toBeNull();
  });

  it('warns when the estimate is above the budget and says how far the run would get', () => {
    const estimate = estimateRun({
      task,
      records: makeRecords(200),
      config: { sampleSize: null, seed: null },
      price,
      budgetUsd: 0.0001,
    });
    expect(estimate.budget?.withinBudget).toBe(false);
    expect(estimate.warnings.join(' ')).toMatch(/above your budget/);
  });

  it('says so when records cannot be sent, and when there are none', () => {
    const records = makeRecords(4).map((record, index) => {
      if (index > 1) return record;
      const { city: _city, ...rest } = record;
      return rest;
    });
    const estimate = estimateRun({
      task,
      records,
      config: { sampleSize: null, seed: null },
      price,
    });
    expect(estimate.rows).toBe(4);
    expect(estimate.requests).toBe(2);
    expect(estimate.warnings[0]).toMatch(/2 records cannot be sent/);
    expect(estimate.warnings[0]).toContain('city');

    const none = estimateRun({
      task,
      records: [],
      config: { sampleSize: null, seed: null },
      price,
    });
    expect(none.rows).toBe(0);
    expect(none.warnings).toContain('There are no records to run.');
  });
});
