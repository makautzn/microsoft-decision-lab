import { describe, expect, it } from 'vitest';
import type { EvalRow, EvalTask } from '../../shared/index';
import { makeSavedRun } from '../helpers/savedRun';
import {
  CHAT_YES_FROM,
  DEFAULT_BANDS,
  analyseCascade,
  bandsFromScenario,
  cascadeTarget,
  describeEscalation,
  describeIgnored,
  ignoredTotal,
  pairRuns,
  readThreshold,
  routeScore,
  setBand,
  summarizeCascade,
  thresholdText,
  type Bands,
  type Ignored,
} from '../../web/src/tabs/hybrid/cascade';

const baseTask = makeSavedRun().task;
const target = {
  kind: 'binary',
  question: 'fraud',
  labelColumn: 'is_fraud',
  positive: true,
} as const;

/** Ten orders, with what Decision and the chat model each said, worked out by hand in the tests below. */
const ORDERS = [
  { id: '1', fraud: true, d: 0.95, c: 0.9, dMs: 10, cMs: 900 },
  { id: '2', fraud: true, d: 0.8, c: 0.2, dMs: 20, cMs: 800 },
  { id: '3', fraud: true, d: 0.6, c: 0.9, dMs: 30, cMs: 1200 },
  { id: '4', fraud: true, d: 0.4, c: 0.8, dMs: 40, cMs: 1000 },
  { id: '5', fraud: true, d: 0.1, c: 0.9, dMs: 50, cMs: 700 },
  { id: '6', fraud: false, d: 0.05, c: 0.1, dMs: 60, cMs: 600 },
  { id: '7', fraud: false, d: 0.35, c: 0.7, dMs: 70, cMs: 1400 },
  { id: '8', fraud: false, d: 0.65, c: 0.9, dMs: 80, cMs: 1100 },
  { id: '9', fraud: false, d: 0.75, c: 0.3, dMs: 90, cMs: 500 },
  { id: '10', fraud: false, d: 0.2, c: 0.2, dMs: 100, cMs: 650 },
];

type Order = (typeof ORDERS)[number];

const DECISION_TOKENS = { inputTokens: 200, outputTokens: 4, totalTokens: 204 };
const CHAT_TOKENS = { inputTokens: 300, outputTokens: 30, totalTokens: 330 };
// 200 input and 4 output tokens cost $0.22 and 300 input and 30 output tokens cost $0.90.
const DECISION_PRICE = { inputPerMillionUsd: 1000, outputPerMillionUsd: 5000 };
const CHAT_PRICE = { inputPerMillionUsd: 2000, outputPerMillionUsd: 10_000 };

function decisionRow(order: Order, probability: number = order.d): EvalRow {
  return {
    id: order.id,
    record: { order_id: order.id, is_fraud: order.fraud },
    answers: { fraud: { type: 'noul', probability } },
    latencyMs: order.dMs,
    usage: DECISION_TOKENS,
  };
}

function chatRow(order: Order, probability: number = order.c): EvalRow {
  return {
    id: order.id,
    record: { order_id: order.id, is_fraud: order.fraud },
    answers: { fraud: { type: 'noul', probability } },
    latencyMs: order.cMs,
    usage: CHAT_TOKENS,
  };
}

const failedRow = (order: Order): EvalRow => ({
  id: order.id,
  record: { order_id: order.id, is_fraud: order.fraud },
  answers: null,
  error: { code: 'timeout', message: 'The request timed out.' },
  latencyMs: null,
  usage: null,
});

const decisionRun = { rows: ORDERS.map((order) => decisionRow(order)) };
const chatRun = { rows: ORDERS.map((order) => chatRow(order)) };

function analyse(bands: Bands, overrides: Partial<Parameters<typeof analyseCascade>[0]> = {}) {
  const report = analyseCascade({ task: baseTask, decisionRun, chatRun, bands, ...overrides });
  if (!report) throw new Error('The task has a binary target, so there should be a report.');
  return report;
}

