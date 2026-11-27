import { describe, expect, it } from 'vitest';
import type { Price } from '@shared/index';
import {
  enabledStages,
  replayChain,
  setStageEnabled,
  summarizeFunnel,
  type ChainConfig,
  type ChainOutcome,
  type QueueSummary,
  type StageFunnel,
} from '../../web/src/tabs/pipeline/chain';
import {
  ORDER_TABLE_LIMIT,
  barShares,
  derivedRows,
  fraudWords,
  measuredWords,
  neededWords,
  ofText,
  orderRows,
  projectionRows,
  queueOrders,
  queueTagText,
  stageFraudText,
} from '../../web/src/tabs/pipeline/funnelView';
import { DEFAULT_PRIORITY_LEVELS, type StageKind } from '../../web/src/tabs/pipeline/presets';
import { measureSummaries, projectSummaries } from '../../web/src/tabs/pipeline/summaryProjection';
import {
  defaultChainConfig,
  failedReading,
  full,
  reading,
  replayRow,
  routeAnswer,
  tenOrders,
} from './pipeline-fixtures';

const outcomes = (chain: ChainConfig = defaultChainConfig()): ChainOutcome[] =>
  replayChain(chain, tenOrders());

const summaryOf = (
  chain: ChainConfig = defaultChainConfig(),
  rows = tenOrders(),
  price: Price | null = null,
) =>
  summarizeFunnel(replayChain(chain, rows), undefined, {
    stages: enabledStages(chain).map((stage) => stage.kind),
    price,
  });

const rowOf = (rows: ReturnType<typeof derivedRows>, id: string) => {
  const row = rows.find((candidate) => candidate.id === id);
  if (!row) throw new Error(`No row "${id}".`);
  return row;
};

describe('ofText', () => {
  it('writes a count out of a total with its share', () => {
    expect(ofText(18, 20)).toBe('18 of 20 (90%)');
    expect(ofText(1, 3)).toBe('1 of 3 (33%)');
    expect(ofText(1234, 5000)).toBe('1,234 of 5,000 (25%)');
  });

  it('does not round a small share to nothing or a large one to everything', () => {
    expect(ofText(1, 1000)).toBe('1 of 1,000 (<1%)');
    expect(ofText(999, 1000)).toBe('999 of 1,000 (>99%)');
  });

  it('leaves out the share when there is no total', () => {
    expect(ofText(0, 0)).toBe('0 of 0');
  });
});

describe('barShares', () => {
  it('gives the parts of a stage as a percentage of all the orders, leaving the rest of the bar empty', () => {
    const shares = barShares({ ordersIn: 10, settled: 3, passedOn: 6, unresolved: 1 }, 20);
    expect(shares.settled).toBeCloseTo(15, 9);
    expect(shares.passed).toBeCloseTo(30, 9);
    expect(shares.unresolved).toBeCloseTo(5, 9);
  });

  it('is empty without orders and never goes past the whole bar', () => {
    expect(barShares({ ordersIn: 0, settled: 0, passedOn: 0, unresolved: 0 }, 0)).toEqual({
      settled: 0,
      passed: 0,
      unresolved: 0,
    });
    expect(barShares({ ordersIn: 12, settled: 12, passedOn: 0, unresolved: 0 }, 10).settled).toBe(
      100,
    );
  });
});

describe('stageFraudText', () => {
  const stageOf = (kind: StageKind): StageFunnel => {
    const stage = summaryOf().stages.find((candidate) => candidate.kind === kind);
    if (!stage) throw new Error(`The funnel has no ${kind} stage.`);
    return stage;
  };

  it('counts the labelled fraud orders of a stage, with the ones that had no usable answer', () => {
    expect(stageFraudText(stageOf('route'))).toBe(
      'Labelled fraud orders: 4 in, 1 settled here, 2 passed on, 1 with no usable answer.',
    );
    expect(stageFraudText(stageOf('prioritize'))).toBe(
      'Labelled fraud orders: 2 in, 0 settled here, 2 passed on.',
    );
  });

  it('says so when no labelled fraud order reached the stage', () => {
    const none: StageFunnel = {
      kind: 'guard',
      ordersIn: 5,
      settled: 1,
      passedOn: 4,
      unresolved: 0,
      fraud: { ordersIn: 0, settled: 0, passedOn: 0, unresolved: 0 },
    };
    expect(stageFraudText(none)).toBe('No labelled fraud orders reached this stage.');
  });
});

