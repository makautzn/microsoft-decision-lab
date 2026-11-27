import {
  ScenarioSchema,
  labError,
  type Answer,
  type DatasetRecord,
  type DecideBody,
  type DecideSuccess,
  type LlmRequest,
  type LlmSuccess,
  type Scenario,
  type Usage,
} from '@shared/index';
import f10Json from '../../scenarios/f10-gate-then-llm-summary.json';
import f8Json from '../../scenarios/f8-investigation-queue-priority.json';
import {
  fail,
  succeed,
  type CallOptions,
  type LabClient,
  type Result,
} from '../../web/src/api/client';
import {
  defaultChain,
  type ChainConfig,
  type ReplayRow,
  type StageReading,
} from '../../web/src/tabs/pipeline/chain';
import {
  STAGE_DEFINITIONS,
  STAGE_KINDS,
  presetById,
  type StageKind,
} from '../../web/src/tabs/pipeline/presets';

/** The two scenarios the Pipeline stages come from, as the catalog serves them. */
export const f10: Scenario = ScenarioSchema.parse(f10Json);
export const f8: Scenario = ScenarioSchema.parse(f8Json);
export const scenarios = (): Scenario[] => [f10, f8];

export const fraudGate = presetById('fraud-gate');

const usage = (inputTokens: number, outputTokens = 3): Usage => ({
  inputTokens,
  outputTokens,
  totalTokens: inputTokens + outputTokens,
});

export function routeAnswer(approve: number): Answer {
  const rest = (1 - approve) / 3;
  return {
    type: 'choice',
    choice: approve >= 0.5 ? 'approve' : 'manual_review',
    confidence: Math.max(approve, rest),
    probabilities: { approve, step_up_verify: rest, manual_review: rest, hold: rest },
  };
}

/** A score answer over four levels whose expected level is `score`. */
export function priorityAnswer(score: number): Answer {
  return {
    type: 'score',
    score,
    confidence: 0.6,
    levels: [0, 1, 2, 3].map((index) => ({ index, label: null, probability: null })),
  };
}

export const guardAnswer = (probability: number): Answer => ({ type: 'noul', probability });

export interface Measured {
  ms?: number;
  tokens?: number;
}

export function reading(answer: Answer, measured: Measured = {}): StageReading {
  return {
    answer,
    latencyMs: measured.ms ?? 100,
    usage: usage(measured.tokens ?? 200),
    error: null,
  };
}

export function failedReading(code = 'timeout'): StageReading {
  return {
    answer: null,
    latencyMs: null,
    usage: null,
    error: { code, message: 'The request failed.' },
  };
}

export interface RowSpec {
  route?: StageReading;
  prioritize?: StageReading;
  guard?: StageReading;
  fraud?: boolean | null;
}

/** An order with the readings of the stages it has. */
export function replayRow(id: string, spec: RowSpec): ReplayRow {
  const record: DatasetRecord = { order_id: id };
  if (spec.fraud !== null && spec.fraud !== undefined) record.is_fraud = spec.fraud;
  const stages: ReplayRow['stages'] = {};
  for (const kind of ['route', 'prioritize', 'guard'] as const satisfies readonly StageKind[]) {
    const stage = spec[kind];
    if (stage) stages[kind] = stage;
  }
  return { id, record, stages };
}

export const defaultChainConfig = (): ChainConfig => defaultChain(fraudGate);

/** Every stage answers: the route, priority and guard readings, at 100, 110 and 120 ms. */
export const full = (
  route: number,
  prioritize: number,
  guard: number,
  fraud: boolean | null,
): RowSpec => ({
  route: reading(routeAnswer(route), { ms: 100 }),
  prioritize: reading(priorityAnswer(prioritize), { ms: 110 }),
  guard: reading(guardAnswer(guard), { ms: 120 }),
  fraud,
});

/** Ten orders with known paths under the default chain. */
export function tenOrders(): ReplayRow[] {
  return [
    replayRow('o1', full(0.9, 0, 0.9, false)), // settled at Route
    replayRow('o2', full(0.8, 0, 0.9, false)), // settled at Route
    replayRow('o3', full(0.75, 0, 0.9, true)), // fraud, settled at Route
    replayRow('o4', full(0.2, 0.4, 0.1, false)), // settled at Guard
    replayRow('o5', full(0.1, 2.6, 0.9, true)), // fraud, queue, Urgent
    replayRow('o6', full(0.3, 1.2, 0.5, false)), // queue, Soon
    replayRow('o7', full(0.4, 2.1, 0.6, true)), // fraud, queue, High
    replayRow('o8', full(0.2, 0.2, 0.95, null)), // no label, queue, Routine
    replayRow('o9', { route: failedReading(), fraud: true }), // fraud, unresolved at Route
    replayRow('o10', {
      route: reading(routeAnswer(0.2), { ms: 100 }),
      prioritize: failedReading('upstream_error'),
      fraud: false,
    }), // unresolved at Prioritize
  ];
}