describe('routing a Decision score', () => {
  const bands = { low: 0.3, high: 0.7 };

  it('decides "no" below low and "yes" from high up, and sends the rest to the chat model', () => {
    expect(routeScore(0, bands)).toBe('no');
    expect(routeScore(0.29, bands)).toBe('no');
    expect(routeScore(0.3, bands)).toBe('escalate');
    expect(routeScore(0.69, bands)).toBe('escalate');
    expect(routeScore(0.7, bands)).toBe('yes');
    expect(routeScore(1, bands)).toBe('yes');
  });

  it('never escalates when the bands are equal', () => {
    for (const score of [0, 0.49, 0.5, 0.51, 1]) {
      expect(routeScore(score, { low: 0.5, high: 0.5 })).not.toBe('escalate');
    }
    expect(routeScore(0.49, { low: 0.5, high: 0.5 })).toBe('no');
    expect(routeScore(0.5, { low: 0.5, high: 0.5 })).toBe('yes');
  });

  it('escalates every score below 1 when the bands are 0 and 1', () => {
    expect(routeScore(0, { low: 0, high: 1 })).toBe('escalate');
    expect(routeScore(0.999, { low: 0, high: 1 })).toBe('escalate');
  });

  it('counts the chat model as saying yes from 0.5', () => {
    expect(CHAT_YES_FROM).toBe(0.5);
  });
});

describe('the three arms on ten orders worked out by hand', () => {
  const report = analyse({ low: 0.3, high: 0.7 });

  it('counts the orders both runs scored and the positives among them', () => {
    expect(report.matched).toBe(10);
    expect(report.positives).toBe(5);
    expect(report.target).toEqual(target);
    expect(ignoredTotal(report.ignored)).toBe(0);
  });

  it('puts Decision alone halfway between the bands', () => {
    expect(report.decisionOnlyThreshold).toBe(0.5);
    // Flags orders 1, 2, 3, 8 and 9.
    expect(report.decision.confusion).toEqual({ tp: 3, fp: 2, fn: 2, tn: 3 });
    expect(report.decision.rates).toMatchObject({ precision: 0.6, recall: 0.6, f1: 0.6 });
    expect(report.decision.chatCalls).toBe(0);
    expect(report.decision.chatShare).toBe(0);
  });

  it('lets the chat model alone say yes from 0.5', () => {
    // Flags orders 1, 3, 4, 5, 7 and 8.
    expect(report.chat.confusion).toEqual({ tp: 4, fp: 2, fn: 1, tn: 3 });
    expect(report.chat.rates.precision).toBeCloseTo(4 / 6, 10);
    expect(report.chat.rates.recall).toBeCloseTo(0.8, 10);
    expect(report.chat.rates.f1).toBeCloseTo(8 / 11, 10);
    expect(report.chat.chatCalls).toBe(10);
    expect(report.chat.chatShare).toBe(1);
  });

  it("sends the orders from 0.3 up to 0.7 to the chat model and takes Decision's word for the rest", () => {
    // Orders 3, 4, 7 and 8 go to the chat model, which says yes to all four. Orders 1, 2 and 9 are yes and 5, 6 and 10 are no.
    expect(report.cascade.chatCalls).toBe(4);
    expect(report.cascade.chatShare).toBeCloseTo(0.4, 10);
    expect(report.cascade.confusion).toEqual({ tp: 4, fp: 3, fn: 1, tn: 2 });
    expect(report.cascade.rates.precision).toBeCloseTo(4 / 7, 10);
    expect(report.cascade.rates.recall).toBeCloseTo(0.8, 10);
    expect(report.cascade.rates.f1).toBeCloseTo(8 / 12, 10);
  });

  it('keeps every order in every arm', () => {
    for (const arm of [report.decision, report.chat, report.cascade]) {
      const { tp, fp, fn, tn } = arm.confusion;
      expect(tp + fp + fn + tn).toBe(10);
      expect(tp + fn).toBe(5);
    }
  });

  it('reads the same however the runs list their rows', () => {
    const shuffled = analyseCascade({
      task: baseTask,
      decisionRun: { rows: [...decisionRun.rows].reverse() },
      chatRun: { rows: [...chatRun.rows].sort((a, b) => (Number(a.id) % 3) - (Number(b.id) % 3)) },
      bands: { low: 0.3, high: 0.7 },
    });
    expect(shuffled?.cascade.confusion).toEqual(report.cascade.confusion);
    expect(shuffled?.decision.confusion).toEqual(report.decision.confusion);
  });
});

