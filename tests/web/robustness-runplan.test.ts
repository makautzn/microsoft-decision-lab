import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RUN_ID_PATTERN,
  canonicalRequestJson,
  defaultRunConfig,
  labError,
  planRows,
  type DatasetManifest,
  type DatasetRecord,
  type DecideBody,
  type DecideSuccess,
  type Price,
} from '../../shared/index';
import { fail, succeed, type LabClient } from '../../web/src/api/client';
import { FATAL_STREAK, estimateRun } from '../../web/src/eval/runEvaluation';
import { analyse } from '../../web/src/tabs/robustness/analysis';
import {
  cancelRun,
  ensureDataset,
  getRobustness,
  resetRobustnessStore,
  runKey,
  setRobustnessStorage,
  startRun,
  subscribeRobustness,
  type StartRunOptions,
} from '../../web/src/tabs/robustness/robustnessStore';
import {
  announcePlanProgress,
  describeOutcome,
  describePlanProgress,
  describeStart,
  estimatePlan,
  planConcurrency,
  runPlan,
  runsOf,
  totalsOf,
  type PlanProgress,
  type RunPlanOptions,
} from '../../web/src/tabs/robustness/runPlan';
import { planFor } from '../../web/src/tabs/robustness/variants';
import {
  BASE_TIME,
  decided,
  fakeClient,
  fixtureRecords,
  noul,
  required,
  scenarioOf,
  tick,
  type Respond,
} from './robustness-fixtures';

const f1 = scenarioOf('f1-order-risk-at-booking');
const ORDERS = 10;
const plan = required(
  planFor('wording', { scenario: f1, records: fixtureRecords(f1), settings: { rows: ORDERS } }),
  'a wording plan',
);
// Each answer used 100 input tokens, which is $0.10 at this price.
const price: Price = { inputPerMillionUsd: 1000, outputPerMillionUsd: 0 };

const answer = (): DecideSuccess => decided({ fraud_risk: noul(0.7) });
const replayed = (): DecideSuccess =>
  decided(
    { fraud_risk: noul(0.7) },
    {
      source: 'recorded',
      timing: { upstreamMs: null, totalMs: 3, attempts: 1 },
      recordedUpstreamMs: 77,
    },
  );

const plannedRequests = plan.arms.map((arm) =>
  planRows(arm.task, arm.records, { sampleSize: null, seed: null }).map((row) =>
    canonicalRequestJson(required(row.request, 'a request')),
  ),
);
const armOfRequest = new Map<string, number>(
  plannedRequests.flatMap((requests, index) =>
    requests.map((json): [string, number] => [json, index]),
  ),
);
/** The variant a request belongs to; each variant words the question differently, so no two variants share a request. */
const armOf = (body: DecideBody): number => armOfRequest.get(canonicalRequestJson(body)) ?? -1;

const options = (
  client: Pick<LabClient, 'decide'>,
  overrides: Partial<RunPlanOptions> = {},
): RunPlanOptions => ({
  client,
  plan,
  mode: 'live',
  scenarioId: f1.id,
  concurrency: 1,
  now: () => BASE_TIME,
  ...overrides,
});