/** Records shaped like the logistics dataset: enough of the columns for the run sample and the funnel. */
export function syntheticRecords(count: number): DatasetRecord[] {
  const actions = ['approve', 'step_up_verify', 'manual_review', 'hold'];
  const risks = ['low', 'medium', 'high', 'critical'];
  return Array.from({ length: count }, (_, index) => ({
    order_id: `ORD-${String(index + 1).padStart(6, '0')}`,
    is_fraud: index % 5 === 0,
    recommended_action: actions[index % actions.length] ?? 'approve',
    risk_level: risks[index % risks.length] ?? 'low',
    segment: index % 2 === 0 ? 'retail' : 'wholesale',
    region: index % 3 === 0 ? 'north' : 'south',
    difficulty: index % 4 === 0 ? 'hard' : 'easy',
    lang: 'en',
  }));
}

/* ------------------------------------------------------------------ a fake client */

const LATENCY: Record<StageKind, number> = { route: 100, prioritize: 110, guard: 120 };

/** A Decision reply holding one answer. Each stage takes its own time: Route 100 ms, Prioritize 110 ms, Guard 120 ms. */
export function decided(
  kind: StageKind,
  answer: Answer,
  source: DecideSuccess['source'] = 'live',
): Result<DecideSuccess> {
  return succeed({
    ok: true,
    result: {
      model: 'test-model',
      answers: { [STAGE_DEFINITIONS[kind].question]: answer },
      usage: { inputTokens: 200, outputTokens: 3, totalTokens: 203 },
    },
    raw: {},
    timing: { upstreamMs: LATENCY[kind], totalMs: LATENCY[kind] + 15, attempts: 1 },
    model: { deployment: 'test', responseModel: null },
    warnings: [],
    source,
  });
}

/** A chat model reply: 300 tokens in, 80 out, 900 ms. */
export function written(
  text = 'Case summary.',
  overrides: Partial<LlmSuccess> = {},
): Result<LlmSuccess> {
  return succeed({
    ok: true,
    text,
    json: null,
    usage: { inputTokens: 300, outputTokens: 80, totalTokens: 380 },
    timing: { upstreamMs: 900, totalMs: 940, attempts: 1 },
    model: { deployment: 'chat-test', responseModel: null },
    finishReason: 'stop',
    warnings: [],
    ...overrides,
  });
}

export interface Asked {
  kind: StageKind;
  body: DecideBody;
  call: number;
  signal: AbortSignal | undefined;
}
export type DecideReply = (asked: Asked) => Result<DecideSuccess> | Promise<Result<DecideSuccess>>;
export type LlmReply = (
  call: number,
  signal: AbortSignal | undefined,
) => Result<LlmSuccess> | Promise<Result<LlmSuccess>>;

/** The stage a request belongs to, by the one question it holds. */
export function stageOf(body: DecideBody): StageKind {
  const kind = STAGE_KINDS.find(
    (candidate) => STAGE_DEFINITIONS[candidate].question in body.questions,
  );
  if (!kind) throw new Error('The request holds no question of the Pipeline.');
  return kind;
}

/** The number in the order id of a request whose booking text is "Order ORD-000007 in north". */
export function orderNumber(body: DecideBody): number {
  const match = typeof body.state === 'string' ? /ORD-(\d+)/.exec(body.state) : null;
  return Number(match?.[1] ?? 0);
}

/** Even orders are released at Route, orders 3 and 9 at Guard, and the others reach the queue. */
function answerFor(kind: StageKind, n: number): Answer {
  switch (kind) {
    case 'route':
      return routeAnswer(n % 2 === 0 ? 0.9 : 0.2);
    case 'prioritize':
      return priorityAnswer(n % 4);
    case 'guard':
      return guardAnswer(n % 3 === 0 ? 0.1 : 0.8);
  }
}

export const byOrder: DecideReply = ({ kind, body }) =>
  decided(kind, answerFor(kind, orderNumber(body)));

/** The readings of an order that no stage settles: priority High (2.1). */
export const QUEUE_ANSWERS: Record<StageKind, Answer> = {
  route: routeAnswer(0.2),
  prioritize: priorityAnswer(2.1),
  guard: guardAnswer(0.8),
};

export const replyWith =
  (answers: Partial<Record<StageKind, Answer>> = {}): DecideReply =>
  ({ kind }) =>
    decided(kind, answers[kind] ?? QUEUE_ANSWERS[kind]);

export function fakeClient(
  decide: DecideReply = byOrder,
  llm: LlmReply = () => written(),
): {
  client: Pick<LabClient, 'decide' | 'llm'>;
  calls: { decide: DecideBody[]; llm: LlmRequest[] };
} {
  const calls: { decide: DecideBody[]; llm: LlmRequest[] } = { decide: [], llm: [] };
  const client = {
    decide: async (body: DecideBody, options?: CallOptions) => {
      calls.decide.push(body);
      return decide({
        kind: stageOf(body),
        body,
        call: calls.decide.length,
        signal: options?.signal,
      });
    },
    llm: async (body: LlmRequest, options?: CallOptions) => {
      calls.llm.push(body);
      return llm(calls.llm.length, options?.signal);
    },
  } as unknown as Pick<LabClient, 'decide' | 'llm'>;
  return { client, calls };
}

/** A promise that the test settles when it chooses. */
export function gate<T>(): { promise: Promise<T>; open: (value: T) => void } {
  let open: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

/** A reply that waits until the call is cancelled and then fails the way the client does. */
export const untilCancelled = <T>(signal: AbortSignal | undefined): Promise<Result<T>> =>
  new Promise((resolve) => {
    signal?.addEventListener('abort', () =>
      resolve(fail(labError('cancelled', 'The request was cancelled.'))),
    );
  });

export const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
