import { describe, expect, it } from 'vitest';
import type { EvalTask, SavedRun, SavedRunRow, TokenPrices } from '@shared/index';
import {
  compareRuns,
  comparisonAnnouncement,
  describeComparison,
  MIN_OVERLAP,
  prepareComparison,
  runNames,
} from '../../web/src/eval/results/comparison';
import {
  buildComparisonOperations,
  type ComparisonPrices,
} from '../../web/src/eval/results/comparisonOperations';
import type {
  ComparisonOperationsView,
  ComparisonTargetView,
  ComparisonView,
} from '../../web/src/eval/results/comparisonTypes';
import { makeSavedRun } from '../helpers/savedRun';

const USAGE = { inputTokens: 100, outputTokens: 5, totalTokens: 105 };
const HEAVY_USAGE = { inputTokens: 200, outputTokens: 10, totalTokens: 210 };
const PRICES: TokenPrices = { inputPerMillion: 1, outputPerMillion: 2 };
const ITERATIONS = 100;

/** One order in five is positive, so 200 rows hold 40 positives and 160 negatives. */
const positiveAt = (i: number): boolean => i % 5 === 0;

/** Every positive scores 0.60 or more and every negative 0.45 or less, so a 0.5 threshold gets every row right. */
const cleanScore = (i: number, positive: boolean): number =>
  positive ? (60 + ((i * 7) % 40)) / 100 : ((i * 13) % 46) / 100;

/** Spread evenly over 0 to 0.99 whatever the label, so it ranks no better than chance. */
const noisyScore = (i: number): number => ((i * 37) % 100) / 100;

interface RowOptions {
  from?: number;
  to?: number;
  adjust?: (row: SavedRunRow, i: number) => SavedRunRow;
}

function fraudRows(
  scoreOf: (i: number, positive: boolean) => number,
  { from = 0, to = 200, adjust }: RowOptions = {},
): SavedRunRow[] {
  const rows: SavedRunRow[] = [];
  for (let i = from; i < to; i++) {
    const positive = positiveAt(i);
    const row: SavedRunRow = {
      id: `o${i}`,
      record: { is_fraud: positive },
      answers: { fraud: { type: 'noul', probability: scoreOf(i, positive) } },
      latencyMs: 100,
      usage: USAGE,
    };
    rows.push(adjust ? adjust(row, i) : row);
  }
  return rows;
}

function runOf(
  id: string,
  label: string,
  rows: SavedRunRow[],
  task: Partial<EvalTask> = {},
  overrides: Partial<SavedRun> = {},
): SavedRun {
  return makeSavedRun({ id, label, rows, task: { ...makeSavedRun().task, ...task }, ...overrides });
}

const cleanRun = (id = 'run-a', label = 'Prompt v1', options?: RowOptions): SavedRun =>
  runOf(id, label, fraudRows(cleanScore, options));

const noisyRun = (id = 'run-b', label = 'Prompt v2', options?: RowOptions): SavedRun =>
  runOf(id, label, fraudRows(noisyScore, options));

const failedFrom =
  (limit: number) =>
  (row: SavedRunRow, i: number): SavedRunRow =>
    i < limit
      ? row
      : {
          ...row,
          answers: null,
          latencyMs: null,
          usage: null,
          error: { code: 'timeout', message: 'The request timed out.' },
        };

const compare = (
  a: SavedRun,
  b: SavedRun,
  options: Parameters<typeof compareRuns>[2] = {},
): ComparisonView => compareRuns(a, b, { iterations: ITERATIONS, ...options });

function targetAt(view: ComparisonView, index = 0): ComparisonTargetView {
  const target = view.targets[index];
  if (!target) throw new Error(`Expected a comparison target at position ${index}`);
  return target;
}

const cellsOf = (target: ComparisonTargetView, key: string): readonly string[] | undefined =>
  target.table?.rows.find((row) => row.key === key)?.cells;

