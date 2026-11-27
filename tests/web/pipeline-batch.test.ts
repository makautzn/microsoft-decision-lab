import { describe, expect, it } from 'vitest';
import type { Price } from '@shared/index';
import type { RunEstimate, RunProgress } from '../../web/src/eval/runEvaluation';
import {
  EMPTY_PROGRESS,
  batchProgress,
  combineEstimates,
  describeBatchEstimate,
  pathText,
  stageStatusText,
  stepWords,
  sumProgress,
  type BatchEstimate,
} from '../../web/src/tabs/pipeline/batch';
import { replayChain, type ChainConfig } from '../../web/src/tabs/pipeline/chain';
import {
  defaultChainConfig,
  failedReading,
  full,
  replayRow,
  type RowSpec,
} from './pipeline-fixtures';

const progress = (overrides: Partial<RunProgress> = {}): RunProgress => ({
  ...EMPTY_PROGRESS,
  ...overrides,
});

const estimate = (overrides: Partial<RunEstimate> = {}): RunEstimate => ({
  rows: 100,
  requests: 100,
  estimatedInputTokens: 4000,
  estimatedUsd: null,
  budget: null,
  warnings: [],
  ...overrides,
});

describe('sumProgress and batchProgress', () => {
  it('adds the counts of the stage runs', () => {
    const total = sumProgress([
      progress({
        total: 100,
        done: 100,
        answered: 98,
        failed: 2,
        inputTokens: 4000,
        outputTokens: 30,
        spentUsd: 0.004,
      }),
      progress({
        total: 100,
        done: 40,
        answered: 40,
        recordingMisses: 3,
        notSent: 1,
        inputTokens: 1600,
        spentUsd: 0.0016,
      }),
    ]);
    expect(total).toMatchObject({
      total: 200,
      done: 140,
      answered: 138,
      failed: 2,
      recordingMisses: 3,
      notSent: 1,
      inputTokens: 5600,
      outputTokens: 30,
    });
    expect(total.spentUsd).toBeCloseTo(0.0056, 10);
  });

  it('has a spend only when one of the runs has one', () => {
    expect(sumProgress([progress(), progress()]).spentUsd).toBeNull();
    expect(sumProgress([progress(), progress({ spentUsd: 0.5 })]).spentUsd).toBe(0.5);
    expect(sumProgress([progress({ spentUsd: 0 })]).spentUsd).toBe(0);
  });

  it('starts from nothing and never changes the empty value', () => {
    expect(sumProgress([])).toEqual(EMPTY_PROGRESS);
    sumProgress([progress({ done: 5 })]);
    expect(EMPTY_PROGRESS.done).toBe(0);
  });

  it('counts the total of the whole run as every order of every stage that will be asked', () => {
    const stages = [
      { progress: progress({ total: 100, done: 100 }) },
      { progress: progress({ total: 100, done: 20 }) },
      { progress: progress() },
    ];
    expect(batchProgress(stages, 100)).toMatchObject({ total: 300, done: 120 });
    expect(batchProgress([], 100).total).toBe(0);
  });
});

describe('stageStatusText', () => {
  it('says "Waiting" for a stage that was not started', () => {
    expect(stageStatusText({ state: 'waiting', progress: progress() })).toBe('Waiting');
  });

  it('gives the counts while the stage runs and again, marked as done, when it has finished', () => {
    const counts = progress({ total: 100, done: 25, failed: 1, inputTokens: 1000 });
    expect(stageStatusText({ state: 'running', progress: counts })).toBe(
      '25 of 100 rows, 1 failed, 1,000 input tokens',
    );
    expect(
      stageStatusText({ state: 'done', progress: { ...counts, done: 100, spentUsd: 0.004 } }),
    ).toBe('Done, 100 of 100 rows, 1 failed, 1,000 input tokens, $0.004');
  });
});

describe('combineEstimates', () => {
  it('adds the requests and tokens of the stages and covers as many orders as the largest stage', () => {
    const combined = combineEstimates([
      estimate(),
      estimate({ requests: 98, estimatedInputTokens: 3900 }),
      estimate({ rows: 90, requests: 90, estimatedInputTokens: 3500 }),
    ]);
    expect(combined).toEqual({
      stages: 3,
      orders: 100,
      requests: 288,
      estimatedInputTokens: 11400,
      estimatedUsd: null,
      warnings: [],
    });
  });

  it('is empty without estimates', () => {
    expect(combineEstimates([])).toEqual({
      stages: 0,
      orders: 0,
      requests: 0,
      estimatedInputTokens: 0,
      estimatedUsd: null,
      warnings: [],
    });
  });

  it('prices the run from the stages that have a price', () => {
    expect(
      combineEstimates([estimate({ estimatedUsd: 0.002 }), estimate({ estimatedUsd: 0.003 })])
        .estimatedUsd,
    ).toBeCloseTo(0.005, 10);
    expect(combineEstimates([estimate({ estimatedUsd: 0.002 }), estimate()]).estimatedUsd).toBe(
      0.002,
    );
  });

  it('lists a warning that several stages share once', () => {
    const shared = 'Some orders lack a field the booking text needs.';
    const combined = combineEstimates([
      estimate({ warnings: [shared] }),
      estimate({ warnings: [shared, 'Another warning.'] }),
    ]);
    expect(combined.warnings).toEqual([shared, 'Another warning.']);
  });

  it('checks the budget against the total of the stages, and only when the total is above it', () => {
    const stages = [estimate({ estimatedUsd: 0.4 }), estimate({ estimatedUsd: 0.4 })];
    expect(combineEstimates(stages, 0.5).warnings).toEqual([
      expect.stringContaining('The estimate of $0.80 is above your budget of $0.50.'),
    ]);
    expect(combineEstimates(stages, 0.8).warnings).toEqual([]);
    expect(combineEstimates(stages, 1).warnings).toEqual([]);
    expect(combineEstimates(stages, null).warnings).toEqual([]);
  });

  it('has nothing to check a budget against without a price', () => {
    expect(combineEstimates([estimate(), estimate()], 0.01).warnings).toEqual([]);
  });
});