describe('the bounds of the bands', () => {
  it('does not escalate anything when low equals high, and then matches Decision alone', () => {
    const report = analyse({ low: 0.5, high: 0.5 });
    expect(report.cascade.chatCalls).toBe(0);
    expect(report.cascade.chatShare).toBe(0);
    expect(report.cascade.confusion).toEqual(report.decision.confusion);
    expect(report.cascade.latency).toEqual({ decisionMs: 55, chatMs: 0, sumMs: 55 });
  });

  it('sends every order to the chat model when low is 0 and high is 1, and then matches the chat model alone', () => {
    const report = analyse({ low: 0, high: 1 });
    expect(report.cascade.chatCalls).toBe(10);
    expect(report.cascade.chatShare).toBe(1);
    expect(report.cascade.confusion).toEqual(report.chat.confusion);
    expect(report.decisionOnlyThreshold).toBe(0.5);
  });

  it('reads bands given the wrong way round as the same bands', () => {
    const crossed = analyse({ low: 0.7, high: 0.3 });
    expect(crossed.bands).toEqual({ low: 0.3, high: 0.7 });
    expect(crossed.cascade.confusion).toEqual(analyse({ low: 0.3, high: 0.7 }).cascade.confusion);
  });

  it('moves one bound and pushes the other along so low never passes high', () => {
    expect(setBand({ low: 0.3, high: 0.7 }, 'low', 0.5)).toEqual({ low: 0.5, high: 0.7 });
    expect(setBand({ low: 0.3, high: 0.7 }, 'low', 0.9)).toEqual({ low: 0.9, high: 0.9 });
    expect(setBand({ low: 0.3, high: 0.7 }, 'high', 0.2)).toEqual({ low: 0.2, high: 0.2 });
    expect(setBand({ low: 0.3, high: 0.7 }, 'high', 0.8)).toEqual({ low: 0.3, high: 0.8 });
  });

  it('keeps a bound within 0 and 1 and ignores a value that is not a number', () => {
    expect(setBand({ low: 0.3, high: 0.7 }, 'high', 4)).toEqual({ low: 0.3, high: 1 });
    expect(setBand({ low: 0.3, high: 0.7 }, 'low', -2)).toEqual({ low: 0, high: 0.7 });
    const same = { low: 0.3, high: 0.7 };
    expect(setBand(same, 'low', Number.NaN)).toBe(same);
  });

  it("starts from the scenario's review and hold scores, else from 0.3 and 0.7", () => {
    expect(bandsFromScenario({ review: 0.25, hold: 0.8 })).toEqual({ low: 0.25, high: 0.8 });
    expect(bandsFromScenario({ review: 0.9, hold: 0.4 })).toEqual({ low: 0.4, high: 0.9 });
    expect(bandsFromScenario(undefined)).toEqual(DEFAULT_BANDS);
    expect(bandsFromScenario(null)).toEqual({ low: 0.3, high: 0.7 });
    expect(bandsFromScenario({ review: Number.NaN, hold: 0.8 })).toEqual(DEFAULT_BANDS);
    expect(bandsFromScenario(undefined)).not.toBe(DEFAULT_BANDS);
  });
});

