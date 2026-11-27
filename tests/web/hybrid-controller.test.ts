import { beforeEach, describe, expect, it } from 'vitest';
import {
  labError,
  type DatasetRecord,
  type DecideBody,
  type DecideSuccess,
  type EvalTask,
  type LlmRequest,
  type LlmSuccess,
  type SavedRun,
} from '../../shared/index';
import { fail, succeed, type LabClient, type Result } from '../../web/src/api/client';
import { FATAL_STREAK } from '../../web/src/eval/runEvaluation';
import { getRunStore, resetRunStore } from '../../web/src/eval/runStore';
import { ASK_NOW, type ResolvedSource } from '../../web/src/tabs/hybrid/hybridPlan';
import {
  cancelHybridRun,
  chooseSource,
  getHybridRunState,
  resetHybridRun,
  startHybridRun,
  subscribeHybridRun,
  type HybridRunInput,
} from '../../web/src/tabs/hybrid/hybridRun';
import { DEFAULT_SYSTEM_PROMPT } from '../../web/src/tabs/hybrid/llmPrompt';

const BASE_TIME = Date.UTC(2026, 0, 15, 9, 15, 0);

const task: EvalTask = {
  datasetId: 'orders-lab',
  stateMode: 'template',
  stateTemplate: 'Order to {{city}}, declared {{declared_value_usd}} USD',
  stateFields: [],
  questions: { is_fraud: { type: 'noul', instructions: 'Is this order fraudulent?' } },
  targets: [{ kind: 'binary', question: 'is_fraud', labelColumn: 'is_fraud', positive: true }],
  sliceColumns: [],
  idColumn: 'order_id',
};

function makeRecords(count = 12): DatasetRecord[] {
  return Array.from({ length: count }, (_, index) => ({
    order_id: `o${index + 1}`,
    city: index % 2 === 0 ? 'Rotterdam' : 'Antwerp',
    declared_value_usd: 100 + index,
    is_fraud: index % 4 === 0,
  }));
}

function decided(): DecideSuccess {
  return {
    ok: true,
    result: {
      model: 'test-model',
      answers: { is_fraud: { type: 'noul', probability: 0.7 } },
      usage: { inputTokens: 100, outputTokens: 4, totalTokens: 104 },
    },
    raw: {},
    timing: { upstreamMs: 80, totalMs: 95, attempts: 1 },
    model: { deployment: 'test', responseModel: null },
    warnings: [],
    source: 'live',
  };
}

const GOOD = { is_fraud: { answer: true, confidence: 0.9 } };