describe('comparing a run that separates the classes with one that does not', () => {
  const view = compare(cleanRun(), noisyRun());
  const target = targetAt(view);

  it('is ready, with both runs listed and the pairing explained', () => {
    expect(view.state).toBe('ready');
    expect(view.blocked).toBeNull();
    expect(view.runs.columns.map((column) => column.header)).toEqual([
      'Run',
      'Dataset',
      'Saved',
      'Answers from',
      'Rows',
      'Answered',
      'Failed',
    ]);
    expect(view.runs.rows.map((row) => row.cells[0])).toEqual(['Prompt v1', 'Prompt v2']);
    expect(view.runs.rows.map((row) => row.cells.slice(4))).toEqual([
      ['200', '200', '0'],
      ['200', '200', '0'],
    ]);
    expect(view.pairing).toEqual([
      'Both runs used the dataset "logistics-orders-at-booking". Rows are paired by row id, and 200 orders appear in both runs.',
    ]);
    expect(view.notes).toEqual([]);
  });

  it('states the sample before any statistic', () => {
    expect(target.key).toBe('target-0');
    expect(target.kind).toBe('binary');
    expect(target.heading).toBe('fraud');
    expect(target.sample).toBe(
      'Compared on 200 orders that both runs scored: 40 positive, 160 negative.',
    );
    expect(target.unavailable).toBeNull();
  });

  it('compares average precision and the rates at one shared threshold', () => {
    expect(target.table?.caption).toBe('fraud: Prompt v1 and Prompt v2 compared on 200 orders');
    expect(target.table?.columns.map((column) => column.header)).toEqual([
      'Measure',
      'Prompt v1',
      'Prompt v2',
      'Change',
    ]);
    expect(target.table?.rows.map((row) => row.key)).toEqual([
      'ap',
      'recall',
      'precision',
      'fpr',
      'flagged',
    ]);
    expect(cellsOf(target, 'ap')?.slice(0, 2)).toEqual(['Average precision', '100.0%']);
    expect(cellsOf(target, 'recall')).toEqual([
      'Recall at a 50% threshold',
      '100.0%',
      '50.0%',
      '−50 points',
    ]);
    expect(cellsOf(target, 'precision')).toEqual([
      'Precision at a 50% threshold',
      '100.0%',
      '20.0%',
      '−80 points',
    ]);
    expect(cellsOf(target, 'fpr')).toEqual([
      'False positive rate at a 50% threshold',
      '0.0%',
      '50.0%',
      '+50 points',
    ]);
    expect(cellsOf(target, 'flagged')).toEqual(['Flagged at a 50% threshold', '40', '100', '+60']);
    expect(target.tableNote).toBe(
      'Change is Prompt v2 minus Prompt v1. Rates use one flag threshold for both runs: flag when the probability is at least 50%.',
    );
    expect(view.threshold).toBe(0.5);
    expect(view.thresholdText).toBe('50%');
    expect(view.usesThreshold).toBe(true);
  });

  it('gives the interval of the gap and the McNemar split', () => {
    expect(target.tests).toHaveLength(2);
    const [gap, split] = target.tests;
    expect(gap?.term).toBe('Average precision, Prompt v2 minus Prompt v1');
    expect(gap?.value).toMatch(/^−[\d.]+ points$/);
    expect(gap?.note).toMatch(
      /^95% interval −[\d.]+ to −[\d.]+ points, from 100 resamples of 200 orders$/,
    );
    expect(split).toEqual({
      term: 'Rows only one run got right',
      value: '100 for Prompt v1, 0 for Prompt v2',
      note: 'That split is unlikely to be chance alone (McNemar exact test, p < 0.01).',
    });
    expect(target.notes).toEqual([
      'Right means flagged when the row is positive and not flagged when it is negative, at the threshold above.',
    ]);
  });

  it('reads the result in plain words and never says "significant"', () => {
    expect(target.reading).toMatch(
      /^Prompt v1 is better at putting the positives first: its average precision is [\d.]+ percentage points higher, and the 95% interval of the gap \(\+[\d.]+ to \+[\d.]+ points\) does not include zero\.$/,
    );
    expect(JSON.stringify(view)).not.toMatch(/significan/i);
  });

  it('names the better run whichever side it is on', () => {
    const swapped = targetAt(
      compare(noisyRun('run-a', 'Prompt v1'), cleanRun('run-b', 'Prompt v2')),
    );
    expect(swapped.reading).toMatch(
      /^Prompt v2 is better at putting the positives first: .* \(\+[\d.]+ to \+[\d.]+ points\) does not include zero\.$/,
    );
    expect(cellsOf(swapped, 'recall')).toEqual([
      'Recall at a 50% threshold',
      '50.0%',
      '100.0%',
      '+50 points',
    ]);
    expect(swapped.tests[0]?.value).toMatch(/^\+[\d.]+ points$/);
    expect(swapped.tests[1]?.value).toBe('0 for Prompt v1, 100 for Prompt v2');
  });
});

/** The clean run, with one positive scored below the threshold. */
const cleanRunMissingOnePositive = (): SavedRun =>
  runOf(
    'b',
    'Prompt v2',
    fraudRows(cleanScore, {
      adjust: (row, i) =>
        i === 5 ? { ...row, answers: { fraud: { type: 'noul', probability: 0.3 } } } : row,
    }),
  );

