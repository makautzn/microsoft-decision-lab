import { describe, expect, it } from 'vitest';
import type { Price } from '../../shared/index';
import type { RunEstimate, RunProgress } from '../../web/src/eval/runEvaluation';
import {
  announceProgress,
  connectionReason,
  describeEstimate,
  describeFinish,
  finishIntent,
  progressQuarter,
  type FinishedRun,
} from '../../web/src/eval/runStatus';

const counts = (overrides: Partial<RunProgress> = {}): RunProgress => ({
  total: 100,
  done: 0,
  answered: 0,
  failed: 0,
  recordingMisses: 0,
  notSent: 0,
  inputTokens: 0,
  outputTokens: 0,
  spentUsd: null,
  ...overrides,
});

describe('describeEstimate', () => {
  const estimate = (overrides: Partial<RunEstimate> = {}): RunEstimate => ({
    rows: 100,
    requests: 100,
    estimatedInputTokens: 12_300,
    estimatedUsd: 0.0369,
    budget: null,
    warnings: [],
    ...overrides,
  });
  const price: Price = { inputPerMillionUsd: 3, outputPerMillionUsd: 15 };

  it('says how many of the records run, the tokens and the cost at the price', () => {
    expect(describeEstimate(estimate(), 240, price)).toBe(
      'This run covers 100 of 240 records and sends about 12,300 input tokens, which costs about $0.037 at $3.00 per million input tokens.',
    );
  });

  it('does not say "of" when every record runs', () => {
    expect(describeEstimate(estimate({ rows: 12 }), 12, price)).toMatch(
      /^This run covers 12 records and sends/,
    );
    expect(describeEstimate(estimate({ rows: 1, estimatedInputTokens: 1 }), 1, null)).toBe(
      'This run covers 1 record and sends about 1 input token.',
    );
  });

  it('leaves out the cost when there is no price', () => {
    expect(describeEstimate(estimate({ estimatedUsd: null }), 240, null)).toBe(
      'This run covers 100 of 240 records and sends about 12,300 input tokens.',
    );
  });
});

describe('connectionReason', () => {
  it('blocks a live run that has no connection, and nothing else', () => {
    expect(connectionReason('live', false)).toMatch(/^Live mode needs a connection\./);
    expect(connectionReason('live', true)).toBeNull();
    expect(connectionReason('recorded', false)).toBeNull();
    expect(connectionReason('recorded', true)).toBeNull();
  });
});

describe('progressQuarter', () => {
  it('counts whole quarters and never reaches the last one before the end', () => {
    expect(progressQuarter({ done: 0, total: 100 })).toBe(0);
    expect(progressQuarter({ done: 24, total: 100 })).toBe(0);
    expect(progressQuarter({ done: 25, total: 100 })).toBe(1);
    expect(progressQuarter({ done: 74, total: 100 })).toBe(2);
    expect(progressQuarter({ done: 75, total: 100 })).toBe(3);
    expect(progressQuarter({ done: 100, total: 100 })).toBe(3);
  });

  it('has no quarter for an empty plan', () => {
    expect(progressQuarter({ done: 0, total: 0 })).toBe(0);
  });
});

describe('announceProgress', () => {
  it('says when the run started, then speaks at 25, 50 and 75 percent only', () => {
    const start = announceProgress(null, counts({ total: 8 }));
    expect(start).toEqual({ quarter: 0, text: 'Run started on 8 rows.' });

    expect(
      announceProgress(start.quarter, counts({ total: 8, done: 1, inputTokens: 40 })).text,
    ).toBeNull();

    const quarter = announceProgress(
      start.quarter,
      counts({ total: 8, done: 2, failed: 1, inputTokens: 90 }),
    );
    expect(quarter).toEqual({
      quarter: 1,
      text: '25% done. 2 of 8 rows, 1 failed, 90 input tokens.',
    });

    expect(announceProgress(quarter.quarter, counts({ total: 8, done: 3 })).text).toBeNull();
    expect(announceProgress(quarter.quarter, counts({ total: 8, done: 4 })).text).toMatch(
      /^50% done\./,
    );
    expect(announceProgress(2, counts({ total: 8, done: 6 })).text).toMatch(/^75% done\./);
    expect(announceProgress(3, counts({ total: 8, done: 8 })).text).toBeNull();
  });

  it('does not repeat itself for the same quarter, and keeps the quarter it had', () => {
    expect(announceProgress(2, counts({ done: 51 }))).toEqual({ quarter: 2, text: null });
  });

  it('jumps to the quarter reached when several rows finish at once', () => {
    expect(announceProgress(0, counts({ done: 80 })).text).toMatch(/^75% done\./);
  });

  it('says where a run stands for someone who comes back to the page part-way', () => {
    const step = announceProgress(
      null,
      counts({ done: 42, failed: 3, inputTokens: 1234, spentUsd: 0.0001 }),
    );
    expect(step.quarter).toBe(1);
    expect(step.text).toBe(
      'Run in progress. 42 of 100 rows, 3 failed, 1,234 input tokens, $0.0001.',
    );
  });

  it('counts one row without a plural', () => {
    expect(announceProgress(null, counts({ total: 1 })).text).toBe('Run started on 1 row.');
  });
});

