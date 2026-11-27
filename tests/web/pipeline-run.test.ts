import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  labError,
  type DecideSuccess,
  type LlmSuccess,
  type Price,
  type RunConfig,
} from '@shared/index';
import { fail, type LabClient, type Result } from '../../web/src/api/client';
import { FATAL_STREAK } from '../../web/src/eval/runEvaluation';
import {
  askOrder,
  cancelBatch,
  cancelSummaries,
  clearBatch,
  clearSummaries,
  startBatch,
  summariseQueue,
  type BatchArgs,
  type SummaryJob,
} from '../../web/src/tabs/pipeline/batchRun';
import {
  chainSignature,
  defaultChain,
  moveStage,
  replayChain,
  setStageEnabled,
  type ChainConfig,
} from '../../web/src/tabs/pipeline/chain';
import type { OrderChoice } from '../../web/src/tabs/pipeline/orders';
import type { StorageLike } from '../../web/src/tabs/pipeline/persistence';
import {
  IDLE_BATCH,
  IDLE_SUMMARIES,
  MAX_HISTORY,
  getPipeline,
  resetPipeline,
} from '../../web/src/tabs/pipeline/pipelineStore';
import { priorityLevels, stageTasks, type StagePlan } from '../../web/src/tabs/pipeline/plan';
import {
  EXAMPLE_ORDER_ID,
  STAGE_KINDS,
  presetById,
  type StageKind,
} from '../../web/src/tabs/pipeline/presets';
import {
  cancelSingle,
  clearSingle,
  runSingle,
  type SingleRunArgs,
} from '../../web/src/tabs/pipeline/singleRun';
import {
  QUEUE_ANSWERS,
  byOrder,
  decided,
  f10,
  fakeClient,
  fraudGate,
  gate,
  guardAnswer,
  orderNumber,
  priorityAnswer,
  replyWith,
  routeAnswer,
  scenarios,
  stageOf,
  syntheticRecords,
  tick,
  untilCancelled,
  written,
} from './pipeline-fixtures';