describe('comparing runs that differ little or not at all', () => {
  it('reports no clear difference between two identical runs', () => {
    const target = targetAt(compare(cleanRun('a', 'Prompt v1'), cleanRun('b', 'Prompt v2')));
    expect(target.reading).toBe(
      'No clear difference at this sample size (200 orders): average precision is the same for both runs, and the 95% interval of the gap (0 to 0 points) includes zero.',
    );
    expect(cellsOf(target, 'ap')).toEqual(['Average precision', '100.0%', '100.0%', '0 points']);
    expect(target.tests[0]?.value).toBe('0 points');
    expect(target.tests[1]).toEqual({
      term: 'Rows only one run got right',
      value: '0 for Prompt v1, 0 for Prompt v2',
      note: 'The two runs were right and wrong on exactly the same rows (McNemar exact test).',
    });
  });

  it('does not call one slip a clear difference', () => {
    const target = targetAt(compare(cleanRun('a', 'Prompt v1'), cleanRunMissingOnePositive()));
    expect(cellsOf(target, 'ap')).toEqual(['Average precision', '100.0%', '98.5%', '−1.5 points']);
    expect(target.reading).toMatch(
      /^No clear difference at this sample size \(200 orders\): average precision is 1\.5 percentage points higher for Prompt v1, and the 95% interval of the gap \(0 to \+[\d.]+ points\) includes zero\.$/,
    );
    expect(target.tests[1]).toMatchObject({
      value: '1 for Prompt v1, 0 for Prompt v2',
      note: 'That split is within what chance produces at this sample size (McNemar exact test, p = 1).',
    });
  });
});

describe('when a comparison cannot be made', () => {
  it('explains that both sides are the same saved run', () => {
    const view = compare(cleanRun('same', 'Prompt v1'), noisyRun('same', 'Prompt v2'));
    expect(view.state).toBe('blocked');
    expect(view.blocked?.code).toBe('same_run');
    expect(view.blocked?.title).toBe('These are the same run');
    expect(view.blocked?.message).toContain('Choose two different runs to compare them.');
  });

  it('explains that the datasets differ and names both', () => {
    const other = noisyRun('run-b', 'Prompt v2');
    other.task = { ...other.task, datasetId: 'support-tickets' };
    const view = compare(cleanRun(), other);
    expect(view.blocked?.code).toBe('dataset');
    expect(view.blocked?.title).toBe('These runs used different datasets');
    expect(view.blocked?.message).toContain('logistics-orders-at-booking');
    expect(view.blocked?.message).toContain('support-tickets');
  });

  it('explains how few rows are shared instead of showing statistics', () => {
    const view = compare(cleanRun(), noisyRun('run-b', 'Prompt v2', { from: 190, to: 390 }));
    expect(view.state).toBe('blocked');
    expect(view.blocked?.code).toBe('overlap');
    expect(view.blocked?.title).toBe('Too few rows in common');
    expect(view.blocked?.message).toContain('Prompt v1 and Prompt v2 share only 10 orders');
    expect(view.blocked?.message).toContain(`at least ${MIN_OVERLAP}`);
    expect(view.targets).toEqual([]);
    expect(view.operations).toBeNull();
    expect(view.pairing).toEqual([]);
    expect(view.usesThreshold).toBe(false);
  });

  it('says when no rows are shared at all', () => {
    const view = compare(cleanRun(), noisyRun('run-b', 'Prompt v2', { from: 200, to: 400 }));
    expect(view.blocked?.code).toBe('overlap');
    expect(view.blocked?.message).toContain('share no orders');
  });

  it('accepts exactly the minimum overlap and refuses one row fewer', () => {
    const start = 200 - MIN_OVERLAP;
    const atMinimum = compare(
      cleanRun(),
      noisyRun('run-b', 'Prompt v2', { from: start, to: start + 200 }),
    );
    expect(atMinimum.state).toBe('ready');
    expect(targetAt(atMinimum).sample).toBe(
      'Compared on 20 orders that both runs scored: 4 positive, 16 negative.',
    );
    expect(targetAt(atMinimum).table).not.toBeNull();

    const belowMinimum = compare(
      cleanRun(),
      noisyRun('run-b', 'Prompt v2', { from: start + 1, to: start + 201 }),
    );
    expect(belowMinimum.state).toBe('blocked');
    expect(belowMinimum.blocked?.code).toBe('overlap');
  });

  it('still lists both runs so the explanation has context', () => {
    const view = compare(cleanRun(), noisyRun('run-b', 'Prompt v2', { from: 200, to: 400 }));
    expect(view.runs.rows.map((row) => row.cells[0])).toEqual(['Prompt v1', 'Prompt v2']);
  });

  it('handles two empty runs without failing', () => {
    const view = compare(runOf('a', 'Empty A', []), runOf('b', 'Empty B', []));
    expect(view.state).toBe('blocked');
    expect(view.blocked?.code).toBe('overlap');
    expect(view.runs.rows.map((row) => row.cells.slice(4))).toEqual([
      ['0', '0', '0'],
      ['0', '0', '0'],
    ]);
  });
});