describe('what each arm costs per 1,000 orders', () => {
  it('counts Decision on every order and the chat model only on the orders it answers', () => {
    const report = analyse(
      { low: 0.3, high: 0.7 },
      { decisionPrice: DECISION_PRICE, chatPrice: CHAT_PRICE },
    );
    expect(report.decision.costPerThousandUsd).toBeCloseTo(220, 8);
    expect(report.chat.costPerThousandUsd).toBeCloseTo(900, 8);
    // Ten Decision calls at $0.22 and four chat calls at $0.90, over ten orders.
    expect(report.cascade.costPerThousandUsd).toBeCloseTo(580, 8);
  });

  it('costs the cascade the full price of both when every order is escalated, and Decision alone when none is', () => {
    const everything = analyse(
      { low: 0, high: 1 },
      { decisionPrice: DECISION_PRICE, chatPrice: CHAT_PRICE },
    );
    expect(everything.cascade.costPerThousandUsd).toBeCloseTo(1120, 8);
    const nothing = analyse(
      { low: 0.5, high: 0.5 },
      { decisionPrice: DECISION_PRICE, chatPrice: CHAT_PRICE },
    );
    expect(nothing.cascade.costPerThousandUsd).toBeCloseTo(220, 8);
  });

  it('is unknown without a price, and only for the arms that need it', () => {
    const noChat = analyse({ low: 0.3, high: 0.7 }, { decisionPrice: DECISION_PRICE });
    expect(noChat.decision.costPerThousandUsd).toBeCloseTo(220, 8);
    expect(noChat.chat.costPerThousandUsd).toBeNull();
    expect(noChat.cascade.costPerThousandUsd).toBeNull();

    const noDecision = analyse({ low: 0.3, high: 0.7 }, { chatPrice: CHAT_PRICE });
    expect(noDecision.decision.costPerThousandUsd).toBeNull();
    expect(noDecision.chat.costPerThousandUsd).toBeCloseTo(900, 8);
    expect(noDecision.cascade.costPerThousandUsd).toBeNull();

    const neither = analyse({ low: 0.3, high: 0.7 }, { decisionPrice: null, chatPrice: null });
    expect(
      [neither.decision, neither.chat, neither.cascade].map((arm) => arm.costPerThousandUsd),
    ).toEqual([null, null, null]);
  });

  it('is unknown when a call has no token counts, rather than counting it as free', () => {
    const withoutUsage = {
      rows: ORDERS.map((order) => ({
        ...chatRow(order),
        usage: order.id === '3' ? null : CHAT_TOKENS,
      })),
    };
    const report = analyse(
      { low: 0.3, high: 0.7 },
      { chatRun: withoutUsage, decisionPrice: DECISION_PRICE, chatPrice: CHAT_PRICE },
    );
    expect(report.chat.costPerThousandUsd).toBeNull();
    // Order 3 is one of the escalated orders, so the cascade cannot be priced either.
    expect(report.cascade.costPerThousandUsd).toBeNull();
    expect(report.decision.costPerThousandUsd).toBeCloseTo(220, 8);
  });

  it('does not price a call it never makes', () => {
    const withoutUsage = {
      rows: ORDERS.map((order) => ({
        ...chatRow(order),
        usage: order.id === '1' ? null : CHAT_TOKENS,
      })),
    };
    const report = analyse(
      { low: 0.3, high: 0.7 },
      { chatRun: withoutUsage, decisionPrice: DECISION_PRICE, chatPrice: CHAT_PRICE },
    );
    // Order 1 is decided by Decision in the cascade, so its missing chat tokens do not matter there.
    expect(report.cascade.costPerThousandUsd).toBeCloseTo(580, 8);
    expect(report.chat.costPerThousandUsd).toBeNull();
  });
});

describe('how long each arm takes', () => {
  const report = analyse({ low: 0.3, high: 0.7 });

  it('is the Decision median alone for Decision, and the chat median alone for the chat model', () => {
    expect(report.decision.latency).toEqual({ decisionMs: 55, chatMs: null, sumMs: 55 });
    expect(report.chat.latency).toEqual({ decisionMs: null, chatMs: 850, sumMs: 850 });
  });

  it('adds the Decision median over every order to the chat median over the escalated orders only', () => {
    // The escalated orders 3, 4, 7 and 8 took 1,200, 1,000, 1,400 and 1,100 ms.
    expect(report.cascade.latency).toEqual({ decisionMs: 55, chatMs: 1150, sumMs: 1205 });
  });

  it('is unknown when a call has no time, not zero', () => {
    const untimed = { rows: ORDERS.map((order) => ({ ...decisionRow(order), latencyMs: null })) };
    const slow = analyse({ low: 0.3, high: 0.7 }, { decisionRun: untimed });
    expect(slow.decision.latency).toEqual({ decisionMs: null, chatMs: null, sumMs: null });
    expect(slow.cascade.latency).toEqual({ decisionMs: null, chatMs: 1150, sumMs: null });
    expect(slow.chat.latency.sumMs).toBe(850);
  });
});