describe('queueTagText', () => {
  it('lists the queue by priority tag, highest first, with the labelled fraud orders of each', () => {
    expect(queueTagText(summaryOf().queue)).toBe(
      'By priority tag, highest first: Urgent 1 (1 labelled fraud), High 1 (1 labelled fraud), Soon 1, Routine 1.',
    );
  });

  it('is null when no stage tagged an order', () => {
    expect(
      queueTagText(summaryOf(setStageEnabled(defaultChainConfig(), 'prioritize', false)).queue),
    ).toBeNull();
  });

  it('counts the orders that were not tagged', () => {
    const queue: QueueSummary = {
      orders: 3,
      fraud: 0,
      share: 1,
      byTag: [{ index: 1, label: 'Soon', orders: 2, fraud: 0 }],
      untagged: { orders: 1, fraud: 0 },
    };
    expect(queueTagText(queue)).toBe('By priority tag, highest first: Soon 2, not tagged 1.');
  });
});

describe('queueOrders', () => {
  it('lists only the orders of the queue, the highest priority first', () => {
    expect(queueOrders(outcomes(), 10).map((order) => order.id)).toEqual(['o5', 'o7', 'o6', 'o8']);
  });

  it('keeps the first orders when there is a limit', () => {
    expect(queueOrders(outcomes(), 2).map((order) => order.id)).toEqual(['o5', 'o7']);
    expect(queueOrders(outcomes(), 0)).toEqual([]);
    expect(queueOrders(outcomes(), -3)).toEqual([]);
  });

  it('puts orders with the same tag in order of their id, and does not reorder what it was given', () => {
    const given = ['b', 'c', 'a'].map((id) => replayRow(id, full(0.2, 1, 0.9, null)));
    const list = replayChain(defaultChainConfig(), given);
    expect(queueOrders(list, 10).map((order) => order.id)).toEqual(['a', 'b', 'c']);
    expect(list.map((order) => order.id)).toEqual(['b', 'c', 'a']);
  });
});

describe('orderRows', () => {
  const { rows, total } = orderRows(outcomes(), DEFAULT_PRIORITY_LEVELS);
  const byId = (id: string) => {
    const row = rows.find((candidate) => candidate.id === id);
    if (!row) throw new Error(`No row for ${id}.`);
    return row;
  };

  it('lists the queue first, then the settled orders, then the ones that could not be resolved', () => {
    expect(total).toBe(10);
    expect(rows.map((row) => row.id)).toEqual([
      'o5',
      'o7',
      'o6',
      'o8',
      'o1',
      'o2',
      'o3',
      'o4',
      'o10',
      'o9',
    ]);
  });

  it('gives each order its path, outcome, label and chain time', () => {
    expect(byId('o5')).toEqual({
      id: 'o5',
      path: 'Route passed on; Prioritize tagged Urgent; Guard passed on; Investigator queue (Urgent)',
      outcome: 'Investigator queue',
      label: 'Fraud',
      chainMs: 330,
    });
    expect(byId('o1')).toEqual({
      id: 'o1',
      path: 'Route settled as Released',
      outcome: 'Released',
      label: 'Not fraud',
      chainMs: 100,
    });
    expect(byId('o4')).toMatchObject({
      path: 'Route passed on; Prioritize tagged Routine; Guard settled as Released after check',
      outcome: 'Released after check',
    });
    expect(byId('o8').label).toBe('No label');
  });

  it('says that an order could not be resolved instead of giving it an outcome', () => {
    expect(byId('o9')).toEqual({
      id: 'o9',
      path: 'Route had no usable answer',
      outcome: 'Not resolved',
      label: 'Fraud',
      chainMs: null,
    });
    expect(byId('o10')).toMatchObject({
      path: 'Route passed on; Prioritize had no usable answer',
      outcome: 'Not resolved',
      chainMs: null,
    });
  });

  it('lists at most the limit of orders and still counts them all', () => {
    const many = Array.from({ length: 250 }, (_, index) =>
      replayRow(`r${String(index).padStart(3, '0')}`, { route: reading(routeAnswer(0.9)) }),
    );
    const list = replayChain(defaultChainConfig(), many);
    const capped = orderRows(list, DEFAULT_PRIORITY_LEVELS);
    expect(ORDER_TABLE_LIMIT).toBe(200);
    expect(capped.rows).toHaveLength(200);
    expect(capped.total).toBe(250);
    expect(orderRows(list, DEFAULT_PRIORITY_LEVELS, 3).rows.map((row) => row.id)).toEqual([
      'r000',
      'r001',
      'r002',
    ]);
    expect(orderRows(list, DEFAULT_PRIORITY_LEVELS, 0).rows).toEqual([]);
  });
});