describe('a target that cannot be compared on its own', () => {
  it('shows a plain explanation when too few shared rows were scored by both runs', () => {
    const view = compare(cleanRun(), noisyRun('run-b', 'Prompt v2', { adjust: failedFrom(10) }));
    expect(view.state).toBe('ready');
    const target = targetAt(view);
    expect(target.sample).toBe(
      'Compared on 10 orders that both runs scored: 2 positive, 8 negative.',
    );
    expect(target.unavailable).toBe(
      'Only 10 orders could be compared, and at least 20 are needed before a gap between the runs says anything.',
    );
    expect(target.table).toBeNull();
    expect(target.tests).toEqual([]);
    expect(target.reading).toBeNull();
    expect(target.notes).toEqual([
      '190 orders are left out: at least one run did not answer them, or they have no usable label or score.',
    ]);
    expect(view.usesThreshold).toBe(false);
  });

  it('says so when one run answered nothing', () => {
    const target = targetAt(
      compare(cleanRun(), noisyRun('run-b', 'Prompt v2', { adjust: failedFrom(0) })),
    );
    expect(target.sample).toBe('No order was scored by both runs.');
    expect(target.unavailable).toBe(
      'At least 20 orders that both runs scored are needed before a gap between the runs says anything.',
    );
    expect(target.table).toBeNull();
  });

  it('says there is nothing to rank when every compared row is negative', () => {
    const negatives = (scoreOf: (i: number) => number): SavedRunRow[] =>
      fraudRows((i) => scoreOf(i)).map((row) => ({ ...row, record: { is_fraud: false } }));
    const view = compare(
      runOf(
        'a',
        'Prompt v1',
        negatives((i) => (i % 10) / 20),
      ),
      runOf(
        'b',
        'Prompt v2',
        negatives((i) => (i % 7) / 20),
      ),
    );
    const target = targetAt(view);
    expect(target.sample).toBe(
      'Compared on 200 orders that both runs scored: 0 positive, 200 negative.',
    );
    expect(target.unavailable).toBe(
      'Every compared order is negative, so there is no ranking to compare and no test to run.',
    );
    expect(target.table).toBeNull();
    expect(target.tests).toEqual([]);
  });

  it('leaves out rows where the two runs hold different labels, and says how many', () => {
    const flipped = noisyRun('run-b', 'Prompt v2', {
      adjust: (row, i) => (i < 30 ? { ...row, record: { is_fraud: !positiveAt(i) } } : row),
    });
    const target = targetAt(compare(cleanRun(), flipped));
    expect(target.sample).toBe(
      'Compared on 170 orders that both runs scored: 34 positive, 136 negative.',
    );
    expect(target.notes).toContain(
      '30 orders are left out because the two runs hold different labels for them.',
    );
  });
});

describe('comparing category targets', () => {
  const KINDS = ['a', 'b', 'c'] as const;
  const task: Partial<EvalTask> = {
    questions: { kind: { type: 'choice', criteria: { a: null, b: null, c: null, unsure: null } } },
    targets: [{ kind: 'multiclass', question: 'kind', labelColumn: 'actual', abstain: 'unsure' }],
  };

  function kindRows(choose: (i: number, actual: string) => string): SavedRunRow[] {
    return Array.from({ length: 60 }, (_, i): SavedRunRow => {
      const actual = KINDS[i % 3] ?? 'a';
      return {
        id: `k${i}`,
        record: { actual },
        answers: {
          kind: { type: 'choice', choice: choose(i, actual), confidence: null, probabilities: {} },
        },
        latencyMs: 100,
        usage: USAGE,
      };
    });
  }

  const abstainsEveryTenth = kindRows((i, actual) => (i % 10 === 0 ? 'unsure' : actual));
  const rightOnEvenRows = kindRows((i, actual) =>
    i % 2 === 0 ? actual : (KINDS[(i + 1) % 3] ?? 'a'),
  );
  const view = compare(
    runOf('a', 'Prompt v1', abstainsEveryTenth, task),
    runOf('b', 'Prompt v2', rightOnEvenRows, task),
  );
  const target = targetAt(view);

  it('compares accuracy and macro-F1, counting an abstention as a miss', () => {
    expect(target.kind).toBe('multiclass');
    expect(target.heading).toBe('kind');
    expect(target.sample).toBe('Compared on 60 orders that both runs scored.');
    expect(target.table?.rows.map((row) => row.key)).toEqual(['accuracy', 'macro-f1', 'undecided']);
    expect(cellsOf(target, 'accuracy')).toEqual(['Accuracy', '90.0%', '50.0%', '−40 points']);
    expect(cellsOf(target, 'macro-f1')?.slice(0, 1)).toEqual(['Macro-F1']);
    expect(cellsOf(target, 'undecided')).toEqual(['Rows left undecided', '6', '0', '−6']);
    expect(target.tableNote).toContain('A row the model left undecided counts as a miss.');
  });

  it('runs McNemar on per-row correctness and reads the gap in accuracy', () => {
    expect(target.tests[0]?.term).toBe('Accuracy, Prompt v2 minus Prompt v1');
    expect(target.tests[1]).toEqual({
      term: 'Rows only one run got right',
      value: '30 for Prompt v1, 6 for Prompt v2',
      note: 'That split is unlikely to be chance alone (McNemar exact test, p < 0.01).',
    });
    expect(target.reading).toMatch(
      /^Prompt v1 is more accurate: its accuracy is 40 percentage points higher, and the 95% interval of the gap \(\+[\d.]+ to \+[\d.]+ points\) does not include zero\.$/,
    );
  });

  it('does not use the flag threshold for a category target', () => {
    expect(view.usesThreshold).toBe(false);
  });

  it('leaves the undecided line out when neither run abstained', () => {
    const plain = compare(
      runOf(
        'a',
        'Prompt v1',
        kindRows((_, actual) => actual),
        task,
      ),
      runOf('b', 'Prompt v2', rightOnEvenRows, task),
    );
    expect(targetAt(plain).table?.rows.map((row) => row.key)).toEqual(['accuracy', 'macro-f1']);
  });
});