describe('describeBatchEstimate', () => {
  const price: Price = { inputPerMillionUsd: 1, outputPerMillionUsd: 2 };
  const batch = (overrides: Partial<BatchEstimate> = {}): BatchEstimate => ({
    stages: 3,
    orders: 100,
    requests: 300,
    estimatedInputTokens: 12000,
    estimatedUsd: null,
    warnings: [],
    ...overrides,
  });

  it('says what a live run asks and sends', () => {
    expect(describeBatchEstimate(batch(), 100, null)).toBe(
      'This run covers 100 orders and asks 3 stages about each: 300 requests, about 12,000 input tokens.',
    );
  });

  it('names the sample when it is smaller than the dataset', () => {
    expect(describeBatchEstimate(batch(), 240, null)).toContain(
      'This run covers 100 of 240 orders and asks',
    );
  });

  it('adds the cost when it can be worked out', () => {
    expect(describeBatchEstimate(batch({ estimatedUsd: 0.012 }), 100, price)).toBe(
      'This run covers 100 orders and asks 3 stages about each: 300 requests, about 12,000 input tokens, which costs about $0.012 at $1.00 per million input tokens.',
    );
    expect(describeBatchEstimate(batch({ estimatedUsd: 0.012 }), 100, null)).not.toContain('costs');
    expect(describeBatchEstimate(batch(), 100, price)).not.toContain('costs');
  });

  it('says nothing is sent or charged when the answers come from a recording', () => {
    expect(describeBatchEstimate(batch({ estimatedUsd: 0.012 }), 240, price, true)).toBe(
      'This run covers 100 of 240 orders and replays 3 stages for each. Recorded mode uses saved answers, so nothing is sent or charged.',
    );
  });

  it('uses the singular for one stage, one order and one request', () => {
    const one = batch({ stages: 1, orders: 1, requests: 1, estimatedInputTokens: 1 });
    expect(describeBatchEstimate(one, 1, null)).toBe(
      'This run covers 1 order and asks 1 stage about each: 1 request, about 1 input token.',
    );
  });
});

describe('stepWords', () => {
  it('says what a stage did to the order', () => {
    expect(stepWords({ kind: 'route', verdict: 'settled', signal: 0.9, outcome: 'Released' })).toBe(
      'Route settled as Released',
    );
    expect(
      stepWords({
        kind: 'guard',
        verdict: 'settled',
        signal: 0.1,
        outcome: 'Released after check',
      }),
    ).toBe('Guard settled as Released after check');
    expect(stepWords({ kind: 'route', verdict: 'passed', signal: 0.2, outcome: null })).toBe(
      'Route passed on',
    );
    expect(stepWords({ kind: 'guard', verdict: 'unresolved', signal: null, outcome: null })).toBe(
      'Guard had no usable answer',
    );
  });

  it('names the priority tag of the Prioritize stage from its expected level', () => {
    expect(stepWords({ kind: 'prioritize', verdict: 'passed', signal: 2.1, outcome: null })).toBe(
      'Prioritize tagged High',
    );
    expect(stepWords({ kind: 'prioritize', verdict: 'passed', signal: 9, outcome: null })).toBe(
      'Prioritize tagged Urgent',
    );
    expect(
      stepWords({ kind: 'prioritize', verdict: 'passed', signal: 2.1, outcome: null }, [
        'A',
        'B',
        'C',
      ]),
    ).toBe('Prioritize tagged C');
    expect(stepWords({ kind: 'prioritize', verdict: 'passed', signal: null, outcome: null })).toBe(
      'Prioritize passed on',
    );
  });
});

describe('pathText', () => {
  const pathOf = (spec: RowSpec, chain: ChainConfig = defaultChainConfig()): string => {
    const outcome = replayChain(chain, [replayRow('x', spec)])[0];
    if (!outcome) throw new Error('The replay gave no outcome.');
    return pathText(outcome);
  };

  it('lists each stage asked and ends with the investigator queue and its tag for an order nobody settled', () => {
    expect(pathOf(full(0.2, 2.1, 0.9, null))).toBe(
      'Route passed on; Prioritize tagged High; Guard passed on; Investigator queue (High)',
    );
  });

  it('ends at the stage that settled the order, without the stages after it', () => {
    expect(pathOf(full(0.9, 0, 0.9, null))).toBe('Route settled as Released');
    expect(pathOf(full(0.2, 0.4, 0.1, null))).toBe(
      'Route passed on; Prioritize tagged Routine; Guard settled as Released after check',
    );
  });

  it('says where an order stopped without a usable answer', () => {
    expect(pathOf({ route: failedReading() })).toBe('Route had no usable answer');
  });

  it('names the queue alone when no stage is switched on', () => {
    const none: ChainConfig = {
      ...defaultChainConfig(),
      stages: defaultChainConfig().stages.map((stage) => ({ ...stage, enabled: false })),
    };
    expect(pathOf(full(0.2, 2.1, 0.9, null), none)).toBe('Investigator queue');
    expect(pathText({ steps: [], status: 'unresolved', tag: null })).toBe('No stage was asked');
  });
});