function gateOf(): { promise: Promise<void>; open: () => void } {
  let open: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

describe('runPlan', () => {
  it('has three variants of ten orders each to run', () => {
    expect(plan.arms).toHaveLength(3);
    expect(plan.arms.every((arm) => arm.records.length === ORDERS)).toBe(true);
    expect(new Set(armOfRequest.values())).toEqual(new Set([0, 1, 2]));
  });

  it('runs the variants one after another over the same orders, and sends exactly the planned requests', async () => {
    const { client, calls } = fakeClient();
    const outcome = await runPlan(options(client));

    expect(calls.map((body) => canonicalRequestJson(body))).toEqual(plannedRequests.flat());
    expect(calls.map(armOf)).toEqual(
      plan.arms.flatMap((_arm, index) => Array.from({ length: ORDERS }, () => index)),
    );
    expect(calls.every((body) => body.meta?.scenarioId === f1.id)).toBe(true);
    expect(outcome).toMatchObject({
      stopReason: null,
      stopCode: null,
      stopMessage: null,
      spentUsd: null,
      firstError: null,
    });
    expect(outcome.arms.map((arm) => [arm.armId, arm.label, arm.planned])).toEqual(
      plan.arms.map((arm) => [arm.id, arm.label, ORDERS]),
    );

    const runs = runsOf(outcome).map((run) => required(run, 'a run'));
    for (const run of runs) {
      expect(run.mode).toBe('live');
      expect(run.rows).toHaveLength(ORDERS);
    }
    expect(runs.map((run) => run.label)).toEqual(plan.arms.map((arm) => arm.label));
    expect(runs.map((run) => run.task)).toEqual(plan.arms.map((arm) => arm.task));
    const ids = runs.map((run) => run.rows.map((row) => row.id));
    expect(ids[1]).toEqual(ids[0]);
    expect(ids[2]).toEqual(ids[0]);
    expect(outcome.arms.map((arm) => arm.counts)).toMatchObject(
      plan.arms.map(() => ({ total: ORDERS, done: ORDERS, answered: ORDERS, failed: 0 })),
    );
    expect(totalsOf(outcome)).toMatchObject({
      planned: 30,
      done: 30,
      answered: 30,
      failed: 0,
      recordingMisses: 0,
    });
    expect(describeOutcome(outcome)).toBe('The run finished. 30 of 30 requests answered.');
  });

  it('gives each variant its own run id, and the same ids again when it starts at the same moment', async () => {
    const first = await runPlan(options(fakeClient().client));
    const second = await runPlan(options(fakeClient().client));
    const ids = runsOf(first).map((run) => required(run, 'a run').id);
    expect(ids.every((id) => RUN_ID_PATTERN.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(3);
    expect(ids.map((id) => id.slice(-3))).toEqual(['-a1', '-a2', '-a3']);
    expect(runsOf(second).map((run) => run?.id)).toEqual(ids);
    const later = await runPlan(options(fakeClient().client, { now: () => BASE_TIME + 5000 }));
    expect(runsOf(later).map((run) => run?.id)).not.toEqual(ids);
  });

  it('never has more requests in flight than it was given, and never mixes two variants', async () => {
    let inFlight = 0;
    let peak = 0;
    const { client, calls } = fakeClient(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await tick();
      inFlight -= 1;
      return succeed(answer());
    });
    const outcome = await runPlan(options(client, { concurrency: 3 }));
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(3);
    const sequence = calls.map(armOf);
    expect(sequence).toEqual([...sequence].sort((a, b) => a - b));
    expect(outcome.arms.map((arm) => arm.counts?.answered)).toEqual([ORDERS, ORDERS, ORDERS]);
  });

  it('reports progress over the whole plan, with the spend only when there is a price', async () => {
    const seen: PlanProgress[] = [];
    await runPlan(
      options(fakeClient().client, { price, onProgress: (progress) => seen.push(progress) }),
    );
    const last = required(seen[seen.length - 1], 'a progress report');
    expect(last).toMatchObject({
      armIndex: 2,
      armCount: 3,
      armLabel: plan.arms[2]?.label,
      total: 30,
      done: 30,
      answered: 30,
      failed: 0,
      inputTokens: 3000,
    });
    expect(last.spentUsd).toBeCloseTo(3, 8);
    expect(seen[0]).toMatchObject({ armIndex: 0, done: 0 });
    expect(seen.map((progress) => progress.done)).toEqual(
      [...seen.map((progress) => progress.done)].sort((a, b) => a - b),
    );
    expect(seen.every((progress) => progress.total === 30 && progress.armCount === 3)).toBe(true);

    const withoutPrice: PlanProgress[] = [];
    await runPlan(
      options(fakeClient().client, { onProgress: (progress) => withoutPrice.push(progress) }),
    );
    expect(withoutPrice.every((progress) => progress.spentUsd === null)).toBe(true);
  });

  it('is not broken by a listener that throws', async () => {
    const outcome = await runPlan(
      options(fakeClient().client, {
        onProgress: () => {
          throw new Error('listener failed');
        },
      }),
    );
    expect(outcome.stopReason).toBeNull();
    expect(runsOf(outcome).every((run) => run?.rows.length === ORDERS)).toBe(true);
  });
});

describe('runPlan stops', () => {
  it('spends one budget across the variants, then does not start the next one', async () => {
    const { client, calls } = fakeClient();
    const outcome = await runPlan(options(client, { price, budgetUsd: 1.25 }));
    // The first variant spends $1.00 and the second gets the remaining $0.25, which three requests pass.
    expect(calls).toHaveLength(13);
    expect(outcome.stopReason).toBe('budget');
    expect(outcome.arms.map((arm) => arm.counts?.answered ?? null)).toEqual([10, 3, null]);
    expect(outcome.arms[1]?.run?.rows).toHaveLength(3);
    expect(outcome.arms[2]).toMatchObject({
      armId: plan.arms[2]?.id,
      planned: ORDERS,
      run: null,
      counts: null,
    });
    expect(outcome.spentUsd).toBeCloseTo(1.3, 8);
    expect(outcome.stopMessage).toContain('$1.25');
    expect(describeOutcome(outcome)).toBe(`${outcome.stopMessage} 13 of 30 requests answered.`);
  });

  it('can reach the budget inside the first variant', async () => {
    const { client, calls } = fakeClient();
    const outcome = await runPlan(options(client, { price, budgetUsd: 0.45 }));
    expect(calls).toHaveLength(5);
    expect(outcome.stopReason).toBe('budget');
    expect(outcome.arms.map((arm) => arm.counts?.answered ?? null)).toEqual([5, null, null]);
    expect(outcome.arms.map((arm) => arm.run === null)).toEqual([false, true, true]);
  });

  it('has no budget to spend without a price, because nothing can be priced', async () => {
    const { client, calls } = fakeClient();
    const outcome = await runPlan(options(client, { budgetUsd: 0.01 }));
    expect(calls).toHaveLength(30);
    expect(outcome).toMatchObject({ stopReason: null, spentUsd: null });
  });

  it('keeps what finished when it is cancelled, and starts no later variant', async () => {
    const controller = new AbortController();
    const { client, calls } = fakeClient((call) => {
      if (call < 13) return succeed(answer());
      controller.abort();
      return fail(labError('cancelled', 'The request was cancelled.'));
    });
    const outcome = await runPlan(options(client, { signal: controller.signal }));
    expect(calls).toHaveLength(13);
    expect(outcome.stopReason).toBe('cancelled');
    expect(outcome.stopMessage).toBe('You cancelled the run. The rows that had finished are kept.');
    expect(outcome.arms.map((arm) => arm.run?.rows.length ?? null)).toEqual([10, 2, null]);
    expect(describeOutcome(outcome)).toBe(`${outcome.stopMessage} 12 of 30 requests answered.`);
  });

  it('starts nothing when it was cancelled before it began', async () => {
    const controller = new AbortController();
    controller.abort();
    const { client, calls } = fakeClient();
    const outcome = await runPlan(options(client, { signal: controller.signal }));
    expect(calls).toHaveLength(0);
    expect(outcome.stopReason).toBe('cancelled');
    expect(outcome.arms.every((arm) => arm.run === null && arm.counts === null)).toBe(true);
    expect(runsOf(outcome)).toEqual([null, null, null]);
  });

  it(`stops with one message after ${FATAL_STREAK} requests in a row that retrying cannot fix`, async () => {
    const { client, calls } = fakeClient(() =>
      fail(labError('unauthorized', 'The key was rejected.')),
    );
    const outcome = await runPlan(options(client));
    expect(calls).toHaveLength(FATAL_STREAK);
    expect(outcome).toMatchObject({ stopReason: 'fatal_errors', stopCode: 'unauthorized' });
    expect(outcome.firstError).toEqual({ code: 'unauthorized', message: 'The key was rejected.' });
    expect(outcome.stopMessage).toContain(`${FATAL_STREAK} requests in a row`);
    expect(outcome.stopMessage).toContain('"unauthorized"');
    expect(outcome.arms.map((arm) => arm.run === null)).toEqual([false, true, true]);
    expect(describeOutcome(outcome)).toBe(
      `${outcome.stopMessage} 0 of 30 requests answered, ${FATAL_STREAK} failed.`,
    );
  });

  it('carries on past a request that failed for its own reasons, and names how many failed', async () => {
    const { client, calls } = fakeClient((call) =>
      call === 3 || call === 14
        ? fail(labError('timeout', 'No answer in time.'))
        : succeed(answer()),
    );
    const outcome = await runPlan(options(client));
    expect(calls).toHaveLength(30);
    expect(outcome.stopReason).toBeNull();
    expect(outcome.firstError).toEqual({ code: 'timeout', message: 'No answer in time.' });
    expect(describeOutcome(outcome)).toBe(
      'The run finished. 28 of 30 requests answered, 2 failed.',
    );
    const analysis = analyse(plan, runsOf(outcome));
    expect(analysis.status).toBe('ready');
    expect(analysis.coverage).toMatchObject({
      planned: 10,
      used: 8,
      dropped: 2,
      failed: 2,
      recordingMisses: 0,
    });
  });
});

describe('runPlan in recorded mode', () => {
  const variantsNotRecorded: Respond = (_call, body) =>
    armOf(body) === 0
      ? succeed(replayed())
      : fail(labError('recording_miss', 'There is no recording for this request.'));

  it('carries on past requests that were not recorded and counts them for each variant', async () => {
    const { client, calls } = fakeClient(variantsNotRecorded);
    const outcome = await runPlan(options(client, { mode: 'recorded' }));
    expect(calls).toHaveLength(30);
    expect(outcome.stopReason).toBeNull();
    expect(outcome.arms.map((arm) => arm.counts)).toMatchObject([
      { answered: 10, failed: 0, recordingMisses: 0 },
      { answered: 0, failed: 10, recordingMisses: 10 },
      { answered: 0, failed: 10, recordingMisses: 10 },
    ]);
    expect(totalsOf(outcome)).toMatchObject({
      planned: 30,
      done: 30,
      answered: 10,
      failed: 20,
      recordingMisses: 20,
    });
    expect(describeOutcome(outcome)).toBe(
      'The run finished. 10 of 30 requests answered, 20 not in the recordings.',
    );
    expect(runsOf(outcome).every((run) => run?.mode === 'recorded')).toBe(true);
  });

  it('leaves too few orders to compare, which the analysis reports in place of numbers', async () => {
    const { client } = fakeClient(variantsNotRecorded);
    const outcome = await runPlan(options(client, { mode: 'recorded' }));
    const analysis = analyse(plan, runsOf(outcome));
    expect(analysis.status).toBe('too-few');
    expect(analysis.coverage).toMatchObject({
      planned: 10,
      used: 0,
      dropped: 10,
      recordingMisses: 10,
    });
    expect(analysis.coverage.arms.map((arm) => arm.usable)).toEqual([10, 0, 0]);
  });

  it('counts a missing recording as an ordinary failure in live mode', async () => {
    const { client } = fakeClient(variantsNotRecorded);
    const outcome = await runPlan(options(client, { mode: 'live' }));
    expect(totalsOf(outcome)).toMatchObject({ failed: 20, recordingMisses: 0 });
    expect(describeOutcome(outcome)).toBe(
      'The run finished. 10 of 30 requests answered, 20 failed.',
    );
  });
});

describe('estimatePlan', () => {
  it('counts the orders, the variants and the requests, and adds up the input cost of every variant', () => {
    const estimate = estimatePlan(plan, price);
    expect(estimate).toMatchObject({
      orders: ORDERS,
      variants: 3,
      requests: 30,
      overBudget: false,
    });
    const expected = plan.arms.reduce(
      (sum, arm) =>
        sum +
        (estimateRun({
          task: arm.task,
          records: arm.records,
          config: { sampleSize: null, seed: null },
          price,
        }).estimatedUsd ?? 0),
      0,
    );
    expect(estimate.costUsd).toBeCloseTo(expected, 10);
    expect(expected).toBeGreaterThan(0);
  });

  it('has no cost without a price', () => {
    expect(estimatePlan(plan, null)).toMatchObject({
      requests: 30,
      costUsd: null,
      overBudget: false,
    });
    expect(estimatePlan(plan, null, 0.0001).overBudget).toBe(false);
  });

  it('says when the estimate is above the budget', () => {
    const cost = required(estimatePlan(plan, price).costUsd, 'a cost');
    expect(estimatePlan(plan, price, cost / 2).overBudget).toBe(true);
    expect(estimatePlan(plan, price, cost * 2).overBudget).toBe(false);
    expect(estimatePlan(plan, price, null).overBudget).toBe(false);
  });
});

describe('planConcurrency', () => {
  it('is the lab default, never above what the server allows and never below one', () => {
    expect(planConcurrency(1)).toBe(1);
    expect(planConcurrency(2)).toBe(Math.min(2, defaultRunConfig(0).concurrency));
    expect(planConcurrency(64)).toBe(defaultRunConfig(0).concurrency);
    expect(planConcurrency(Number.NaN)).toBeGreaterThanOrEqual(1);
    expect(planConcurrency(0)).toBeGreaterThanOrEqual(1);
  });
});

describe('progress text', () => {
  const progress = (done: number, overrides: Partial<PlanProgress> = {}): PlanProgress => ({
    armIndex: 1,
    armCount: 4,
    armLabel: 'Wording 1',
    total: 160,
    done,
    answered: done,
    failed: 0,
    recordingMisses: 0,
    inputTokens: 0,
    outputTokens: 0,
    spentUsd: null,
    ...overrides,
  });

  it('names the variant, how many requests are done, how many failed and what was spent', () => {
    expect(describePlanProgress(progress(42, { failed: 3, spentUsd: 0.0001 }))).toBe(
      'Wording 1 (2 of 4): 42 of 160 requests, 3 failed, $0.0001',
    );
    expect(describePlanProgress(progress(1, { total: 1 }))).toBe(
      'Wording 1 (2 of 4): 1 of 1 request',
    );
  });

  it('says how big the run is when it starts', () => {
    expect(describeStart(160, 4)).toBe('Run started: 160 requests in 4 variants.');
    expect(describeStart(1, 1)).toBe('Run started: 1 request in 1 variant.');
  });

  it('announces at the start and then only when another quarter is done, never going back', () => {
    expect(announcePlanProgress(null, progress(0))).toEqual({
      quarter: 0,
      text: 'Run started: 160 requests in 4 variants.',
    });
    expect(announcePlanProgress(0, progress(10))).toEqual({ quarter: 0, text: null });
    expect(announcePlanProgress(0, progress(40))).toEqual({
      quarter: 1,
      text: '25% done. Wording 1 (2 of 4): 40 of 160 requests.',
    });
    expect(announcePlanProgress(1, progress(41))).toEqual({ quarter: 1, text: null });
    expect(announcePlanProgress(2, progress(40))).toEqual({ quarter: 2, text: null });
    expect(announcePlanProgress(2, progress(120)).text).toBe(
      '75% done. Wording 1 (2 of 4): 120 of 160 requests.',
    );
    expect(announcePlanProgress(3, progress(160))).toEqual({ quarter: 3, text: null });
  });
});

describe('the run store', () => {
  const key = runKey(f1.id, 'wording');
  const start = (client: Pick<LabClient, 'decide'>, overrides: Partial<StartRunOptions> = {}) =>
    startRun({
      client,
      scenarioId: f1.id,
      plan,
      signature: 'sig-1',
      mode: 'live',
      concurrency: 1,
      price: null,
      budgetUsd: null,
      now: () => BASE_TIME,
      ...overrides,
    });

  beforeEach(() => {
    setRobustnessStorage(undefined);
  });
  afterEach(() => {
    resetRobustnessStore();
  });

  it('keys a run by scenario and test', () => {
    expect(key).toBe('f1-order-risk-at-booking:wording');
    expect(getRobustness()).toMatchObject({
      active: null,
      runs: {},
      datasets: {},
      announcement: { seq: 0, text: '' },
    });
  });

  it('lets one run go at a time, and keeps its result in memory when it ends', async () => {
    const gate = gateOf();
    const { client } = fakeClient(async () => {
      await gate.promise;
      return succeed(answer());
    });
    const running = start(client);
    await tick();
    expect(getRobustness().active).toBe(key);
    expect(getRobustness().runs[key]).toMatchObject({
      scenarioId: f1.id,
      signature: 'sig-1',
      mode: 'live',
      phase: 'running',
      cancelling: false,
      outcome: null,
      startedAt: BASE_TIME,
    });
    expect(await start(fakeClient().client)).toBeNull();
    expect(getRobustness().active).toBe(key);

    gate.open();
    const outcome = required(await running, 'an outcome');
    expect(outcome.stopReason).toBeNull();
    expect(getRobustness().active).toBeNull();
    const entry = required(getRobustness().runs[key], 'a run entry');
    expect(entry).toMatchObject({
      phase: 'finished',
      cancelling: false,
      progress: null,
      budgetUsd: null,
    });
    expect(entry.outcome).toBe(outcome);
    expect(entry.plan).toBe(plan);
    expect(await start(fakeClient().client)).not.toBeNull();
  });

  it('announces the start, each quarter and the end, in words a screen reader can use', async () => {
    const spoken: string[] = [];
    let lastSeq = 0;
    const stop = subscribeRobustness(() => {
      const { announcement } = getRobustness();
      if (announcement.seq === lastSeq) return;
      lastSeq = announcement.seq;
      spoken.push(announcement.text);
    });
    try {
      const outcome = required(await start(fakeClient().client), 'an outcome');
      expect(spoken).toEqual([
        'Run started: 30 requests in 3 variants.',
        '25% done. Original wording (1 of 3): 8 of 30 requests.',
        '50% done. Wording 1 (2 of 3): 15 of 30 requests.',
        '75% done. Wording 2 (3 of 3): 23 of 30 requests.',
        describeOutcome(outcome),
      ]);
    } finally {
      stop();
    }
  });

  it('stops the run on request and keeps what finished', async () => {
    const gate = gateOf();
    const { client, calls } = fakeClient(async () => {
      await gate.promise;
      return succeed(answer());
    });
    const running = start(client);
    await tick();
    cancelRun();
    expect(getRobustness().runs[key]?.cancelling).toBe(true);
    gate.open();
    const outcome = required(await running, 'an outcome');
    expect(calls).toHaveLength(1);
    expect(outcome.stopReason).toBe('cancelled');
    expect(outcome.arms.map((arm) => arm.run === null)).toEqual([false, true, true]);
    expect(getRobustness().active).toBeNull();
    expect(getRobustness().runs[key]).toMatchObject({ phase: 'finished', cancelling: false });
    expect(getRobustness().announcement.text).toContain('You cancelled the run.');
  });

  it('does nothing when there is no run to cancel', () => {
    cancelRun();
    expect(getRobustness().active).toBeNull();
    expect(getRobustness().runs).toEqual({});
  });

  it('turns a run that broke into one message, and frees the tab for the next run', async () => {
    let reads = 0;
    const brokenClock = (): number => {
      reads += 1;
      if (reads > 1) throw new Error('The clock broke.');
      return BASE_TIME;
    };
    const outcome = required(await start(fakeClient().client, { now: brokenClock }), 'an outcome');
    expect(outcome).toMatchObject({
      stopReason: 'fatal_errors',
      stopCode: 'internal',
      stopMessage: 'The run stopped unexpectedly. Nothing was kept. Run it again.',
      spentUsd: null,
      firstError: null,
    });
    expect(outcome.arms.map((arm) => [arm.planned, arm.run, arm.counts])).toEqual([
      [ORDERS, null, null],
      [ORDERS, null, null],
      [ORDERS, null, null],
    ]);
    expect(getRobustness().active).toBeNull();
    expect(getRobustness().runs[key]).toMatchObject({ phase: 'finished' });
    expect(getRobustness().announcement.text).toBe(describeOutcome(outcome));
  });
});

describe('reading a dataset', () => {
  const manifest = { id: 'orders', title: 'Orders at booking' } as unknown as DatasetManifest;
  const records: DatasetRecord[] = [{ order_id: 'o1' }, { order_id: 'o2' }];

  function datasetClient(respond: (call: number) => unknown): {
    client: Pick<LabClient, 'dataset'>;
    calls: string[];
  } {
    const calls: string[] = [];
    const client = {
      dataset: async (id: string) => {
        calls.push(id);
        return respond(calls.length);
      },
    } as unknown as Pick<LabClient, 'dataset'>;
    return { client, calls };
  }

  beforeEach(() => {
    setRobustnessStorage(undefined);
  });
  afterEach(() => {
    resetRobustnessStore();
  });

  it('reads it once, shows it as loading meanwhile, and keeps it', async () => {
    const gate = gateOf();
    const { client, calls } = datasetClient(async () => {
      await gate.promise;
      return succeed({ manifest, records });
    });
    const first = ensureDataset(client, 'orders');
    const second = ensureDataset(client, 'orders');
    expect(getRobustness().datasets.orders).toEqual({ status: 'loading' });
    gate.open();
    const [one, two] = await Promise.all([first, second]);
    expect(calls).toEqual(['orders']);
    expect(one).toBe(two);
    expect(one).toMatchObject({ status: 'ready', manifest, records });
    expect(getRobustness().datasets.orders).toBe(one);
    expect(await ensureDataset(client, 'orders')).toBe(one);
    expect(calls).toHaveLength(1);
  });

  it('shows a failure, and asks again the next time', async () => {
    const { client, calls } = datasetClient((call) =>
      call === 1
        ? fail(labError('upstream_error', 'The server could not read it.'))
        : succeed({ manifest, records }),
    );
    const failedState = await ensureDataset(client, 'orders');
    expect(failedState).toMatchObject({ status: 'failed', error: { code: 'upstream_error' } });
    expect(getRobustness().datasets.orders).toBe(failedState);
    const retry = await ensureDataset(client, 'orders');
    expect(retry.status).toBe('ready');
    expect(calls).toHaveLength(2);
  });

  it('treats a dataset without records as one that cannot be used', async () => {
    const { client } = datasetClient(() => succeed({ manifest, records: [] }));
    const state = await ensureDataset(client, 'orders');
    expect(state).toMatchObject({ status: 'failed', error: { code: 'not_found' } });
  });
});