describe('matching targets between the two runs', () => {
  it('pairs binary targets by label column even when the questions are named differently', () => {
    const renamed = runOf(
      'run-b',
      'Prompt v2',
      fraudRows(noisyScore).map((row) => ({
        ...row,
        answers: { risk: { type: 'noul', probability: noisyScore(Number(row.id.slice(1))) } },
      })),
      {
        questions: { risk: { type: 'noul', instructions: 'How risky is this order?' } },
        targets: [{ kind: 'binary', question: 'risk', labelColumn: 'is_fraud', positive: true }],
      },
    );
    const view = compare(cleanRun(), renamed);
    expect(view.targets).toHaveLength(1);
    expect(targetAt(view).heading).toBe('fraud');
    expect(targetAt(view).table).not.toBeNull();
  });

  it('names a target that only one run scores and leaves it out', () => {
    const withLate = runOf(
      'run-a',
      'Prompt v1',
      fraudRows(cleanScore).map((row, i): SavedRunRow => ({
        ...row,
        record: { is_fraud: positiveAt(i), is_late: i % 4 === 0 },
        answers: {
          fraud: { type: 'noul', probability: cleanScore(i, positiveAt(i)) },
          late: { type: 'noul', probability: i % 4 === 0 ? 0.9 : 0.1 },
        },
      })),
      {
        questions: {
          fraud: { type: 'noul', instructions: 'Is this order fraudulent?' },
          late: { type: 'noul', instructions: 'Will this order arrive late?' },
        },
        targets: [
          { kind: 'binary', question: 'fraud', labelColumn: 'is_fraud', positive: true },
          { kind: 'binary', question: 'late', labelColumn: 'is_late', positive: true },
        ],
      },
    );
    const view = compare(withLate, noisyRun());
    expect(view.targets.map((entry) => entry.heading)).toEqual(['fraud']);
    expect(view.notes).toEqual(['"late" is scored in Prompt v1 only, so it is left out.']);
  });

  it('leaves out ordinal targets and says there is nothing to test when no other target is shared', () => {
    const levels = (label: string, id: string): SavedRun =>
      runOf(
        id,
        label,
        Array.from({ length: 30 }, (_, i): SavedRunRow => ({
          id: `s${i}`,
          record: { level: ['None', 'Low', 'Medium', 'High'][i % 4] ?? 'None' },
          answers: { severity: { type: 'score', score: i % 4, confidence: null, levels: [] } },
          latencyMs: 100,
          usage: USAGE,
        })),
        {
          questions: { severity: { type: 'score', criteria: ['None', 'Low', 'Medium', 'High'] } },
          targets: [{ kind: 'ordinal', question: 'severity', labelColumn: 'level' }],
        },
      );
    const view = compare(levels('Prompt v1', 'a'), levels('Prompt v2', 'b'));
    expect(view.state).toBe('ready');
    expect(view.targets).toEqual([]);
    expect(view.notes).toEqual([
      '"severity" is an ordinal scale, and comparisons cover yes/no and category targets only, so it is left out.',
      'These runs have no yes/no or category target in common, so there is nothing to test. The speed and cost comparison below still applies.',
    ]);
    expect(view.operations).not.toBeNull();
  });
});

describe('pairing rows by id', () => {
  it('says how many rows only one run has', () => {
    const only = (prefix: string, count: number): SavedRunRow[] =>
      fraudRows(cleanScore, { from: 0, to: count }).map((row) => ({
        ...row,
        id: `${prefix}${row.id}`,
      }));
    const a = runOf('a', 'Prompt v1', [...fraudRows(cleanScore), ...only('x', 5)]);
    const b = runOf('b', 'Prompt v2', [...fraudRows(noisyScore), ...only('y', 3)]);
    const view = compare(a, b);
    expect(view.pairing).toEqual([
      'Both runs used the dataset "logistics-orders-at-booking". Rows are paired by row id, and 200 orders appear in both runs.',
      'Left out because only one run has them: 5 orders only in Prompt v1, 3 orders only in Prompt v2.',
    ]);
    expect(targetAt(view).sample).toContain('Compared on 200 orders');
  });

  it('uses the first row for a repeated id and says so', () => {
    const repeated = runOf('a', 'Prompt v1', [
      ...fraudRows(cleanScore),
      ...fraudRows((i, positive) => 1 - cleanScore(i, positive), { from: 3, to: 4 }),
    ]);
    const view = compare(repeated, noisyRun());
    expect(view.pairing).toContain(
      'Prompt v1 has 1 row that repeats an earlier row id; only the first row for each id is used.',
    );
    expect(cellsOf(targetAt(view), 'recall')).toEqual([
      'Recall at a 50% threshold',
      '100.0%',
      '50.0%',
      '−50 points',
    ]);
  });
});