function replied(overrides: Partial<LlmSuccess> = {}): LlmSuccess {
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

type Later<T> = Result<T> | Promise<Result<T>>;

interface LabOverrides {
  /** `call` counts from 1 in the order the requests were made. */
  decide?: (call: number, body: DecideBody) => Later<DecideSuccess>;
  llm?: (call: number, body: LlmRequest) => Later<LlmSuccess>;
}

type Client = Pick<LabClient, 'decide' | 'llm'>;

function fakeLab(overrides: LabOverrides = {}): {
  client: Client;
  calls: { decide: DecideBody[]; llm: LlmRequest[] };
} {
  const calls = { decide: [] as DecideBody[], llm: [] as LlmRequest[] };
  const client = {
    decide: async (body: DecideBody) => {
      calls.decide.push(body);
      return (overrides.decide ?? (() => succeed(decided())))(calls.decide.length, body);
    },
    llm: async (body: LlmRequest) => {
      calls.llm.push(body);
      return (overrides.llm ?? (() => succeed(replied())))(calls.llm.length, body);
    },
  } as unknown as Client;
  return { client, calls };
}

function deferred(): { promise: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const ASK: ResolvedSource = { kind: 'ask' };

/** A clock that moves a second on every reading, so runs get different ids and progress is never held back. */
function steppingClock(): () => number {
  let time = BASE_TIME;
  return () => {
    time += 1000;
    return time;
  };
}

function input(client: Client, overrides: Partial<HybridRunInput> = {}): HybridRunInput {
  return {
    client,
    mode: 'live',
    maxConcurrency: 4,
    scenario: {
      id: 'orders-lab-scenario',
      title: 'Orders lab',
      suggestedBands: { review: 0.3, hold: 0.7 },
    },
    task,
    records: makeRecords(),
    decision: ASK,
    chat: ASK,
    decisionPrice: null,
    chatPrice: null,
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    maxOutputTokens: null,
    budgetUsd: null,
    now: steppingClock(),
    ...overrides,
  };
}

const labelsInHistory = (): string[] => getRunStore().runs.map((run) => run.label);

beforeEach(() => {
  resetHybridRun();
  resetRunStore();
});

describe('a run of both models', () => {
  it('asks Decision, then the chat model, about the same orders, and keeps both runs', async () => {
    const { client, calls } = fakeLab();
    const orders = makeRecords();
    expect(await startHybridRun(input(client, { records: orders }))).toEqual({ started: true });

    expect(calls.decide).toHaveLength(12);
    expect(calls.llm).toHaveLength(12);
    const { active, pair, last } = getHybridRunState();
    expect(active).toBeNull();
    expect(pair?.decision?.label).toBe('Decision');
    expect(pair?.chat?.label).toBe('Chat model');
    const ids = orders.map((record) => String(record['order_id']));
    expect(pair?.decision?.rows.map((row) => row.id)).toEqual(ids);
    expect(pair?.chat?.rows.map((row) => row.id)).toEqual(ids);
    expect(pair).toMatchObject({
      scenarioId: 'orders-lab-scenario',
      scenarioTitle: 'Orders lab',
      orders: 12,
    });
    expect(pair?.suggestedBands).toEqual({ review: 0.3, hold: 0.7 });
    expect(last?.steps.map((step) => step.step)).toEqual(['decision', 'chat']);
    expect(last?.skipped).toBeNull();
  });

  it('marks the chat model run as live and keeps the Decision run in the mode it was made in', async () => {
    const { client } = fakeLab();
    await startHybridRun(input(client, { mode: 'recorded', maxConcurrency: 2 }));
    const { pair } = getHybridRunState();
    expect(pair?.decision?.mode).toBe('recorded');
    expect(pair?.chat?.mode).toBe('live');
    expect(pair?.chat?.config.sampleSize).toBeNull();
    expect(pair?.decision?.config.concurrency).toBe(2);
  });

  it('adds both runs to the run history, the chat model first, so the Decision run is the one shown', async () => {
    const { client } = fakeLab();
    await startHybridRun(input(client));
    const store = getRunStore();
    expect(labelsInHistory()).toEqual(['Decision', 'Chat model']);
    expect(store.selectedId).toBe(getHybridRunState().pair?.decision?.id);
  });

  it('reports which side is being asked, and nothing once it is over', async () => {
    const { client } = fakeLab();
    const seen: Array<string | null> = [];
    const stop = subscribeHybridRun(() => seen.push(getHybridRunState().active?.step ?? null));
    await startHybridRun(input(client));
    stop();
    expect(seen).toContain('decision');
    expect(seen).toContain('chat');
    expect(seen.indexOf('decision')).toBeLessThan(seen.indexOf('chat'));
    expect(seen[seen.length - 1]).toBeNull();
    expect(getHybridRunState().active).toBeNull();
  });

  it('counts the orders of each step from the start, so the progress bar has its full length', async () => {
    const gate = deferred();
    const { client } = fakeLab({
      decide: async () => {
        await gate.promise;
        return succeed(decided());
      },
    });
    const running = startHybridRun(input(client));
    await tick();
    expect(getHybridRunState().active).toMatchObject({
      step: 'decision',
      cancelling: false,
      counts: { total: 12, done: 0 },
    });
    gate.release();
    await running;
  });

  it('refuses to start while a run is going', async () => {
    const gate = deferred();
    const { client } = fakeLab({
      decide: async () => {
        await gate.promise;
        return succeed(decided());
      },
    });
    const first = startHybridRun(input(client));
    await tick();
    expect(await startHybridRun(input(client))).toEqual({
      started: false,
      reason: 'A run is already in progress.',
    });
    gate.release();
    await first;
    expect(getHybridRunState().pair?.decision).not.toBeNull();
  });

  it("does not start without a place to get each side's answers, or without orders", async () => {
    const { client, calls } = fakeLab();
    expect((await startHybridRun(input(client, { chat: { kind: 'none' } }))).started).toBe(false);
    expect((await startHybridRun(input(client, { decision: { kind: 'none' } }))).started).toBe(
      false,
    );
    expect((await startHybridRun(input(client, { records: [] }))).started).toBe(false);
    expect(calls.decide).toHaveLength(0);
    expect(getHybridRunState().active).toBeNull();
  });
});

describe('saved runs', () => {
  async function firstRun(): Promise<{
    lab: ReturnType<typeof fakeLab>;
    decisionRun: SavedRun;
    decision: ResolvedSource;
    chat: ResolvedSource;
  }> {
    const lab = fakeLab();
    await startHybridRun(input(lab.client));
    const { pair } = getHybridRunState();
    if (!pair?.decision || !pair.chat) throw new Error('The first run should have made both runs.');
    return {
      lab,
      decisionRun: pair.decision,
      decision: { kind: 'saved', run: pair.decision },
      chat: { kind: 'saved', run: pair.chat },
    };
  }

  it('asks only the chat model when Decision comes from a saved run', async () => {
    const { lab, decisionRun, decision } = await firstRun();
    await startHybridRun(input(lab.client, { decision }));
    expect(lab.calls.decide).toHaveLength(12);
    expect(lab.calls.llm).toHaveLength(24);
    const { pair, last } = getHybridRunState();
    expect(last?.steps.map((step) => step.step)).toEqual(['chat']);
    expect(pair?.decision).toBe(decisionRun);
  });

  it('asks only Decision when the chat model comes from a saved run', async () => {
    const { lab, chat } = await firstRun();
    await startHybridRun(input(lab.client, { chat }));
    expect(lab.calls.decide).toHaveLength(24);
    expect(lab.calls.llm).toHaveLength(12);
    expect(getHybridRunState().last?.steps.map((step) => step.step)).toEqual(['decision']);
  });

  it('sends nothing when both sides are saved, and still says that a comparison was made', async () => {
    const { lab, decision, chat } = await firstRun();
    const before = getHybridRunState().last?.serial ?? 0;
    await startHybridRun(input(lab.client, { decision, chat }));
    expect(lab.calls.decide).toHaveLength(12);
    expect(lab.calls.llm).toHaveLength(12);
    const { last, pair } = getHybridRunState();
    expect(last?.steps).toEqual([]);
    expect(last?.serial).toBe(before + 1);
    expect(pair?.decision?.rows).toHaveLength(12);
    expect(pair?.chat?.rows).toHaveLength(12);
  });

  it('cuts a saved run down to the orders being compared', async () => {
    const { lab, decision, chat } = await firstRun();
    await startHybridRun(
      input(lab.client, { decision, chat, records: makeRecords().slice(0, 10) }),
    );
    const { pair } = getHybridRunState();
    expect(pair?.orders).toBe(10);
    expect(pair?.decision?.rows).toHaveLength(10);
    expect(pair?.chat?.rows).toHaveLength(10);
  });

  it('does not add a saved run to the history again', async () => {
    const { lab, decision, chat } = await firstRun();
    const held = labelsInHistory();
    await startHybridRun(input(lab.client, { decision, chat }));
    expect(labelsInHistory()).toEqual(held);
  });
});

describe('which Decision run to use next time', () => {
  it('pins the Decision side to its run after a step that answered every order', async () => {
    const { client } = fakeLab();
    expect(getHybridRunState().decisionChoice).toEqual(ASK_NOW);
    await startHybridRun(input(client));
    const { pair, decisionChoice } = getHybridRunState();
    expect(decisionChoice).toEqual({ kind: 'saved', runId: pair?.decision?.id });
    expect(getHybridRunState().chatChoice).toEqual(ASK_NOW);
  });

  it('leaves it asking when some order failed, because a second run could fill the gap', async () => {
    const { client } = fakeLab({
      decide: (call) =>
        call === 3 ? fail(labError('timeout', 'The request timed out.')) : succeed(decided()),
    });
    await startHybridRun(input(client));
    expect(getHybridRunState().decisionChoice).toEqual(ASK_NOW);
    expect(getHybridRunState().pair?.decision?.rows).toHaveLength(12);
  });

  it('changes only when the choice changes', () => {
    let notified = 0;
    const stop = subscribeHybridRun(() => {
      notified += 1;
    });
    chooseSource('decision', ASK_NOW);
    expect(notified).toBe(0);
    chooseSource('chat', { kind: 'saved', runId: 'run-x' });
    chooseSource('chat', { kind: 'saved', runId: 'run-x' });
    expect(notified).toBe(1);
    expect(getHybridRunState().chatChoice).toEqual({ kind: 'saved', runId: 'run-x' });
    chooseSource('chat', ASK_NOW);
    expect(getHybridRunState().chatChoice).toEqual(ASK_NOW);
    stop();
  });
});

describe('when a step fails', () => {
  it('does not ask the chat model when Decision could not be reached, and says so', async () => {
    const { client, calls } = fakeLab({
      decide: () => fail(labError('not_configured', 'No connection is set up.')),
    });
    await startHybridRun(input(client));
    expect(calls.llm).toHaveLength(0);
    const { last, pair } = getHybridRunState();
    expect(last?.skipped).toBe('The chat model was not asked, because the Decision run stopped.');
    expect(last?.steps).toHaveLength(1);
    expect(last?.steps[0]).toMatchObject({
      step: 'decision',
      stopReason: 'fatal_errors',
      runId: null,
    });
    expect(pair).toBeNull();
    expect(labelsInHistory()).toEqual([]);
  });

  it('keeps the Decision run when the chat model cannot be reached, and drops the empty chat run', async () => {
    const { client, calls } = fakeLab({
      llm: () => fail(labError('not_configured', 'The chat model is not set up.')),
    });
    await startHybridRun(input(client));
    expect(calls.llm.length).toBeGreaterThanOrEqual(FATAL_STREAK);
    expect(calls.llm.length).toBeLessThan(12);
    const { last, pair } = getHybridRunState();
    expect(last?.steps[1]).toMatchObject({
      step: 'chat',
      stopReason: 'fatal_errors',
      stopCode: 'not_configured',
      runId: null,
    });
    expect(last?.steps[1]?.firstError?.code).toBe('not_configured');
    expect(pair?.decision?.rows).toHaveLength(12);
    expect(pair?.chat).toBeNull();
    expect(labelsInHistory()).toEqual(['Decision']);
  });

  it('keeps a chat model run in which no reply could be read, so the health table can say why', async () => {
    const { client } = fakeLab({
      llm: () => succeed(replied({ text: 'Sure, it looks fine to me.', json: null })),
    });
    await startHybridRun(input(client));
    const { last, pair } = getHybridRunState();
    expect(last?.steps[1]).toMatchObject({ step: 'chat', stopReason: null, runId: null });
    expect(pair?.chat?.rows).toHaveLength(12);
    expect(pair?.chat?.rows.every((row) => row.answers === null)).toBe(true);
    expect(labelsInHistory()).toEqual(['Decision']);
  });

  it('keeps the earlier comparison when nothing new could be made', async () => {
    const { client } = fakeLab();
    await startHybridRun(input(client));
    const earlier = getHybridRunState().pair;
    expect(earlier).not.toBeNull();
    const broken = fakeLab({
      decide: () => fail(labError('unauthorized', 'The key was refused.')),
    });
    await startHybridRun(input(broken.client));
    expect(getHybridRunState().pair).toBe(earlier);
    expect(getHybridRunState().last?.steps[0]).toMatchObject({
      step: 'decision',
      stopReason: 'fatal_errors',
    });
  });
});

describe('cancelling', () => {
  it('stops Decision, keeps the orders it answered, and does not ask the chat model', async () => {
    let cancelling: boolean | undefined;
    const { client, calls } = fakeLab({
      decide: (call) => {
        if (call < 3) return succeed(decided());
        cancelHybridRun();
        cancelling = getHybridRunState().active?.cancelling;
        return fail(labError('cancelled', 'The request was cancelled.'));
      },
    });
    await startHybridRun(input(client, { maxConcurrency: 1 }));
    expect(cancelling).toBe(true);
    expect(calls.llm).toHaveLength(0);
    const { last, pair, active } = getHybridRunState();
    expect(active).toBeNull();
    expect(last?.steps[0]).toMatchObject({ step: 'decision', stopReason: 'cancelled' });
    expect(last?.skipped).toBe(
      'The chat model was not asked, because you cancelled the Decision run.',
    );
    expect(pair?.decision?.rows).toHaveLength(2);
    expect(pair?.chat).toBeNull();
    expect(labelsInHistory()).toEqual(['Decision']);
  });

  it('stops the chat model and keeps the replies it finished', async () => {
    const { client } = fakeLab({
      llm: (call) => {
        if (call < 4) return succeed(replied());
        cancelHybridRun();
        return fail(labError('cancelled', 'The request was cancelled.'));
      },
    });
    await startHybridRun(input(client, { maxConcurrency: 1 }));
    const { last, pair } = getHybridRunState();
    expect(last?.steps[1]).toMatchObject({ step: 'chat', stopReason: 'cancelled' });
    expect(pair?.decision?.rows).toHaveLength(12);
    expect(pair?.chat?.rows).toHaveLength(3);
    expect(labelsInHistory()).toEqual(['Decision', 'Chat model']);
  });

  it('does nothing when no run is going', () => {
    cancelHybridRun();
    expect(getHybridRunState().active).toBeNull();
  });

  it('lets a reset end the run without writing into the new state', async () => {
    const gate = deferred();
    const { client } = fakeLab({
      decide: async () => {
        await gate.promise;
        return succeed(decided());
      },
    });
    const running = startHybridRun(input(client));
    await tick();
    resetHybridRun();
    gate.release();
    expect(await running).toEqual({ started: true });
    expect(getHybridRunState()).toMatchObject({ active: null, last: null, pair: null });
    expect(labelsInHistory()).toEqual([]);
  });
});

describe('the chat model budget', () => {
  // Each call reads 100 tokens, which at $1,000 per million is $0.10.
  const price = { inputPerMillionUsd: 1000, outputPerMillionUsd: 0 };

  it('stops the chat model once its spend reaches the budget, and keeps what it answered', async () => {
    const { client, calls } = fakeLab();
    await startHybridRun(input(client, { maxConcurrency: 1, chatPrice: price, budgetUsd: 0.25 }));
    expect(calls.llm).toHaveLength(3);
    const { last, pair } = getHybridRunState();
    expect(last?.steps[1]).toMatchObject({ step: 'chat', stopReason: 'budget', budgetUsd: 0.25 });
    expect(last?.steps[0]?.budgetUsd).toBeNull();
    expect(pair?.chat?.rows).toHaveLength(3);
    expect(pair?.decision?.rows).toHaveLength(12);
  });

  it('has no effect without a price, because nothing can be priced', async () => {
    const { client, calls } = fakeLab();
    await startHybridRun(input(client, { budgetUsd: 0.25 }));
    expect(calls.llm).toHaveLength(12);
    expect(getHybridRunState().last?.steps[1]).toMatchObject({ stopReason: null, budgetUsd: null });
  });
});