describe('orders that cannot be compared', () => {
  const order = (id: string): Order => {
    const found = ORDERS.find((candidate) => candidate.id === id);
    if (!found) throw new Error(`No order ${id}.`);
    return found;
  };

  const decisionWithout10 = ORDERS.filter((o) => o.id !== '10').map((o) => decisionRow(o));
  const chatWithout9 = ORDERS.filter((o) => o.id !== '9').map((o) => chatRow(o));
  const flipped: Order = { id: '11', fraud: true, d: 0.5, c: 0.5, dMs: 1, cMs: 1 };

  const rows = {
    decisionRun: {
      rows: [...decisionWithout10, decisionRow(flipped)],
    },
    chatRun: {
      rows: [
        ...chatWithout9.map((row) => (row.id === '8' ? failedRow(order('8')) : row)),
        // The same order with the opposite label, as if the run came from other data.
        { ...chatRow(flipped), record: { order_id: '11', is_fraud: false } },
        // A repeat of an order already in the run. Only the first is used.
        chatRow(order('1'), 0.01),
      ],
    },
  };
  const report = analyse({ low: 0.3, high: 0.7 }, rows);

  it('says how many were left out and why', () => {
    expect(report.ignored).toEqual({
      onlyDecision: 1,
      onlyChat: 1,
      unscored: 1,
      differentLabel: 1,
      duplicate: 1,
    });
    expect(ignoredTotal(report.ignored)).toBe(4);
  });

  it('compares the orders both runs scored, using the first of a repeated order', () => {
    expect(report.matched).toBe(7);
    // Orders 1 to 7. The repeat of order 1 with a low chat score is not used.
    expect(report.positives).toBe(5);
    expect(report.chat.confusion).toEqual({ tp: 4, fp: 1, fn: 1, tn: 1 });
    expect(report.cascade.confusion).toEqual({ tp: 4, fp: 1, fn: 1, tn: 1 });
    expect(report.cascade.chatCalls).toBe(3);
  });

  it("pairs rows by id and keeps both runs' own tokens and times", () => {
    const paired = pairRuns(baseTask, target, rows.decisionRun, rows.chatRun);
    expect(paired.rows.map((row) => row.id)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(paired.rows[2]).toEqual({
      id: '3',
      positive: true,
      decisionScore: 0.6,
      chatScore: 0.9,
      decisionUsage: DECISION_TOKENS,
      chatUsage: CHAT_TOKENS,
      decisionLatencyMs: 30,
      chatLatencyMs: 1200,
    });
  });

  it('leaves out an order whose answer is missing, or that has no label', () => {
    const noLabel = {
      rows: [{ ...decisionRow(order('1')), record: { order_id: '1' } }, decisionRow(order('2'))],
    };
    const paired = pairRuns(baseTask, target, noLabel, {
      rows: [chatRow(order('1')), chatRow(order('2'))],
    });
    expect(paired.rows.map((row) => row.id)).toEqual(['2']);
    expect(paired.ignored.unscored).toBe(1);
  });

  it('has nothing to compare when no order was scored by both, and says so', () => {
    const none = analyse(
      { low: 0.3, high: 0.7 },
      {
        decisionRun: { rows: [decisionRow(order('1'))] },
        chatRun: { rows: [chatRow(order('2'))] },
      },
    );
    expect(none.matched).toBe(0);
    expect(none.ignored).toMatchObject({ onlyDecision: 1, onlyChat: 1 });
    expect([none.decision, none.chat, none.cascade].map((arm) => arm.chatShare)).toEqual([
      null,
      null,
      null,
    ]);
    expect(none.cascade.costPerThousandUsd).toBeNull();
    expect(none.cascade.latency.sumMs).toBeNull();
    expect(summarizeCascade(none)).toBe(
      'No order was scored by both runs, so there is nothing to compare yet.',
    );
  });
});

describe('the target', () => {
  it('is the first binary target of the task', () => {
    expect(cascadeTarget(baseTask)).toEqual(target);
    const second: EvalTask = {
      ...baseTask,
      questions: { ...baseTask.questions, route: { type: 'choice', criteria: { a: 'A', b: 'B' } } },
      targets: [
        { kind: 'multiclass', question: 'route', labelColumn: 'route' },
        ...baseTask.targets,
      ],
    };
    expect(cascadeTarget(second)).toEqual(target);
  });

  it('gives no report when the task has no binary target', () => {
    const multiclass: EvalTask = {
      ...baseTask,
      questions: { route: { type: 'choice', criteria: { a: 'A', b: 'B' } } },
      targets: [{ kind: 'multiclass', question: 'route', labelColumn: 'route' }],
    };
    expect(cascadeTarget(multiclass)).toBeNull();
    expect(
      analyseCascade({ task: multiclass, decisionRun, chatRun, bands: DEFAULT_BANDS }),
    ).toBeNull();
    expect(cascadeTarget({ targets: [] })).toBeNull();
  });

  it('scores a binary target on a choice question by the probability of its positive option', () => {
    const choiceTask: EvalTask = {
      ...baseTask,
      questions: {
        route: { type: 'choice', criteria: { release: 'Ship.', hold: 'Do not ship.' } },
      },
      targets: [
        {
          kind: 'binary',
          question: 'route',
          positiveOption: 'hold',
          labelColumn: 'is_fraud',
          positive: true,
        },
      ],
    };
    const pick = (id: string, label: boolean, hold: number): EvalRow => ({
      id,
      record: { order_id: id, is_fraud: label },
      answers: {
        route: {
          type: 'choice',
          choice: hold >= 0.5 ? 'hold' : 'release',
          confidence: null,
          probabilities: { release: 1 - hold, hold },
        },
      },
    });
    const report = analyseCascade({
      task: choiceTask,
      decisionRun: { rows: [pick('a', true, 0.9), pick('b', false, 0.5), pick('c', false, 0.1)] },
      chatRun: { rows: [pick('a', true, 1), pick('b', false, 0), pick('c', false, 0)] },
      bands: { low: 0.3, high: 0.7 },
    });
    expect(report?.matched).toBe(3);
    // Order b is the only one Decision is unsure about. The chat model says release, so it is not flagged.
    expect(report?.cascade.confusion).toEqual({ tp: 1, fp: 0, fn: 0, tn: 2 });
    expect(report?.cascade.chatCalls).toBe(1);
  });
});

describe('the summary', () => {
  it('says how many orders go to the chat model and what each arm flags, without ranking them', () => {
    const text = summarizeCascade(analyse({ low: 0.3, high: 0.7 }));
    expect(text).toContain(
      'The cascade sends 4 of 10 orders (40%) to the chat model and lets Decision decide the other 6.',
    );
    expect(text).toContain('It flags 4 of 5 positive orders with 3 false alarms.');
    expect(text).toContain(
      'Decision alone at 50% flags 3 of 5 positive orders with 2 false alarms.',
    );
    expect(text).toContain(
      'The chat model alone flags 4 of 5 positive orders with 2 false alarms.',
    );
    expect(text).not.toMatch(/\b(better|worse|best|winner|recommend|should)\b/i);
  });

  it('writes a count of one in the singular', () => {
    const real: Order = { id: 'p', fraud: true, d: 0.9, c: 0.9, dMs: 10, cMs: 100 };
    const alarm: Order = { id: 'n', fraud: false, d: 0.9, c: 0.9, dMs: 10, cMs: 100 };
    const text = summarizeCascade(
      analyse(
        { low: 0.3, high: 0.7 },
        {
          decisionRun: { rows: [decisionRow(real), decisionRow(alarm)] },
          chatRun: { rows: [chatRow(real), chatRow(alarm)] },
        },
      ),
    );
    expect(text).toContain('The chat model alone flags 1 of 1 positive order with 1 false alarm.');
  });

  it('gives the sentence that is read out when a threshold moves', () => {
    expect(describeEscalation(analyse({ low: 0.3, high: 0.7 }))).toBe(
      'The cascade sends 4 of 10 orders (40%) to the chat model and lets Decision decide the other 6.',
    );
    expect(describeEscalation(analyse({ low: 0, high: 1 }))).toBe(
      'The cascade sends 10 of 10 orders (100%) to the chat model and lets Decision decide the other 0.',
    );
    expect(describeEscalation(analyse({ low: 0.5, high: 0.5 }))).toBe(
      'The cascade sends 0 of 10 orders (0%) to the chat model and lets Decision decide the other 10.',
    );
  });

  it('says when no order was scored by both runs', () => {
    const none = analyse({ low: 0.3, high: 0.7 }, { decisionRun: { rows: [] } });
    expect(describeEscalation(none)).toBe(
      'No order was scored by both runs, so there is nothing to compare yet.',
    );
  });
});

describe('describing the orders that are left out', () => {
  const none: Ignored = {
    onlyDecision: 0,
    onlyChat: 0,
    unscored: 0,
    differentLabel: 0,
    duplicate: 0,
  };

  it('says nothing when every order was compared', () => {
    expect(describeIgnored(none)).toBeNull();
  });

  it('names each reason, with the right verb for one or several', () => {
    expect(describeIgnored({ ...none, unscored: 1 })).toBe(
      '1 order is left out: 1 failed, or could not be scored, in at least one of the runs.',
    );
    expect(describeIgnored({ ...none, onlyChat: 1 })).toBe(
      '1 order is left out: 1 is in only one of the runs.',
    );
    expect(describeIgnored({ ...none, differentLabel: 1 })).toBe(
      '1 order is left out: 1 has a different label in the two runs.',
    );
    expect(
      describeIgnored({
        onlyDecision: 2,
        onlyChat: 1,
        unscored: 3,
        differentLabel: 2,
        duplicate: 0,
      }),
    ).toBe(
      '8 orders are left out: 3 failed, or could not be scored, in at least one of the runs; 3 are in only one of the runs; 2 have a different label in the two runs.',
    );
  });

  it('mentions repeats of an order id, which are not left out, only after the orders that are', () => {
    expect(describeIgnored({ ...none, duplicate: 1 })).toBe(
      '1 repeat of an order id was not counted a second time.',
    );
    expect(describeIgnored({ ...none, duplicate: 2 })).toBe(
      '2 repeats of an order id were not counted a second time.',
    );
    expect(describeIgnored({ ...none, unscored: 1, duplicate: 2 })).toBe(
      '1 order is left out: 1 failed, or could not be scored, in at least one of the runs. 2 repeats of an order id were not counted a second time.',
    );
  });
});

describe('thresholds typed as percentages', () => {
  it('reads whole and one-decimal percentages, with or without a percent sign', () => {
    expect(readThreshold('30')).toEqual({ ok: true, value: 0.3 });
    expect(readThreshold('30%')).toEqual({ ok: true, value: 0.3 });
    expect(readThreshold('30 %')).toEqual({ ok: true, value: 0.3 });
    expect(readThreshold(' 12.5 ')).toEqual({ ok: true, value: 0.125 });
    expect(readThreshold('.5')).toEqual({ ok: true, value: 0.005 });
    expect(readThreshold('99.9')).toEqual({ ok: true, value: 0.999 });
    expect(readThreshold('0')).toEqual({ ok: true, value: 0 });
    expect(readThreshold('100')).toEqual({ ok: true, value: 1 });
    expect(readThreshold('100.0')).toEqual({ ok: true, value: 1 });
  });

  it('refuses what is not a percentage from 0 to 100 with at most one decimal place', () => {
    for (const text of [
      '',
      '  ',
      '.',
      '101',
      '100.1',
      '-1',
      'abc',
      '12.55',
      '1e2',
      '3 0',
      '30%%',
      '%',
    ]) {
      const reading = readThreshold(text);
      expect(reading.ok, `"${text}" should be refused`).toBe(false);
      if (!reading.ok)
        expect(reading.problem).toBe(
          'Enter a number from 0 to 100, with at most one decimal place.',
        );
    }
  });

  it('writes a probability as the text of a percentage, without rounding a midpoint away', () => {
    expect(thresholdText(0.3)).toBe('30');
    expect(thresholdText(0.7)).toBe('70');
    expect(thresholdText(0.125)).toBe('12.5');
    expect(thresholdText(0.475)).toBe('47.5');
    expect(thresholdText(0.5005)).toBe('50.05');
    expect(thresholdText(0)).toBe('0');
    expect(thresholdText(1)).toBe('100');
    expect(thresholdText(0.1 + 0.2)).toBe('30');
  });

  it('gives back the same text for what it reads', () => {
    for (const text of ['0', '12.5', '30', '99.9', '100']) {
      const reading = readThreshold(text);
      expect(reading.ok && thresholdText(reading.value)).toBe(text);
    }
  });
});