describe('naming the two runs', () => {
  const labelled = (label: string): SavedRun => makeSavedRun({ label });

  it('uses each run label, trimmed', () => {
    expect(runNames(labelled(' Prompt v1 '), labelled('Prompt v2'))).toEqual({
      a: 'Prompt v1',
      b: 'Prompt v2',
    });
  });

  it('falls back to Run A and Run B for a blank label', () => {
    expect(runNames(labelled('  '), labelled(''))).toEqual({ a: 'Run A', b: 'Run B' });
  });

  it('tells identical labels apart', () => {
    expect(runNames(labelled('Baseline'), labelled('Baseline'))).toEqual({
      a: 'Baseline (A)',
      b: 'Baseline (B)',
    });
  });
});

describe('the flag threshold and repeatability', () => {
  const a = cleanRun();
  const b = noisyRun();
  const prepared = prepareComparison(a, b, { iterations: ITERATIONS });

  it('recomputes the rates for a new threshold without moving the bootstrap interval', () => {
    const at50 = targetAt(describeComparison(prepared));
    const view90 = describeComparison(prepared, { threshold: 0.9 });
    const at90 = targetAt(view90);
    expect(view90.threshold).toBe(0.9);
    expect(view90.thresholdText).toBe('90%');
    expect(cellsOf(at90, 'recall')).toEqual([
      'Recall at a 90% threshold',
      '25.0%',
      '10.0%',
      '−15 points',
    ]);
    expect(cellsOf(at90, 'precision')).toEqual([
      'Precision at a 90% threshold',
      '100.0%',
      '20.0%',
      '−80 points',
    ]);
    expect(cellsOf(at90, 'flagged')).toEqual(['Flagged at a 90% threshold', '10', '20', '+10']);
    expect(cellsOf(at90, 'ap')).toEqual(cellsOf(at50, 'ap'));
    expect(at90.tests[0]).toEqual(at50.tests[0]);
  });

  it('keeps the threshold between 0 and 1', () => {
    expect(describeComparison(prepared, { threshold: 7 }).threshold).toBe(1);
    expect(describeComparison(prepared, { threshold: -2 }).threshold).toBe(0);
  });

  it('announces the threshold with the recall of each run, and only when a number depends on it', () => {
    expect(comparisonAnnouncement(describeComparison(prepared, { threshold: 0.9 }))).toBe(
      'Flag threshold 90%. Recall is 25.0% for Prompt v1 and 10.0% for Prompt v2.',
    );
    const blocked = compare(a, noisyRun('run-a', 'Prompt v2'));
    expect(blocked.state).toBe('blocked');
    expect(comparisonAnnouncement(blocked)).toBeNull();
  });

  it('gives the same answer every time, because the bootstrap is seeded', () => {
    expect(compare(cleanRun(), noisyRun())).toEqual(compare(cleanRun(), noisyRun()));
  });

  it('does not change the runs it is given and returns plain data', () => {
    const left = cleanRun();
    const right = noisyRun();
    const before = structuredClone([left, right]);
    const view = compare(left, right, { prices: PRICES });
    expect([left, right]).toEqual(before);
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);
  });
});