describe('fraudWords', () => {
  it('names the label of an order', () => {
    expect([true, false, null].map(fraudWords)).toEqual(['Fraud', 'Not fraud', 'No label']);
  });
});

describe('derivedRows', () => {
  it('gives the numbers of the funnel in a fixed order', () => {
    expect(derivedRows(summaryOf()).map((row) => row.id)).toEqual([
      'queue',
      'caught',
      'missed',
      'calls',
      'time',
      'tokens',
      'cost',
    ]);
  });

  it('counts what reaches the queue and what is missed, each with its denominator', () => {
    const rows = derivedRows(summaryOf());
    expect(rowOf(rows, 'queue').value).toBe('4 of 8 (50%)');
    expect(rowOf(rows, 'caught')).toMatchObject({
      label: 'Labelled fraud orders that reached the queue',
      value: '2 of 3 (67%)',
    });
    expect(rowOf(rows, 'missed')).toMatchObject({
      label: 'Labelled fraud orders released before the queue',
      value: '1 of 3 (33%)',
    });
    expect(rowOf(rows, 'missed').note).toMatch(
      /^95% Wilson interval for this share: \d+% to \d+%\. A small sample gives a wide interval\.$/,
    );
  });

  it('states the calls, the time, the tokens and the cost, and says when a number is not available', () => {
    const rows = derivedRows(summaryOf());
    expect(rowOf(rows, 'calls')).toMatchObject({
      value: '18 of 24 if every stage were asked for every order',
      note: '6 calls not made.',
    });
    expect(rowOf(rows, 'time').value).toBe('mean 244 ms, median 330 ms, 95th percentile 330 ms');
    expect(rowOf(rows, 'tokens').value).toBe('3,600 input tokens, 54 output tokens');
    expect(rowOf(rows, 'cost')).toMatchObject({
      value: 'Not available',
      note: 'Needs token usage from the answers and a price.',
    });

    const priced = derivedRows(
      summaryOf(defaultChainConfig(), tenOrders(), {
        inputPerMillionUsd: 1,
        outputPerMillionUsd: 2,
      }),
    );
    expect(rowOf(priced, 'cost')).toEqual({
      id: 'cost',
      label: 'Cost at the current price',
      value: '$0.0037',
      note: null,
    });
  });

  it('says that a replayed run uses the times and tokens saved with the recording and was not charged', () => {
    const price = { inputPerMillionUsd: 1, outputPerMillionUsd: 2 };
    const live = derivedRows(summaryOf(defaultChainConfig(), tenOrders(), price));
    expect(rowOf(live, 'time').note).toMatch(/include the network round trip from this laptop\.$/);
    expect(rowOf(live, 'tokens').label).toBe('Tokens sent to Decision');

    const replayed = derivedRows(summaryOf(defaultChainConfig(), tenOrders(), price), true);
    expect(rowOf(replayed, 'time').note).toMatch(
      /measured when the answers were recorded, not on this laptop\.$/,
    );
    expect(rowOf(replayed, 'tokens')).toMatchObject({
      label: 'Tokens in the recorded answers',
      value: '3,600 input tokens, 54 output tokens',
    });
    expect(rowOf(replayed, 'cost')).toMatchObject({
      value: '$0.0037',
      note: 'Nothing was charged for this run. This is what the same calls would cost live.',
    });
    expect(rowOf(replayed, 'time').value).toBe(rowOf(live, 'time').value);
  });

  it('does not count missed fraud when the orders carry no label', () => {
    const rows = derivedRows(
      summaryOf(defaultChainConfig(), [
        replayRow('a', full(0.9, 0, 0.9, null)),
        replayRow('b', full(0.2, 1, 0.9, null)),
      ]),
    );
    expect(rows.map((row) => row.id)).toEqual([
      'queue',
      'fraud',
      'calls',
      'time',
      'tokens',
      'cost',
    ]);
    expect(rowOf(rows, 'fraud').value).toBe(
      'The orders carry no fraud label, so missed fraud cannot be counted.',
    );
  });

  it('does not report a rate when no labelled order is fraud', () => {
    const rows = derivedRows(
      summaryOf(defaultChainConfig(), [
        replayRow('a', full(0.9, 0, 0.9, false)),
        replayRow('b', full(0.2, 1, 0.9, false)),
      ]),
    );
    expect(rowOf(rows, 'fraud').value).toBe('None of the 2 labelled orders is fraud.');
    expect(rows.some((row) => row.id === 'missed')).toBe(false);
  });

  it('says what could not be measured when no order was resolved', () => {
    const rows = derivedRows(
      summaryOf(defaultChainConfig(), [replayRow('x', { route: failedReading(), fraud: true })]),
    );
    expect(rowOf(rows, 'queue').value).toBe('0 of 0');
    expect(rowOf(rows, 'calls')).toMatchObject({
      value: '0 of 0 if every stage were asked for every order',
      note: '0 calls not made.',
    });
    expect(rowOf(rows, 'time').value).toBe('Not measured');
    expect(rowOf(rows, 'tokens').value).toBe('Not reported');
  });
});