describe('describeFinish', () => {
  const ended = (overrides: Partial<FinishedRun> = {}): FinishedRun => ({
    runId: 'run-20260115-091500-ab12',
    stopReason: null,
    stopCode: null,
    counts: counts({ done: 100, answered: 97, failed: 3, inputTokens: 1234 }),
    budgetUsd: null,
    ...overrides,
  });

  it('says a complete run was kept, with its counts', () => {
    expect(describeFinish(ended())).toBe(
      'Run finished. 100 of 100 rows, 3 failed, 1,234 input tokens. Saved in the results below.',
    );
  });

  it('gives the reason a run stopped early, and that what ran was kept', () => {
    const text = describeFinish(
      ended({
        stopReason: 'budget',
        budgetUsd: 2,
        counts: counts({ done: 40, answered: 40, spentUsd: 2.01 }),
      }),
    );
    expect(text).toContain('40 of 100 rows');
    expect(text).toContain('The run reached your budget of $2.00.');
    expect(text.endsWith('Saved in the results below.')).toBe(true);
    expect(text).not.toContain('Run finished.');
  });

  it('names the failures that stopped a run no row of which was answered', () => {
    const text = describeFinish(
      ended({
        runId: null,
        stopReason: 'fatal_errors',
        stopCode: 'unauthorized',
        counts: counts({ done: 5, failed: 5 }),
      }),
    );
    expect(text).toContain('failed with "unauthorized"');
    expect(text.endsWith('No row was answered, so nothing was saved.')).toBe(true);
  });

  it('says so when a cancelled run had answered nothing', () => {
    expect(describeFinish(ended({ runId: null, stopReason: 'cancelled', counts: counts() }))).toBe(
      'You cancelled the run before any row was answered, so nothing was saved.',
    );
  });

  it('says so when a run that went to the end answered nothing', () => {
    expect(describeFinish(ended({ runId: null, counts: counts({ done: 100, failed: 100 }) }))).toBe(
      'No row was answered, so nothing was saved.',
    );
  });
});

describe('finishIntent', () => {
  const ended = (overrides: Partial<FinishedRun> = {}): FinishedRun => ({
    runId: 'run-20260115-091500-ab12',
    stopReason: null,
    stopCode: null,
    counts: counts({ done: 100, answered: 100 }),
    budgetUsd: null,
    ...overrides,
  });

  it('calls a clean run a success', () => {
    expect(finishIntent(ended())).toBe('success');
  });

  it('treats a cancel as neutral, even when it kept rows', () => {
    expect(
      finishIntent(ended({ stopReason: 'cancelled', counts: counts({ done: 10, answered: 10 }) })),
    ).toBe('info');
    expect(finishIntent(ended({ runId: null, stopReason: 'cancelled', counts: counts() }))).toBe(
      'info',
    );
  });

  it('flags a run that stopped early, failed rows or saved nothing', () => {
    expect(finishIntent(ended({ stopReason: 'budget' }))).toBe('warning');
    expect(finishIntent(ended({ stopReason: 'fatal_errors', stopCode: 'forbidden' }))).toBe(
      'warning',
    );
    expect(finishIntent(ended({ counts: counts({ done: 100, answered: 99, failed: 1 }) }))).toBe(
      'warning',
    );
    expect(finishIntent(ended({ runId: null, counts: counts({ done: 100, failed: 100 }) }))).toBe(
      'warning',
    );
  });
});