describe('comparing speed and cost', () => {
  const slower = (row: SavedRunRow): SavedRunRow => ({
    ...row,
    latencyMs: 150,
    usage: HEAVY_USAGE,
  });
  const operationsOf = (left: SavedRun, right: SavedRun, prices?: TokenPrices) =>
    buildComparisonOperations({ a: left, b: right, names: runNames(left, right), prices });
  const lineOf = (view: ReturnType<typeof operationsOf>, key: string) =>
    view.table?.rows.find((row) => row.key === key)?.cells;

  const steady = cleanRun('a', 'Prompt v1');
  const heavy = cleanRun('b', 'Prompt v2', { adjust: slower });

  it('shows latency, tokens and cost per 1,000 rows with the relative change', () => {
    const view = operationsOf(steady, heavy, PRICES);
    expect(view.table?.rows.map((row) => row.key)).toEqual([
      'p50',
      'p95',
      'input',
      'output',
      'cost',
    ]);
    expect(view.table?.columns.map((column) => column.header)).toEqual([
      'Measure',
      'Prompt v1',
      'Prompt v2',
      'Change',
    ]);
    expect(lineOf(view, 'p50')?.slice(0, 1)).toEqual(['Median latency (p50)']);
    expect(lineOf(view, 'p50')?.[3]).toBe('+50%');
    expect(lineOf(view, 'p95')?.[3]).toBe('+50%');
    expect(lineOf(view, 'input')).toEqual([
      'Input tokens per 1,000 rows',
      '100,000',
      '200,000',
      '+100%',
    ]);
    expect(lineOf(view, 'output')).toEqual([
      'Output tokens per 1,000 rows',
      '5,000',
      '10,000',
      '+100%',
    ]);
    expect(lineOf(view, 'cost')).toEqual([
      'Estimated cost per 1,000 rows',
      '$0.11',
      '$0.22',
      '+100%',
    ]);
    expect(view.tableNote).toContain('Change shows Prompt v2 relative to Prompt v1.');
    expect(view.tableNote).toContain('$1.00 in, $2.00 out, per million tokens');
    expect(view.empty).toBeNull();
  });

  it('says where the latency comes from, by mode', () => {
    expect(operationsOf(steady, heavy).basis).toBe(
      'Recorded upstream latency, replayed with each answer. It is not the speed of this replay.',
    );
    const live = (id: string, label: string) =>
      runOf(id, label, fraudRows(cleanScore), {}, { mode: 'live' });
    expect(operationsOf(live('a', 'Prompt v1'), live('b', 'Prompt v2')).basis).toBe(
      'Measured by the lab server for each call.',
    );
    expect(operationsOf(live('a', 'Prompt v1'), heavy).basis).toBe(
      'One run was live and the other replayed recordings. Live latency is measured by the lab server for each call; a replay shows the upstream latency recorded with each answer. Compare the two with care.',
    );
  });

  it('does not estimate cost without a price, and says so', () => {
    const view = operationsOf(steady, heavy);
    expect(view.table?.rows.map((row) => row.key)).toEqual(['p50', 'p95', 'input', 'output']);
    expect(view.notes).toContain('No price is set, so cost is not estimated.');
  });

  it('blanks one run when it reported no token counts or no timings', () => {
    const noTokens = cleanRun('b', 'Prompt v2', { adjust: (row) => ({ ...row, usage: null }) });
    const withoutTokens = operationsOf(steady, noTokens, PRICES);
    expect(withoutTokens.notes).toContain(
      'Prompt v2 reported no token counts, so its token and cost figures are blank.',
    );
    expect(lineOf(withoutTokens, 'input')?.slice(1, 3)).toEqual(['100,000', '–']);

    const noTimings = cleanRun('b', 'Prompt v2', {
      adjust: (row) => ({ ...row, latencyMs: null }),
    });
    const withoutTimings = operationsOf(steady, noTimings, PRICES);
    expect(withoutTimings.notes).toContain(
      'Prompt v2 recorded no call timings, so its latency figures are blank.',
    );
  });

  it('shows a plain message when neither run recorded timings or tokens', () => {
    const bare = (id: string, label: string) =>
      cleanRun(id, label, { adjust: (row) => ({ ...row, latencyMs: null, usage: null }) });
    expect(operationsOf(bare('a', 'Prompt v1'), bare('b', 'Prompt v2'), PRICES)).toEqual({
      basis: null,
      table: null,
      tableNote: null,
      notes: [],
      empty:
        'Neither run recorded call timings or token counts, so there is nothing to compare about speed or cost.',
    });
  });

  it('is part of a ready comparison and absent from a blocked one', () => {
    expect(compare(steady, heavy, { prices: PRICES }).operations?.table).not.toBeNull();
    expect(compare(cleanRun('same'), cleanRun('same')).operations).toBeNull();
  });

  it('takes latency from answered rows only', () => {
    const mixed = cleanRun('b', 'Prompt v2', {
      adjust: (row, i) => (i < 100 ? row : { ...failedFrom(0)(row, i), latencyMs: 9_000 }),
    });
    const view = operationsOf(steady, mixed, PRICES);
    expect(lineOf(view, 'p50')?.[3]).toBe('No change');
  });
});