describe('the summaries that were measured', () => {
  const measure = measureSummaries([
    { inputTokens: 600, outputTokens: 200, ms: 2000 },
    { inputTokens: 680, outputTokens: 220, ms: 2600 },
  ]);

  it('reports what the summaries measured, as a mean per summary', () => {
    expect(measuredWords(measure)).toBe(
      'Measured on 2 summaries: mean 640 input and 210 output tokens, 2.30 s of model time per summary.',
    );
    expect(
      measuredWords(measureSummaries([{ inputTokens: 600, outputTokens: 200, ms: 450 }])),
    ).toBe(
      'Measured on 1 summary: mean 600 input and 200 output tokens, 450 ms of model time per summary.',
    );
  });

  it('says so when the chat model reported no tokens or time', () => {
    const nothing = measureSummaries([
      { inputTokens: null, outputTokens: null, ms: null },
      { inputTokens: null, outputTokens: null, ms: null },
    ]);
    expect(measuredWords(nothing)).toBe(
      'Measured on 2 summaries. The chat model reported no tokens or time.',
    );
    expect(
      measuredWords(measureSummaries([{ inputTokens: null, outputTokens: null, ms: 450 }])),
    ).toBe('Measured on 1 summary: mean 450 ms of model time per summary.');
  });

  it('says how many summaries the queue needs out of all the orders', () => {
    const projection = projectSummaries(measure, { needed: 46, orders: 100 }, null);
    expect(projection).not.toBeNull();
    if (!projection) return;
    expect(neededWords(projection)).toBe('Summaries needed: 46 of 100 orders (46%).');
    expect(neededWords({ ...projection, orders: 0, needed: 0, share: null })).toBe(
      'Summaries needed: 0 of 0 orders.',
    );
  });

  it('projects tokens and model time against summarising every order, and dollars only from typed prices', () => {
    const without = projectSummaries(measure, { needed: 46, orders: 100 }, null);
    if (!without) throw new Error('No projection.');
    expect(projectionRows(without)).toEqual([
      { id: 'summaries', label: 'Summaries', queueOnly: '46', everyOrder: '100', saved: '54' },
      { id: 'tokens', label: 'Tokens', queueOnly: '39,100', everyOrder: '85,000', saved: '45,900' },
      {
        id: 'time',
        label: 'Model time, one summary after another',
        queueOnly: '105.80 s',
        everyOrder: '230.00 s',
        saved: '124.20 s',
      },
    ]);

    const priced = projectSummaries(
      measure,
      { needed: 46, orders: 100 },
      { inputPerMillion: 2, outputPerMillion: 8 },
    );
    if (!priced) throw new Error('No projection.');
    expect(projectionRows(priced).find((row) => row.id === 'usd')).toEqual({
      id: 'usd',
      label: 'US dollars at the prices you entered',
      queueOnly: '$0.136',
      everyOrder: '$0.296',
      saved: '$0.16',
    });
  });

  it('leaves out the rows it could not measure', () => {
    const timeOnly = projectSummaries(
      measureSummaries([{ inputTokens: null, outputTokens: null, ms: 1000 }]),
      { needed: 2, orders: 10 },
      null,
    );
    if (!timeOnly) throw new Error('No projection.');
    expect(projectionRows(timeOnly).map((row) => row.id)).toEqual(['summaries', 'time']);
    expect(projectSummaries(measureSummaries([]), { needed: 2, orders: 10 }, null)).toBeNull();
  });
});