function memoryStorage(): StorageLike {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

beforeEach(() => {
  vi.stubGlobal('window', { localStorage: memoryStorage() });
  resetPipeline();
});

afterEach(() => {
  resetPipeline();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ one order */

const plan = stageTasks(fraudGate, scenarios());
const labels = priorityLevels(plan);
const EXAMPLE_TEXT = 'Booking text of the example order.';
const orderOf = (id: string, example = false): OrderChoice => ({
  id,
  state: EXAMPLE_TEXT,
  record: { order_id: id, is_fraud: true },
  example,
});
const EXAMPLE = orderOf(EXAMPLE_ORDER_ID, true);

function singleArgs(
  client: Pick<LabClient, 'decide' | 'llm'>,
  overrides: Partial<SingleRunArgs> = {},
): SingleRunArgs {
  return {
    client,
    mode: 'live',
    chatModel: false,
    preset: fraudGate,
    plan,
    chain: defaultChain(fraudGate),
    labels,
    order: EXAMPLE,
    ...overrides,
  };
}

describe('runSingle', () => {
  it('asks one question per request and stops asking at the stage that settles the order', async () => {
    const { client, calls } = fakeClient(replyWith({ route: routeAnswer(0.9) }));
    const run = await runSingle(singleArgs(client));

    expect(calls.decide).toHaveLength(1);
    const [body] = calls.decide;
    expect(Object.keys(body?.questions ?? {})).toEqual(['route']);
    expect(body?.state).toBe(EXAMPLE_TEXT);
    expect(body?.meta).toEqual({ label: 'Pipeline Route ORD-000164', scenarioId: f10.id });

    expect(run).toMatchObject({
      orderId: EXAMPLE_ORDER_ID,
      presetId: 'fraud-gate',
      mode: 'live',
      status: 'finished',
      asking: null,
      summary: { status: 'off' },
    });
    expect(run?.asked).toEqual([
      {
        kind: 'route',
        answer: routeAnswer(0.9),
        signal: 0.9,
        verdict: 'settled',
        outcome: 'Released',
        latencyMs: 100,
        usage: { inputTokens: 200, outputTokens: 3, totalTokens: 203 },
        source: 'live',
        error: null,
      },
    ]);
    expect(run?.outcome).toMatchObject({
      status: 'settled',
      settledAt: 'route',
      outcome: 'Released',
      chainMs: 100,
    });
    expect(getPipeline().single).toBe(run);
    expect(getPipeline().history).toEqual([
      {
        id: run?.id,
        orderId: EXAMPLE_ORDER_ID,
        presetId: 'fraud-gate',
        signature: chainSignature(defaultChain(fraudGate)),
        path: 'Route settled as Released',
        status: 'settled',
        outcome: 'Released',
        totalMs: 100,
      },
    ]);
  });

  it('asks every enabled stage about an order that nothing settles and sends it to the queue', async () => {
    const { client, calls } = fakeClient(replyWith());
    const run = await runSingle(singleArgs(client));

    expect(calls.decide.map(stageOf)).toEqual(['route', 'prioritize', 'guard']);
    expect(calls.decide.map((body) => Object.keys(body.questions))).toEqual([
      ['route'],
      ['investigation_priority'],
      ['needs_investigator'],
    ]);
    expect(run?.asked.map((stage) => stage.verdict)).toEqual(['passed', 'passed', 'passed']);
    expect(run?.outcome).toMatchObject({
      status: 'queue',
      outcome: 'Investigator queue',
      tag: { index: 2, label: 'High' },
      chainMs: 330,
    });
    expect(getPipeline().history[0]?.path).toBe(
      'Route passed on; Prioritize tagged High; Guard passed on; Investigator queue (High)',
    );
  });

  it('follows the chain: a stage that is off is not asked and a moved stage is asked in its new place', async () => {
    const off = fakeClient(replyWith());
    await runSingle(
      singleArgs(off.client, {
        chain: setStageEnabled(defaultChain(fraudGate), 'prioritize', false),
      }),
    );
    expect(off.calls.decide.map(stageOf)).toEqual(['route', 'guard']);

    const moved = fakeClient(replyWith());
    await runSingle(
      singleArgs(moved.client, { chain: moveStage(defaultChain(fraudGate), 'guard', -1) }),
    );
    expect(moved.calls.decide.map(stageOf)).toEqual(['route', 'guard', 'prioritize']);
  });

  it('leaves the order unresolved when a stage fails, and asks no later stage', async () => {
    const { client, calls } = fakeClient((asked) =>
      asked.kind === 'prioritize'
        ? fail(labError('timeout', 'The service did not answer in time.'))
        : decided(asked.kind, QUEUE_ANSWERS[asked.kind]),
    );
    const run = await runSingle(singleArgs(client));

    expect(calls.decide.map(stageOf)).toEqual(['route', 'prioritize']);
    expect(run?.asked[1]).toMatchObject({
      kind: 'prioritize',
      verdict: 'unresolved',
      answer: null,
      signal: null,
      latencyMs: null,
      error: { code: 'timeout' },
    });
    expect(run?.outcome).toMatchObject({
      status: 'unresolved',
      unresolvedAt: 'prioritize',
      outcome: null,
      chainMs: null,
    });
    expect(getPipeline().history[0]).toMatchObject({
      status: 'unresolved',
      outcome: null,
      totalMs: null,
      path: 'Route passed on; Prioritize had no usable answer',
    });
  });

  it('treats an answer of the wrong kind as unresolved, never as passed on', async () => {
    const { client } = fakeClient(replyWith({ route: guardAnswer(0.4) }));
    const run = await runSingle(singleArgs(client));

    expect(run?.asked).toHaveLength(1);
    expect(run?.asked[0]).toMatchObject({
      verdict: 'unresolved',
      signal: null,
      error: { code: 'invalid_response' },
    });
    expect(run?.outcome?.status).toBe('unresolved');
  });

  it('names a stage that the catalog cannot build instead of skipping it', async () => {
    const partial = stageTasks(fraudGate, [f10]);
    expect(partial.problems.length).toBeGreaterThan(0);
    const { client, calls } = fakeClient(replyWith());
    const run = await runSingle(singleArgs(client, { plan: partial }));

    expect(calls.decide.map(stageOf)).toEqual(['route']);
    expect(run?.asked[1]).toMatchObject({
      kind: 'prioritize',
      verdict: 'unresolved',
      error: { code: 'invalid_request' },
    });
    expect(run?.outcome).toMatchObject({ status: 'unresolved', unresolvedAt: 'prioritize' });
  });

  it('shows the stage being asked while the run is going', async () => {
    const reply = gate<Result<DecideSuccess>>();
    const { client, calls } = fakeClient(({ kind }) =>
      kind === 'route' ? decided('route', routeAnswer(0.2)) : reply.promise,
    );
    const running = runSingle(singleArgs(client));

    await vi.waitFor(() => expect(calls.decide).toHaveLength(2));
    expect(getPipeline().single).toMatchObject({
      status: 'running',
      asking: 'prioritize',
      outcome: null,
    });
    expect(getPipeline().single?.asked.map((stage) => stage.kind)).toEqual(['route']);

    reply.open(decided('prioritize', priorityAnswer(1)));
    expect((await running)?.status).toBe('finished');
  });

  it('cancels the stage in flight and marks the run cancelled, without a result or a history entry', async () => {
    const { client, calls } = fakeClient(({ signal }) => untilCancelled<DecideSuccess>(signal));
    const running = runSingle(singleArgs(client));
    await vi.waitFor(() => expect(getPipeline().single?.asking).toBe('route'));
    expect(getPipeline().single?.status).toBe('running');

    cancelSingle();
    const run = await running;
    expect(run).toMatchObject({ status: 'cancelled', asking: null, asked: [], outcome: null });
    expect(getPipeline().single).toBe(run);
    expect(getPipeline().history).toEqual([]);
    expect(calls.decide).toHaveLength(1);
  });

  it('ignores an answer that arrives after the cancel', async () => {
    const reply = gate<Result<DecideSuccess>>();
    const { client } = fakeClient(() => reply.promise);
    const running = runSingle(singleArgs(client));
    await vi.waitFor(() => expect(getPipeline().single?.asking).toBe('route'));

    cancelSingle();
    reply.open(decided('route', routeAnswer(0.9)));
    const run = await running;
    expect(run).toMatchObject({ status: 'cancelled', asked: [], outcome: null });
    expect(getPipeline().history).toEqual([]);
  });

  it('does not start a second run while one is going', async () => {
    const reply = gate<Result<DecideSuccess>>();
    const { client, calls } = fakeClient(() => reply.promise);
    const first = runSingle(singleArgs(client));
    await vi.waitFor(() => expect(calls.decide).toHaveLength(1));

    expect(await runSingle(singleArgs(client, { order: orderOf('ORD-000002') }))).toBeNull();
    expect(calls.decide).toHaveLength(1);

    reply.open(decided('route', routeAnswer(0.9)));
    expect((await first)?.status).toBe('finished');
  });

  it('drops a run when the page is reset, and leaves nothing behind', async () => {
    const reply = gate<Result<DecideSuccess>>();
    const { client, calls } = fakeClient(() => reply.promise);
    const running = runSingle(singleArgs(client));
    await vi.waitFor(() => expect(calls.decide).toHaveLength(1));

    resetPipeline();
    reply.open(decided('route', routeAnswer(0.9)));
    expect(await running).toBeNull();
    expect(getPipeline().single).toBeNull();
    expect(getPipeline().history).toEqual([]);
  });

  it('keeps the last five runs, newest first', async () => {
    const { client } = fakeClient(replyWith({ route: routeAnswer(0.9) }));
    for (let index = 1; index <= MAX_HISTORY + 2; index += 1) {
      await runSingle(singleArgs(client, { order: orderOf(`ORD-00000${index}`) }));
    }
    expect(getPipeline().history.map((entry) => entry.orderId)).toEqual([
      'ORD-000007',
      'ORD-000006',
      'ORD-000005',
      'ORD-000004',
      'ORD-000003',
    ]);
    expect(getPipeline().history.map((entry) => entry.id)).toEqual([
      'single-7',
      'single-6',
      'single-5',
      'single-4',
      'single-3',
    ]);
  });

  it('clears a finished run but not one in progress', async () => {
    const reply = gate<Result<DecideSuccess>>();
    const { client } = fakeClient(() => reply.promise);
    const running = runSingle(singleArgs(client));
    await vi.waitFor(() => expect(getPipeline().single?.asking).toBe('route'));

    clearSingle();
    expect(getPipeline().single?.status).toBe('running');

    reply.open(decided('route', routeAnswer(0.9)));
    await running;
    clearSingle();
    expect(getPipeline().single).toBeNull();
  });
});

describe('runSingle with the investigator summary', () => {
  const llmChain = (): ChainConfig => defaultChain(presetById('fraud-gate-llm'));
  const withSummary = (
    client: Pick<LabClient, 'decide' | 'llm'>,
    overrides: Partial<SingleRunArgs> = {},
  ): SingleRunArgs => singleArgs(client, { chain: llmChain(), chatModel: true, ...overrides });

  it('writes the summary for an order that reaches the queue, from the booking text and the screening readings', async () => {
    const summary = gate<Result<LlmSuccess>>();
    const { client, calls } = fakeClient(replyWith(), () => summary.promise);
    const running = runSingle(withSummary(client));

    await vi.waitFor(() => expect(calls.llm).toHaveLength(1));
    expect(getPipeline().single).toMatchObject({
      status: 'running',
      asking: null,
      summary: { status: 'running' },
      outcome: { status: 'queue' },
    });
    expect(getPipeline().history).toHaveLength(1);

    summary.open(written('The consignee changed twice.'));
    const run = await running;
    expect(run?.status).toBe('finished');
    expect(run?.summary).toEqual({
      status: 'done',
      text: 'The consignee changed twice.',
      ms: 900,
      usage: { inputTokens: 300, outputTokens: 80, totalTokens: 380 },
      model: 'chat-test',
    });

    const request = calls.llm[0];
    expect(request?.messages.map((message) => message.role)).toEqual(['system', 'user']);
    const content = request?.messages[1]?.content ?? '';
    expect(content).toContain(EXAMPLE_TEXT);
    expect(content).toContain('- route: approve 20%');
    expect(content).toContain('- priority: High');
    expect(content).toContain('- needs investigator: 80%');
    expect(request?.meta).toEqual({ label: 'Investigator summary for ORD-000164' });
  });

  it('asks for no summary of an order that a stage settled', async () => {
    const { client, calls } = fakeClient(replyWith({ route: routeAnswer(0.9) }));
    const run = await runSingle(withSummary(client));
    expect(calls.llm).toHaveLength(0);
    expect(run?.summary).toEqual({ status: 'not_needed' });
    expect(run?.status).toBe('finished');
  });

  it('asks for no summary of an order that a stage failed on', async () => {
    const { client, calls } = fakeClient(() =>
      fail(labError('timeout', 'The service did not answer in time.')),
    );
    const run = await runSingle(withSummary(client));
    expect(calls.llm).toHaveLength(0);
    expect(run?.summary).toEqual({ status: 'not_needed' });
  });

  it('says why there is no summary: Recorded mode has no chat model, and a missing deployment is a setup state', async () => {
    const recorded = fakeClient(replyWith());
    expect((await runSingle(withSummary(recorded.client, { mode: 'recorded' })))?.summary).toEqual({
      status: 'unavailable',
      reason: 'recorded',
    });
    expect(recorded.calls.llm).toHaveLength(0);

    const unconfigured = fakeClient(replyWith());
    expect(
      (await runSingle(withSummary(unconfigured.client, { chatModel: false })))?.summary,
    ).toEqual({ status: 'unavailable', reason: 'no_chat' });
    expect(unconfigured.calls.llm).toHaveLength(0);
  });

  it('keeps the stages and the history when the chat model fails', async () => {
    const { client } = fakeClient(replyWith(), () =>
      fail(labError('upstream_error', 'The chat model did not answer.')),
    );
    const run = await runSingle(withSummary(client));
    expect(run?.summary).toMatchObject({ status: 'failed', error: { code: 'upstream_error' } });
    expect(run?.status).toBe('finished');
    expect(run?.outcome?.status).toBe('queue');
    expect(getPipeline().history).toHaveLength(1);
  });

  it('cancels the summary on its own: the stages stay, the summary is marked cancelled', async () => {
    const { client, calls } = fakeClient(replyWith(), (_call, signal) =>
      untilCancelled<LlmSuccess>(signal),
    );
    const running = runSingle(withSummary(client));
    await vi.waitFor(() => expect(calls.llm).toHaveLength(1));

    cancelSingle();
    const run = await running;
    expect(run?.summary).toEqual({ status: 'cancelled' });
    expect(run?.status).toBe('finished');
    expect(run?.outcome?.status).toBe('queue');
  });

  it('does not ask for a summary when the chain has the stage switched off', async () => {
    const { client, calls } = fakeClient(replyWith());
    const run = await runSingle(singleArgs(client, { chatModel: true }));
    expect(calls.llm).toHaveLength(0);
    expect(run?.summary).toEqual({ status: 'off' });
  });
});

/* ------------------------------------------------------------------ a sample */

const TEMPLATE = 'Order {{order_id}} in {{region}}';
const BATCH_CONFIG: RunConfig = {
  concurrency: 1,
  requestsPerMinute: null,
  sampleSize: null,
  seed: null,
  wallMs: null,
};
/** Every call costs one dollar: 200 input tokens at 5,000 dollars per million. */
const DOLLAR_A_CALL: Price = { inputPerMillionUsd: 5000, outputPerMillionUsd: 0 };

/** The fraud gate with a state template that the synthetic records can fill. */
function batchPlan(): StagePlan {
  const { tasks, problems } = stageTasks(fraudGate, scenarios());
  return {
    problems,
    tasks: tasks.map(({ stage, task }) => ({ stage, task: { ...task, stateTemplate: TEMPLATE } })),
  };
}

function batchArgs(
  client: Pick<LabClient, 'decide'>,
  overrides: Partial<BatchArgs> = {},
): BatchArgs {
  return {
    client,
    mode: 'live',
    preset: fraudGate,
    plan: batchPlan(),
    chain: defaultChain(fraudGate),
    records: syntheticRecords(10),
    config: BATCH_CONFIG,
    budgetUsd: null,
    price: null,
    ...overrides,
  };
}

const block = (kind: StageKind, count: number): StageKind[] =>
  Array.from({ length: count }, () => kind);
const idOf = (n: number): string => `ORD-${String(n).padStart(6, '0')}`;

describe('askOrder', () => {
  const kinds = (chain: ChainConfig, from: StagePlan = plan): StageKind[] =>
    askOrder(chain, from).map((entry) => entry.stage);

  it('asks the enabled stages in chain order, then the stages that are off in the preset order', () => {
    const chain = defaultChain(fraudGate);
    expect(kinds(chain)).toEqual(['route', 'prioritize', 'guard']);
    expect(kinds(moveStage(chain, 'guard', -1))).toEqual(['route', 'guard', 'prioritize']);
    expect(kinds(setStageEnabled(chain, 'prioritize', false))).toEqual([
      'route',
      'guard',
      'prioritize',
    ]);
    expect(kinds(setStageEnabled(setStageEnabled(chain, 'route', false), 'guard', false))).toEqual([
      'prioritize',
      'route',
      'guard',
    ]);
  });

  it('never invents a stage that the plan does not have', () => {
    expect(kinds(defaultChain(fraudGate), stageTasks(fraudGate, [f10]))).toEqual([
      'route',
      'guard',
    ]);
  });
});

describe('startBatch', () => {
  it('asks every stage about every order of the sample and joins the answers by order', async () => {
    const { client, calls } = fakeClient();
    const result = await startBatch(batchArgs(client));

    expect(calls.decide).toHaveLength(30);
    expect(calls.decide.every((body) => Object.keys(body.questions).length === 1)).toBe(true);
    expect(calls.decide.map(stageOf)).toEqual([
      ...block('route', 10),
      ...block('prioritize', 10),
      ...block('guard', 10),
    ]);
    expect(calls.decide.filter((_, index) => index % 10 === 0).map((body) => body.meta)).toEqual([
      { label: 'Pipeline Fraud gate: Route', scenarioId: 'f10-gate-then-llm-summary' },
      { label: 'Pipeline Fraud gate: Prioritize', scenarioId: 'f8-investigation-queue-priority' },
      { label: 'Pipeline Fraud gate: Guard', scenarioId: 'f10-gate-then-llm-summary' },
    ]);

    expect(result).toMatchObject({
      presetId: 'fraud-gate',
      mode: 'live',
      planned: 10,
      asked: ['route', 'prioritize', 'guard'],
      stop: null,
      budgetUsd: null,
      firstError: null,
    });
    expect(result?.counts).toMatchObject({
      total: 30,
      done: 30,
      answered: 30,
      failed: 0,
      inputTokens: 6000,
      outputTokens: 90,
    });
    expect(result?.rows.map((row) => row.id).sort()).toEqual(
      Array.from({ length: 10 }, (_, index) => idOf(index + 1)),
    );
    expect(result?.rows.every((row) => STAGE_KINDS.every((kind) => row.stages[kind]?.answer))).toBe(
      true,
    );
    expect(getPipeline().batch).toEqual({
      status: 'finished',
      stages: expect.any(Array),
      planned: 10,
      result,
    });
    expect(getPipeline().batch.stages.map((stage) => stage.state)).toEqual([
      'done',
      'done',
      'done',
    ]);
  });

  it('leaves rows that the chain can replay with other thresholds and the same calls', async () => {
    const { client } = fakeClient();
    const result = await startBatch(batchArgs(client));
    const rows = result?.rows ?? [];
    const where = (outcomes: ReturnType<typeof replayChain>, n: number) =>
      outcomes.find((outcome) => outcome.id === idOf(n));

    const outcomes = replayChain(defaultChain(fraudGate), rows, labels);
    expect(where(outcomes, 2)).toMatchObject({
      status: 'settled',
      settledAt: 'route',
      outcome: 'Released',
      chainMs: 100,
    });
    expect(where(outcomes, 3)).toMatchObject({
      status: 'settled',
      settledAt: 'guard',
      outcome: 'Released after check',
      chainMs: 330,
    });
    expect(where(outcomes, 1)).toMatchObject({
      status: 'queue',
      tag: { label: 'Soon' },
      chainMs: 330,
    });
    expect(where(outcomes, 7)).toMatchObject({
      status: 'queue',
      tag: { label: 'Urgent' },
      chainMs: 330,
    });
    expect(outcomes.filter((outcome) => outcome.status === 'queue')).toHaveLength(3);

    const withoutRoute = replayChain(
      setStageEnabled(defaultChain(fraudGate), 'route', false),
      rows,
      labels,
    );
    expect(where(withoutRoute, 2)).toMatchObject({ status: 'queue', tag: { label: 'High' } });
  });

  it('asks the enabled stages first, so every stage that is off still covers every order', async () => {
    const { client, calls } = fakeClient();
    const result = await startBatch(
      batchArgs(client, { chain: setStageEnabled(defaultChain(fraudGate), 'prioritize', false) }),
    );
    expect(calls.decide.map(stageOf)).toEqual([
      ...block('route', 10),
      ...block('guard', 10),
      ...block('prioritize', 10),
    ]);
    expect(result?.asked).toEqual(['route', 'guard', 'prioritize']);
  });

  it('stops starting orders when the budget is spent, and keeps the rows that finished', async () => {
    const { client, calls } = fakeClient();
    const result = await startBatch(batchArgs(client, { budgetUsd: 5, price: DOLLAR_A_CALL }));

    expect(calls.decide).toHaveLength(5);
    expect(result?.stop).toEqual({ reason: 'budget', code: null });
    expect(result?.budgetUsd).toBe(5);
    expect(result?.asked).toEqual(['route']);
    expect(result?.rows).toHaveLength(5);
    expect(result?.counts).toMatchObject({ done: 5, spentUsd: 5 });
    expect(getPipeline().batch.status).toBe('finished');
  });

  it('starts no further stage once the first stage has used the whole budget', async () => {
    const { client, calls } = fakeClient();
    const result = await startBatch(batchArgs(client, { budgetUsd: 10, price: DOLLAR_A_CALL }));
    expect(calls.decide).toHaveLength(10);
    expect(result?.asked).toEqual(['route']);
    expect(result?.stop).toEqual({ reason: 'budget', code: null });
  });

  it('has no budget without a price, because nothing is costed', async () => {
    const { client, calls } = fakeClient();
    const result = await startBatch(batchArgs(client, { budgetUsd: 1, price: null }));
    expect(calls.decide).toHaveLength(30);
    expect(result?.stop).toBeNull();
  });

  it('stops when cancelled and keeps the orders that had finished', async () => {
    const { client, calls } = fakeClient((asked) =>
      asked.call <= 3 ? byOrder(asked) : untilCancelled<DecideSuccess>(asked.signal),
    );
    const running = startBatch(batchArgs(client));
    await vi.waitFor(() => expect(calls.decide).toHaveLength(4));

    cancelBatch();
    const result = await running;
    expect(result?.stop).toEqual({ reason: 'cancelled', code: null });
    expect(result?.rows).toHaveLength(3);
    expect(result?.asked).toEqual(['route']);
    expect(calls.decide).toHaveLength(4);
    expect(getPipeline().batch.status).toBe('finished');
  });

  it('stops after five failures in a row of a kind that retrying cannot fix', async () => {
    const { client, calls } = fakeClient(() =>
      fail(labError('forbidden', 'The key has no access.')),
    );
    const result = await startBatch(batchArgs(client));
    expect(calls.decide).toHaveLength(FATAL_STREAK);
    expect(result?.stop).toEqual({ reason: 'fatal_errors', code: 'forbidden' });
    expect(result?.firstError).toMatchObject({ code: 'forbidden' });
    expect(result?.asked).toEqual(['route']);
  });

  it('counts the orders that have no recording and carries on, in Recorded mode', async () => {
    const { client } = fakeClient((asked) =>
      orderNumber(asked.body) > 6
        ? fail(labError('recording_miss', 'There is no recording for this request.'))
        : byOrder(asked),
    );
    const result = await startBatch(batchArgs(client, { mode: 'recorded' }));

    expect(result).toMatchObject({
      mode: 'recorded',
      stop: null,
      asked: ['route', 'prioritize', 'guard'],
      firstError: { code: 'recording_miss' },
    });
    expect(result?.counts).toMatchObject({ recordingMisses: 12, failed: 12, answered: 18 });
    const outcomes = replayChain(defaultChain(fraudGate), result?.rows ?? [], labels);
    const unresolved = outcomes.filter((outcome) => outcome.status === 'unresolved');
    expect(unresolved.map((outcome) => outcome.id).sort()).toEqual([7, 8, 9, 10].map(idOf));
    expect(unresolved.every((outcome) => outcome.unresolvedAt === 'route')).toBe(true);
  });

  it('shows each stage while the run is going', async () => {
    const reply = gate<Result<DecideSuccess>>();
    const { client, calls } = fakeClient(() => reply.promise);
    const running = startBatch(batchArgs(client));
    await vi.waitFor(() => expect(calls.decide).toHaveLength(1));

    expect(getPipeline().batch).toMatchObject({ status: 'running', planned: 10, result: null });
    expect(getPipeline().batch.stages.map((stage) => [stage.kind, stage.state])).toEqual([
      ['route', 'running'],
      ['prioritize', 'waiting'],
      ['guard', 'waiting'],
    ]);

    cancelBatch();
    reply.open(fail(labError('cancelled', 'The request was cancelled.')));
    await running;
  });

  it('does not start with problems in the plan, with no stage, or with no orders', async () => {
    const { client, calls } = fakeClient();
    expect(
      await startBatch(
        batchArgs(client, {
          plan: {
            tasks: batchPlan().tasks,
            problems: ['The Prioritize stage needs a scenario that is not in the catalog.'],
          },
        }),
      ),
    ).toBeNull();
    expect(await startBatch(batchArgs(client, { plan: { tasks: [], problems: [] } }))).toBeNull();
    expect(await startBatch(batchArgs(client, { records: [] }))).toBeNull();
    expect(calls.decide).toHaveLength(0);
    expect(getPipeline().batch).toEqual(IDLE_BATCH);
  });

  it('does not start a second run while one is going', async () => {
    const reply = gate<Result<DecideSuccess>>();
    const { client, calls } = fakeClient(() => reply.promise);
    const first = startBatch(batchArgs(client));
    await vi.waitFor(() => expect(calls.decide).toHaveLength(1));

    expect(await startBatch(batchArgs(client))).toBeNull();
    cancelBatch();
    reply.open(fail(labError('cancelled', 'The request was cancelled.')));
    expect((await first)?.stop).toEqual({ reason: 'cancelled', code: null });
  });

  it('drops a run when the page is reset, and leaves nothing behind', async () => {
    const reply = gate<Result<DecideSuccess>>();
    const { client, calls } = fakeClient(() => reply.promise);
    const running = startBatch(batchArgs(client));
    await vi.waitFor(() => expect(calls.decide).toHaveLength(1));

    resetPipeline();
    reply.open(decided('route', routeAnswer(0.9)));
    expect(await running).toBeNull();
    expect(getPipeline().batch).toEqual(IDLE_BATCH);
  });

  it('clears a finished run but not one in progress', async () => {
    const reply = gate<Result<DecideSuccess>>();
    const { client, calls } = fakeClient(() => reply.promise);
    const running = startBatch(batchArgs(client));
    await vi.waitFor(() => expect(calls.decide).toHaveLength(1));

    clearBatch();
    expect(getPipeline().batch.status).toBe('running');

    cancelBatch();
    reply.open(fail(labError('cancelled', 'The request was cancelled.')));
    await running;
    clearBatch();
    expect(getPipeline().batch).toEqual(IDLE_BATCH);
  });
});

/* ------------------------------------------------------------------ a few summaries */

const summaryJobs = (count: number): SummaryJob[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `ORD-${index + 1}`,
    bookingText: `Booking ${index + 1}`,
    readings: [{ name: 'priority', value: 'High' }],
  }));

describe('summariseQueue', () => {
  it('writes a summary for five orders at most, one after the other, and measures each', async () => {
    let active = 0;
    let most = 0;
    const { client, calls } = fakeClient(byOrder, async () => {
      active += 1;
      most = Math.max(most, active);
      await tick();
      active -= 1;
      return written();
    });
    await summariseQueue({ client, jobs: summaryJobs(7) });

    expect(calls.llm).toHaveLength(5);
    expect(most).toBe(1);
    expect(getPipeline().summaries).toEqual({
      status: 'finished',
      total: 5,
      samples: Array.from({ length: 5 }, () => ({ inputTokens: 300, outputTokens: 80, ms: 900 })),
      results: Array.from({ length: 5 }, (_, index) => ({
        id: `ORD-${index + 1}`,
        text: 'Case summary.',
      })),
      error: null,
    });

    const request = calls.llm[0];
    const content = request?.messages.at(-1)?.content ?? '';
    expect(content).toContain('Booking 1');
    expect(content).toContain('- priority: High');
    expect(request?.maxOutputTokens).toBe(400);
    expect(request?.meta).toEqual({ label: 'Investigator summary for ORD-1' });
  });

  it('shows the summaries so far while it runs', async () => {
    const second = gate<Result<LlmSuccess>>();
    const { client, calls } = fakeClient(byOrder, (call) =>
      call === 1 ? written('First.') : second.promise,
    );
    const running = summariseQueue({ client, jobs: summaryJobs(2) });

    await vi.waitFor(() => expect(calls.llm).toHaveLength(2));
    expect(getPipeline().summaries).toMatchObject({
      status: 'running',
      total: 2,
      results: [{ id: 'ORD-1', text: 'First.' }],
      error: null,
    });

    second.open(written('Second.'));
    await running;
    expect(getPipeline().summaries).toMatchObject({ status: 'finished', total: 2 });
    expect(getPipeline().summaries.results.map((result) => result.text)).toEqual([
      'First.',
      'Second.',
    ]);
  });

  it('stops at the first failure and keeps what it measured before it', async () => {
    const { client, calls } = fakeClient(byOrder, (call) =>
      call === 3 ? fail(labError('upstream_error', 'The chat model did not answer.')) : written(),
    );
    await summariseQueue({ client, jobs: summaryJobs(5) });

    expect(calls.llm).toHaveLength(3);
    expect(getPipeline().summaries).toMatchObject({
      status: 'finished',
      total: 5,
      error: { code: 'upstream_error' },
    });
    expect(getPipeline().summaries.samples).toHaveLength(2);
    expect(getPipeline().summaries.results).toHaveLength(2);
  });

  it('records no tokens for a reply that reports none, so the means use only what was measured', async () => {
    const { client } = fakeClient(byOrder, (call) =>
      call === 1 ? written('No usage.', { usage: null }) : written(),
    );
    await summariseQueue({ client, jobs: summaryJobs(2) });
    expect(getPipeline().summaries.samples).toEqual([
      { inputTokens: null, outputTokens: null, ms: 900 },
      { inputTokens: 300, outputTokens: 80, ms: 900 },
    ]);
  });

  it('stops when cancelled, without an error', async () => {
    const { client, calls } = fakeClient(byOrder, (call, signal) =>
      call === 1 ? written() : untilCancelled<LlmSuccess>(signal),
    );
    const running = summariseQueue({ client, jobs: summaryJobs(5) });
    await vi.waitFor(() => expect(calls.llm).toHaveLength(2));

    cancelSummaries();
    await running;
    expect(calls.llm).toHaveLength(2);
    expect(getPipeline().summaries).toMatchObject({ status: 'finished', error: null });
    expect(getPipeline().summaries.samples).toHaveLength(1);
  });

  it('leaves nothing behind when the page is reset while it runs', async () => {
    const reply = gate<Result<LlmSuccess>>();
    const { client, calls } = fakeClient(byOrder, () => reply.promise);
    const running = summariseQueue({ client, jobs: summaryJobs(3) });
    await vi.waitFor(() => expect(calls.llm).toHaveLength(1));

    resetPipeline();
    reply.open(written());
    await running;
    expect(calls.llm).toHaveLength(1);
    expect(getPipeline().summaries).toEqual(IDLE_SUMMARIES);
  });

  it('does nothing without orders, and does not start twice', async () => {
    const reply = gate<Result<LlmSuccess>>();
    const { client, calls } = fakeClient(byOrder, () => reply.promise);

    await summariseQueue({ client, jobs: [] });
    expect(calls.llm).toHaveLength(0);
    expect(getPipeline().summaries).toEqual(IDLE_SUMMARIES);

    const running = summariseQueue({ client, jobs: summaryJobs(1) });
    await vi.waitFor(() => expect(calls.llm).toHaveLength(1));
    await summariseQueue({ client, jobs: summaryJobs(1) });
    expect(calls.llm).toHaveLength(1);

    reply.open(written());
    await running;
    expect(getPipeline().summaries.status).toBe('finished');
  });

  it('clears finished summaries but not ones in progress, and a new sample run clears them', async () => {
    const reply = gate<Result<LlmSuccess>>();
    const { client, calls } = fakeClient(byOrder, () => reply.promise);
    const running = summariseQueue({ client, jobs: summaryJobs(1) });
    await vi.waitFor(() => expect(calls.llm).toHaveLength(1));

    clearSummaries();
    expect(getPipeline().summaries.status).toBe('running');

    reply.open(written());
    await running;
    clearSummaries();
    expect(getPipeline().summaries).toEqual(IDLE_SUMMARIES);

    await summariseQueue({ client: fakeClient().client, jobs: summaryJobs(1) });
    expect(getPipeline().summaries.status).toBe('finished');
    await startBatch(batchArgs(fakeClient().client));
    expect(getPipeline().summaries).toEqual(IDLE_SUMMARIES);
  });
});