describe('comparing cost when each run has its own price', () => {
  const CHAT_PRICES: TokenPrices = { inputPerMillion: 3, outputPerMillion: 15 };
  const left = cleanRun('a', 'Prompt v1');
  const right = cleanRun('b', 'Prompt v2');
  const operationsAt = (prices: ComparisonPrices, runs: [SavedRun, SavedRun] = [left, right]) =>
    buildComparisonOperations({
      a: runs[0],
      b: runs[1],
      names: runNames(runs[0], runs[1]),
      ...prices,
    });
  const costOf = (view: ComparisonOperationsView | null) =>
    view?.table?.rows.find((row) => row.key === 'cost')?.cells;

  it('works out each run at its own price, from the same token counts', () => {
    const view = operationsAt({ pricesA: PRICES, pricesB: CHAT_PRICES });
    expect(costOf(view)).toEqual(['Estimated cost per 1,000 rows', '$0.11', '$0.375', '+241%']);
    expect(view.table?.rows.find((row) => row.key === 'input')?.cells.slice(1, 3)).toEqual([
      '100,000',
      '100,000',
    ]);
    expect(view.notes).toEqual([]);
  });

  it('names the price of each run when the two differ', () => {
    const { tableNote } = operationsAt({ pricesA: PRICES, pricesB: CHAT_PRICES });
    expect(tableNote).toBe(
      'Change shows Prompt v2 relative to Prompt v1. Cost is an estimate: the recorded token counts multiplied by the price set for each run (Prompt v1 at $1.00 in, $2.00 out; Prompt v2 at $3.00 in, $15.00 out; per million tokens).',
    );
  });

  it('keeps the wording of one shared price when both runs are priced alike', () => {
    const shared = operationsAt({ prices: PRICES });
    expect(operationsAt({ pricesA: PRICES, pricesB: { ...PRICES } })).toEqual(shared);
    expect(shared.tableNote).toBe(
      'Change shows Prompt v2 relative to Prompt v1. Cost is an estimate: the recorded token counts multiplied by the price you set ($1.00 in, $2.00 out, per million tokens).',
    );
  });

  it('lets the price of one run replace the shared price for that run alone', () => {
    expect(costOf(operationsAt({ prices: PRICES, pricesB: CHAT_PRICES }))?.slice(1, 3)).toEqual([
      '$0.11',
      '$0.375',
    ]);
    expect(costOf(operationsAt({ prices: PRICES, pricesA: CHAT_PRICES }))?.slice(1, 3)).toEqual([
      '$0.375',
      '$0.11',
    ]);
  });

  it('gives a run without a price no cost, says which run, and prices the other', () => {
    const onlyFirst = operationsAt({ pricesA: PRICES });
    expect(costOf(onlyFirst)).toEqual(['Estimated cost per 1,000 rows', '$0.11', '–', '–']);
    expect(onlyFirst.notes).toEqual([
      'No price is set for Prompt v2, so its cost is not estimated.',
    ]);
    expect(onlyFirst.tableNote).toBe(
      'Change shows Prompt v2 relative to Prompt v1. Cost is an estimate: the recorded token counts multiplied by the price set for Prompt v1 ($1.00 in, $2.00 out, per million tokens).',
    );

    const onlySecond = operationsAt({ pricesB: CHAT_PRICES });
    expect(costOf(onlySecond)?.slice(1, 3)).toEqual(['–', '$0.375']);
    expect(onlySecond.notes).toEqual([
      'No price is set for Prompt v1, so its cost is not estimated.',
    ]);
    expect(onlySecond.tableNote).toContain(
      'multiplied by the price set for Prompt v2 ($3.00 in, $15.00 out',
    );
  });

  it('keeps the shared wording when neither run has a price', () => {
    const view = operationsAt({});
    expect(costOf(view)).toBeUndefined();
    expect(view.notes).toEqual(['No price is set, so cost is not estimated.']);
    expect(view.tableNote).toBe('Change shows Prompt v2 relative to Prompt v1.');
  });

  it('says when the price of one run cannot be applied, and still costs the other', () => {
    const view = operationsAt({
      pricesA: PRICES,
      pricesB: { inputPerMillion: -1, outputPerMillion: 2 },
    });
    expect(costOf(view)?.slice(1, 3)).toEqual(['$0.11', '–']);
    expect(view.notes).toEqual([
      'The price that is set for Prompt v2 could not be applied to its recorded token counts, so its cost is not estimated.',
    ]);
  });

  it('does not blame the price for a run that reported no token counts', () => {
    const silent = cleanRun('b', 'Prompt v2', { adjust: (row) => ({ ...row, usage: null }) });
    const view = operationsAt({ pricesA: PRICES, pricesB: CHAT_PRICES }, [left, silent]);
    expect(costOf(view)?.slice(1, 3)).toEqual(['$0.11', '–']);
    expect(view.notes).toEqual([
      'Prompt v2 reported no token counts, so its token and cost figures are blank.',
    ]);
    expect(view.tableNote).toContain(
      'multiplied by the price set for Prompt v1 ($1.00 in, $2.00 out',
    );
  });

  it('reaches the comparison as the price of each run', () => {
    const view = compare(left, right, { pricesA: PRICES, pricesB: CHAT_PRICES });
    expect(costOf(view.operations)).toEqual([
      'Estimated cost per 1,000 rows',
      '$0.11',
      '$0.375',
      '+241%',
    ]);
    expect(compare(left, right, { prices: PRICES })).toEqual(
      compare(left, right, { pricesA: PRICES, pricesB: PRICES }),
    );
  });
});
