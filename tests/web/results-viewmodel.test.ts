import { describe, expect, it } from 'vitest';
import {
  summarizeRun,
  type EvalTask,
  type SavedRun,
  type SavedRunRow,
  type TokenPrices,
} from '@shared/index';
import { resolveRunPrices, toTokenPrices } from '../../web/src/eval/results/prices';
import type { Fact, TargetView } from '../../web/src/eval/results/types';
import {
  buildResultsView,
  clampThreshold,
  DEFAULT_THRESHOLD,
  snapThreshold,
  type ResultsView,
} from '../../web/src/eval/results/viewModel';
import { makeSavedRun } from '../helpers/savedRun';

type Cells = SavedRunRow['record'];
type Answers = NonNullable<SavedRunRow['answers']>;
type ErrorCode = NonNullable<SavedRunRow['error']>['code'];

const USAGE = { inputTokens: 100, outputTokens: 5, totalTokens: 105 };

function answeredRow(
  id: string,
  record: Cells,
  answers: Answers,
  extra: Partial<SavedRunRow> = {},
): SavedRunRow {
  return { id, record, answers, latencyMs: 100, usage: USAGE, ...extra };
}

const noulRow = (
  id: string,
  record: Cells,
  probability: number,
  extra: Partial<SavedRunRow> = {},
) => answeredRow(id, record, { fraud: { type: 'noul', probability } }, extra);

function failedRow(id: string, code?: ErrorCode, record: Cells = { is_fraud: false }): SavedRunRow {
  return code === undefined
    ? { id, record, answers: null, latencyMs: null, usage: null }
    : {
        id,
        record,
        answers: null,
        error: { code, message: 'Failed.' },
        latencyMs: null,
        usage: null,
      };
}

function runOf(
  rows: SavedRunRow[],
  task: Partial<EvalTask> = {},
  overrides: Partial<SavedRun> = {},
): SavedRun {
  return makeSavedRun({ rows, task: { ...makeSavedRun().task, ...task }, ...overrides });
}

function targetOf<K extends TargetView['kind']>(
  view: ResultsView,
  kind: K,
  index = 0,
): Extract<TargetView, { kind: K }> {
  const target = view.targets[index];
  if (target?.kind !== kind) throw new Error(`Expected a ${kind} target at position ${index}`);
  return target as Extract<TargetView, { kind: K }>;
}

const factOf = (facts: readonly Fact[] | null | undefined, term: string): Fact | undefined =>
  facts?.find((entry) => entry.term === term);

function binarySummary(run: SavedRun, options: Parameters<typeof summarizeRun>[2] = {}) {
  const entry = summarizeRun(run.task, run.rows, options).targets[0];
  if (entry?.kind !== 'binary') throw new Error('Expected a binary target summary');
  return entry;
}

const POSITIVE_SCORES = [0.97, 0.9, 0.62, 0.35, 0.1];
const HARD_NEGATIVE_SCORES = [0.8, 0.7, 0.55];

/** Five positives in 100 orders, the shape of a fraud problem. At 0.5 it flags six orders and three are right. */
function rareEventRows(
  extra: (positive: boolean, index: number) => Cells = () => ({}),
): SavedRunRow[] {
  const rows: SavedRunRow[] = [];
  POSITIVE_SCORES.forEach((score, i) =>
    rows.push(noulRow(`p${i}`, { is_fraud: true, ...extra(true, i) }, score)),
  );
  HARD_NEGATIVE_SCORES.forEach((score, i) =>
    rows.push(noulRow(`h${i}`, { is_fraud: false, ...extra(false, i) }, score)),
  );
  for (let i = 0; i < 92; i++) {
    rows.push(
      noulRow(`n${i}`, { is_fraud: false, ...extra(false, i + 3) }, 0.01 + (i % 40) * 0.01),
    );
  }
  return rows;
}

const rareRun = (): SavedRun => runOf(rareEventRows());

describe('buildResultsView on a rare-event binary run', () => {
  const run = rareRun();
  const view = buildResultsView(run);
  const target = targetOf(view, 'binary');

  it('names the target and says how many rows were scored', () => {
    expect(view.summary.state).toBe('ready');
    expect(target.key).toBe('target-0');
    expect(target.heading).toBe('fraud');
    expect(target.unavailable).toBeNull();
    expect(target.intro).toBe(
      '100 orders scored. Positive means is_fraud is true: 5 orders are positive, 5.0% of the total.',
    );
  });

  it('lays the confusion counts out as actual by flagged at the default threshold', () => {
    expect(view.threshold).toBe(0.5);
    expect(target.matrix).toEqual({
      title: 'Orders at a 50% threshold',
      labels: ['Negative', 'Positive'],
      counts: [
        [92, 3],
        [2, 3],
      ],
      positiveIndex: 1,
    });
  });

  it('works out the rates at the threshold and puts accuracy last', () => {
    expect(target.atThreshold.map((entry) => [entry.term, entry.value])).toEqual([
      ['Recall', '60.0%'],
      ['Precision', '50.0%'],
      ['F1', '54.5%'],
      ['False positive rate', '3.2%'],
      ['Accuracy', '95.0%'],
    ]);
    expect(factOf(target.atThreshold, 'Recall')?.note).toBe('3 of 5 positives flagged');
    expect(factOf(target.atThreshold, 'Precision')?.note).toBe('3 of 6 flagged are positive');
    expect(factOf(target.atThreshold, 'False positive rate')?.note).toBe(
      '3 of 95 negatives flagged',
    );
  });

  it('marks only accuracy as a number to draw quietly', () => {
    expect(
      target.atThreshold.filter((entry) => entry.quiet === true).map((entry) => entry.term),
    ).toEqual(['Accuracy']);
  });

  it('warns that accuracy says little when positives are rare', () => {
    expect(factOf(target.atThreshold, 'Accuracy')?.note).toBe(
      'Flagging nothing would score 95.0%, so this says little here',
    );
  });

  it('does not warn about accuracy when positives are common', () => {
    const rows = [0.9, 0.8, 0.7, 0.2, 0.1, 0.3].map((score, i) =>
      noulRow(`r${i}`, { is_fraud: i < 3 }, score),
    );
    const common = targetOf(buildResultsView(runOf(rows)), 'binary');
    expect(factOf(common.atThreshold, 'Accuracy')?.note).toBeUndefined();
  });

  it('leads the ranking with average precision against the guessing level', () => {
    const summary = binarySummary(run);
    expect(target.ranking).toHaveLength(1);
    expect(target.ranking[0]?.term).toBe('Average precision');
    expect(target.ranking[0]?.value).toBe(`${((summary.averagePrecision ?? 0) * 100).toFixed(1)}%`);
    expect(target.ranking[0]?.note).toBe('A model that guessed would score about 5.0%');
  });

  it('reshapes the precision-recall curve to recall (x) against precision (y)', () => {
    const summary = binarySummary(run);
    expect(summary.pr.length).toBeGreaterThan(2);
    expect(target.pr?.title).toBe('Precision against recall for fraud');
    expect(target.pr?.series).toEqual([
      {
        id: 'model',
        label: 'Model',
        tone: 'brand',
        points: summary.pr.map((point) => ({ x: point.recall, y: point.precision })),
      },
    ]);
  });

  it('marks the operating point and the prevalence line', () => {
    expect(target.pr?.prevalence).toBeCloseTo(0.05, 12);
    expect(target.pr?.operating).toEqual({ recall: 0.6, precision: 0.5, label: '50% threshold' });
  });

  it('answers "if you can review N% of orders" from the review-rate points', () => {
    expect(target.review?.heading).toBe('Review capacity');
    expect(target.review?.table.columns.map((column) => column.header)).toEqual([
      'If you can review',
      'Positives found',
      'Precision',
      'Lift',
    ]);
    expect(target.review?.table.rows.map((row) => row.cells[0])).toEqual([
      '1% of orders',
      '2% of orders',
      '5% of orders',
      '10% of orders',
      '20% of orders',
    ]);
    // The top five scores are 0.97, 0.9, 0.8, 0.7 and 0.62: three positives, so 12 times the 5% base rate.
    expect(target.review?.table.rows.find((row) => row.key === 'rate-0.05')?.cells).toEqual([
      '5% of orders',
      '60.0%',
      '60.0%',
      '12×',
    ]);
  });

  it('shows calibration with the expected error in percentage points', () => {
    const summary = binarySummary(run);
    expect(target.calibration?.chart?.title).toBe(
      'Observed frequency against predicted probability for fraud',
    );
    expect(target.calibration?.chart?.bins).toEqual(
      summary.reliability.map((bin) => ({ predicted: bin.meanScore, count: bin.count })),
    );
    expect(target.calibration?.chart?.series[0]?.points).toEqual(
      summary.reliability.map((bin) => ({ x: bin.meanScore, y: bin.observedRate })),
    );
    expect(target.calibration?.text).toMatch(
      /^Expected calibration error is \d+(\.\d+)? percentage points?\./,
    );
  });

  it('keeps ROC for a disclosure, with a note that it can flatter a rare-event model', () => {
    const summary = binarySummary(run);
    expect(target.roc?.chart.title).toBe(
      'True positive rate against false positive rate for fraud',
    );
    expect(target.roc?.chart.series[0]?.points).toEqual(
      summary.roc.map((point) => ({ x: point.fpr, y: point.tpr })),
    );
    expect(target.roc?.chart.operating?.label).toBe('50% threshold');
    expect(target.roc?.facts[0]?.term).toBe('Area under the ROC curve');
    expect(target.roc?.note).toContain('Judge the model on the precision-recall chart');
  });

  it('writes one sentence for a screen reader', () => {
    expect(target.announcement).toBe(
      'Threshold 50%. 6 orders flagged. Recall 60.0%, precision 50.0%, false positive rate 3.2%.',
    );
    expect(view.announcement).toBe(target.announcement);
  });

  it('has no baseline when the task names no baseline column', () => {
    expect(target.baseline).toBeNull();
    expect(target.pr?.series).toHaveLength(1);
  });
});

describe('the threshold', () => {
  const run = rareRun();

  it('recomputes the counts, rates and announcement', () => {
    const strict = targetOf(buildResultsView(run, { threshold: 0.9 }), 'binary');
    expect(strict.thresholdText).toBe('90%');
    expect(strict.matrix?.title).toBe('Orders at a 90% threshold');
    expect(strict.matrix?.counts).toEqual([
      [95, 0],
      [3, 2],
    ]);
    expect(factOf(strict.atThreshold, 'Recall')?.value).toBe('40.0%');
    expect(factOf(strict.atThreshold, 'Precision')).toEqual({
      term: 'Precision',
      value: '100.0%',
      note: '2 of 2 flagged are positive',
    });
    expect(strict.pr?.operating).toEqual({ recall: 0.4, precision: 1, label: '90% threshold' });
    expect(strict.announcement).toBe(
      'Threshold 90%. 2 orders flagged. Recall 40.0%, precision 100.0%, false positive rate 0.0%.',
    );
  });

  it('moves with the threshold in the other direction too', () => {
    const loose = targetOf(buildResultsView(run, { threshold: 0.3 }), 'binary');
    const flagged = (loose.matrix?.counts[0]?.[1] ?? 0) + (loose.matrix?.counts[1]?.[1] ?? 0);
    expect(flagged).toBeGreaterThan(6);
    expect(factOf(loose.atThreshold, 'Recall')?.value).toBe('80.0%');
  });

  it('says so when nothing is flagged, and leaves the point off the chart', () => {
    const none = targetOf(buildResultsView(run, { threshold: 0.99 }), 'binary');
    expect(none.matrix?.counts).toEqual([
      [95, 0],
      [5, 0],
    ]);
    expect(factOf(none.atThreshold, 'Precision')).toEqual({
      term: 'Precision',
      value: '–',
      note: 'Nothing is flagged at this threshold',
    });
    expect(none.pr?.operating).toBeNull();
    expect(none.announcement).toBe(
      'Threshold 99%. 0 orders flagged. Recall 0.0%, precision not defined, false positive rate 0.0%.',
    );
  });

  it('does not change the curves, which do not depend on it', () => {
    const a = targetOf(buildResultsView(run, { threshold: 0.2 }), 'binary');
    const b = targetOf(buildResultsView(run, { threshold: 0.8 }), 'binary');
    expect(a.pr?.series).toEqual(b.pr?.series);
    expect(a.ranking).toEqual(b.ranking);
  });

  it('is held to 0..1, and a value that is not a number falls back to the default', () => {
    expect(clampThreshold(1.5)).toBe(1);
    expect(clampThreshold(-1)).toBe(0);
    expect(clampThreshold(0.25)).toBe(0.25);
    expect(clampThreshold(Number.NaN)).toBe(DEFAULT_THRESHOLD);
    expect(clampThreshold(Number.POSITIVE_INFINITY)).toBe(DEFAULT_THRESHOLD);
    expect(buildResultsView(run, { threshold: 7 }).threshold).toBe(1);
    expect(buildResultsView(run, { threshold: Number.NaN }).threshold).toBe(0.5);
  });

  it('is rounded to a whole percent when it comes from a slider', () => {
    expect(snapThreshold(0.1 + 0.2)).toBe(0.3);
    expect(snapThreshold(0.294)).toBe(0.29);
    expect(snapThreshold(1.2)).toBe(1);
    expect(snapThreshold(Number.NaN)).toBe(DEFAULT_THRESHOLD);
  });
});

describe('the options', () => {
  const run = rareRun();

  it('limits the curves to the points asked for', () => {
    const target = targetOf(buildResultsView(run, { curvePoints: 4 }), 'binary');
    expect(target.pr?.series[0]?.points.length).toBeLessThanOrEqual(4);
  });

  it('takes its own review capacities', () => {
    const target = targetOf(buildResultsView(run, { reviewRates: [0.5] }), 'binary');
    expect(target.review?.table.rows.map((row) => row.cells[0])).toEqual(['50% of orders']);
  });

  it('takes the number of reliability bins', () => {
    const target = targetOf(buildResultsView(run, { reliabilityBins: 4 }), 'binary');
    expect(target.calibration?.chart?.bins.length).toBeLessThanOrEqual(4);
  });

  it('does not change the run it is given', () => {
    const before = structuredClone(run);
    buildResultsView(run, { threshold: 0.3, prices: { inputPerMillion: 1, outputPerMillion: 2 } });
    expect(run).toEqual(before);
  });
});

describe('the run summary', () => {
  it('says what was run and how it went', () => {
    const view = buildResultsView(rareRun());
    expect(view.summary.facts.map((entry) => entry.term)).toEqual([
      'Run',
      'Dataset',
      'Answers from',
      'Rows planned',
      'Answered',
      'Failed',
      'Sample',
      'Wall time',
      'Pace',
    ]);
    expect(factOf(view.summary.facts, 'Run')?.value).toBe('Baseline');
    expect(factOf(view.summary.facts, 'Dataset')?.value).toBe('logistics-orders-at-booking');
    expect(factOf(view.summary.facts, 'Answers from')?.value).toBe('Recorded replay');
    expect(factOf(view.summary.facts, 'Rows planned')?.value).toBe('100');
    expect(factOf(view.summary.facts, 'Answered')?.value).toBe('100');
    expect(factOf(view.summary.facts, 'Failed')?.value).toBe('0');
    expect(factOf(view.summary.facts, 'Sample')?.value).toBe('Every row');
    expect(factOf(view.summary.facts, 'Wall time')?.value).toBe('1.50 s');
    expect(factOf(view.summary.facts, 'Pace')).toEqual({
      term: 'Pace',
      value: '4 at a time',
      note: 'No cap on requests per minute',
    });
    expect(view.summary.failures).toBeNull();
    expect(view.summary.notes).toEqual([]);
  });

  it('tells a live run from a replay', () => {
    const live = buildResultsView(runOf(rareEventRows(), {}, { mode: 'live' }));
    expect(factOf(live.summary.facts, 'Answers from')?.value).toBe('Live calls');
  });

  it('reports a sample with its seed, a cap on pace, and an unknown wall time', () => {
    const view = buildResultsView(
      runOf(
        rareEventRows(),
        {},
        {
          config: { concurrency: 8, requestsPerMinute: 60, sampleSize: 100, seed: 7, wallMs: null },
        },
      ),
    );
    expect(factOf(view.summary.facts, 'Sample')).toEqual({
      term: 'Sample',
      value: '100 rows',
      note: 'Seed 7',
    });
    expect(factOf(view.summary.facts, 'Pace')?.note).toBe('Capped at 60 requests a minute');
    expect(factOf(view.summary.facts, 'Wall time')?.value).toBe('Not recorded');

    const unseeded = buildResultsView(
      runOf(
        rareEventRows(),
        {},
        {
          config: {
            concurrency: 1,
            requestsPerMinute: null,
            sampleSize: 50,
            seed: null,
            wallMs: 1000,
          },
        },
      ),
    );
    expect(factOf(unseeded.summary.facts, 'Sample')?.note).toBe(
      'No seed was set, so a rerun may pick other rows',
    );
  });

  it('falls back to the run id when the label is blank', () => {
    const view = buildResultsView(runOf(rareEventRows(), {}, { label: '   ', id: 'run-77' }));
    expect(factOf(view.summary.facts, 'Run')?.value).toBe('run-77');
  });

  it('counts failed rows by reason, most common first, and still shows the results for the rest', () => {
    const rows = [
      ...rareEventRows(),
      failedRow('f1', 'timeout'),
      failedRow('f2', 'timeout'),
      failedRow('f3', 'rate_limited'),
    ];
    const view = buildResultsView(runOf(rows));
    expect(view.summary.state).toBe('ready');
    expect(factOf(view.summary.facts, 'Rows planned')?.value).toBe('103');
    expect(factOf(view.summary.facts, 'Answered')?.value).toBe('100');
    expect(factOf(view.summary.facts, 'Failed')?.value).toBe('3');
    expect(view.summary.failures?.columns.map((column) => column.header)).toEqual([
      'Reason',
      'Code',
      'Rows',
    ]);
    expect(view.summary.failures?.rows.map((row) => row.cells)).toEqual([
      ['The call timed out', 'timeout', '2'],
      ['Rate limit reached', 'rate_limited', '1'],
    ]);
    expect(targetOf(view, 'binary').matrix?.counts).toEqual([
      [92, 3],
      [2, 3],
    ]);
  });
});

describe('a run with no rows', () => {
  const view = buildResultsView(runOf([]));

  it('says there is nothing to show instead of drawing empty charts', () => {
    expect(view.summary.state).toBe('empty');
    expect(view.summary.message).toBe('This run has no rows, so there are no results to show.');
    expect(view.targets).toEqual([]);
    expect(view.slices).toBeNull();
    expect(view.operations).toBeNull();
    expect(view.announcement).toBeNull();
  });

  it('still says what was planned', () => {
    expect(factOf(view.summary.facts, 'Rows planned')?.value).toBe('0');
    expect(factOf(view.summary.facts, 'Dataset')?.value).toBe('logistics-orders-at-booking');
    expect(view.summary.failures).toBeNull();
  });
});

describe('a run where every row failed', () => {
  const rows = [
    failedRow('f1', 'timeout'),
    failedRow('f2', 'timeout'),
    failedRow('f3', 'timeout'),
    failedRow('f4', 'rate_limited'),
    failedRow('f5'),
  ];
  const view = buildResultsView(runOf(rows, { sliceColumns: ['region'] }));

  it('explains why there are no scores and lists the reasons', () => {
    expect(view.summary.state).toBe('unanswered');
    expect(view.summary.message).toBe(
      '5 rows were planned and none was answered, so there are no scores to show. The reasons are below.',
    );
    expect(view.summary.failures?.rows.map((row) => row.cells)).toEqual([
      ['The call timed out', 'timeout', '3'],
      ['Rate limit reached', 'rate_limited', '1'],
      ['No reason was recorded', '–', '1'],
    ]);
  });

  it('shows no targets, slices, speed or cost', () => {
    expect(view.targets).toEqual([]);
    expect(view.slices).toBeNull();
    expect(view.operations).toBeNull();
    expect(view.announcement).toBeNull();
  });

  it('agrees with a single failed row', () => {
    const one = buildResultsView(runOf([failedRow('f1', 'network')]));
    expect(one.summary.message).toBe(
      '1 row was planned and none was answered, so there are no scores to show. The reasons are below.',
    );
  });

  it('still reports the tokens the failed calls used', () => {
    const spent = failedRow('f1', 'upstream_error', { is_fraud: true });
    spent.usage = { inputTokens: 50, outputTokens: 0, totalTokens: 50 };
    const withUsage = buildResultsView(runOf([spent]));
    expect(withUsage.targets).toEqual([]);
    expect(withUsage.operations?.latency).toBeNull();
    expect(factOf(withUsage.operations?.tokens, 'Tokens in')?.value).toBe('50');
    expect(withUsage.operations?.notes).toContain('No answered call recorded its latency.');
  });
});

describe('labels that are missing or one-sided', () => {
  it('names the rows that have no label value, and leaves them out of the counts', () => {
    const rows = [
      ...rareEventRows(),
      noulRow('m1', { is_fraud: null }, 0.9),
      noulRow('m2', { order_id: 'm2' }, 0.1),
    ];
    const view = buildResultsView(runOf(rows));
    expect(view.summary.notes).toEqual([
      '2 answered rows have no value in the "is_fraud" column, so the results for "fraud" leave them out.',
    ]);
    const target = targetOf(view, 'binary');
    expect(target.intro.startsWith('100 orders scored.')).toBe(true);
    expect(target.matrix?.counts).toEqual([
      [92, 3],
      [2, 3],
    ]);
  });

  it('says there is nothing to score when no answered row has a label', () => {
    const rows = [0.2, 0.8, 0.5].map((score, i) => noulRow(`r${i}`, { is_fraud: null }, score));
    const view = buildResultsView(runOf(rows));
    const target = targetOf(view, 'binary');
    expect(view.summary.state).toBe('ready');
    expect(target.unavailable).toBe(
      'No answered row has both a value in the "is_fraud" column and a usable answer to "fraud", so there is nothing to score here.',
    );
    expect(target.pr).toBeNull();
    expect(target.roc).toBeNull();
    expect(target.review).toBeNull();
    expect(target.matrix).toBeNull();
    expect(target.calibration).toBeNull();
    expect(target.atThreshold).toEqual([]);
    expect(target.ranking).toEqual([]);
    expect(target.announcement).toBe('Threshold 50%. There are no scored orders.');
  });

  it('keeps the counts but draws no curves when every row is negative', () => {
    const rows = [0.1, 0.2, 0.3, 0.6, 0.7, 0.9].map((score, i) =>
      noulRow(`r${i}`, { is_fraud: false }, score),
    );
    const target = targetOf(buildResultsView(runOf(rows)), 'binary');
    expect(target.unavailable).toBe(
      'Every scored order is negative, so there is no precision-recall curve, ROC curve or average precision: they need both kinds. The counts at the threshold are below.',
    );
    expect(target.pr).toBeNull();
    expect(target.roc).toBeNull();
    expect(target.review).toBeNull();
    expect(target.ranking).toEqual([]);
    expect(target.matrix?.counts).toEqual([
      [3, 3],
      [0, 0],
    ]);
    expect(factOf(target.atThreshold, 'Recall')).toEqual({
      term: 'Recall',
      value: '–',
      note: 'There are no positives to find',
    });
    expect(factOf(target.atThreshold, 'False positive rate')?.value).toBe('50.0%');
  });

  it('says so when every row is positive', () => {
    const rows = [0.4, 0.6, 0.9].map((score, i) => noulRow(`r${i}`, { is_fraud: true }, score));
    const target = targetOf(buildResultsView(runOf(rows)), 'binary');
    expect(target.unavailable).toMatch(/^Every scored order is positive,/);
    expect(target.pr).toBeNull();
    expect(factOf(target.atThreshold, 'False positive rate')?.note).toBe('There are no negatives');
  });

  it('says "row" when the dataset is not about orders', () => {
    const rows = [0.4, 0.6].map((score, i) => noulRow(`r${i}`, { is_fraud: true }, score));
    const target = targetOf(
      buildResultsView(runOf(rows, { datasetId: 'support-tickets' })),
      'binary',
    );
    expect(target.intro.startsWith('2 rows scored.')).toBe(true);
    expect(target.matrix?.title).toBe('Rows at a 50% threshold');
  });
});

describe('the baseline', () => {
  const withEngine = (positive: boolean, index: number): Cells => ({
    engine_score: positive ? ([0.9, 0.6, 0.5, 0.4, 0.2][index] ?? 0.1) : 0.05 + (index % 30) * 0.02,
  });
  const run = runOf(rareEventRows(withEngine), { baselineColumn: 'engine_score' });
  const target = targetOf(buildResultsView(run), 'binary');

  it('overlays the baseline curve, dashed and neutral, on the precision-recall chart', () => {
    expect(target.pr?.series.map((series) => series.id)).toEqual(['model', 'baseline']);
    const baseline = target.pr?.series[1];
    expect(baseline?.label).toBe('Baseline (engine_score)');
    expect(baseline?.tone).toBe('neutral');
    expect(baseline?.line).toBe('dashed');
    expect(baseline?.points.length).toBeGreaterThan(2);
    expect(target.pr?.series[0]?.tone).toBe('brand');
  });

  it('shows the baseline average precision next to the model, and says the baseline is simulated', () => {
    expect(target.baseline?.sentence).toBe(
      'The baseline is a simulated engine: the dataset\'s "engine_score" column, generated for this lab rather than produced by any real system.',
    );
    expect(target.baseline?.unavailable).toBeNull();
    expect(target.baseline?.facts.map((entry) => entry.term)).toEqual([
      'Average precision, model',
      'Average precision, baseline',
      'Rank agreement',
    ]);
    expect(target.baseline?.table?.columns.map((column) => column.header)).toEqual([
      'If you can review',
      'Model finds',
      'Baseline finds',
    ]);
    expect(target.baseline?.table?.rows).toHaveLength(5);
  });

  it('compares on the rows both can score and says how many that is', () => {
    expect(factOf(target.baseline?.facts, 'Average precision, model')?.note).toBe(
      'On the 100 orders that both score',
    );
    expect(factOf(target.baseline?.facts, 'Average precision, baseline')?.note).toBe(
      'Orders ranked by the "engine_score" column',
    );
  });

  it('says there is nothing to compare when the column holds no numbers', () => {
    const empty = runOf(
      rareEventRows(() => ({ engine_score: 'n/a' })),
      { baselineColumn: 'engine_score' },
    );
    const view = buildResultsView(empty);
    const none = targetOf(view, 'binary');
    expect(none.baseline?.unavailable).toBe(
      'No answered row has a number in the "engine_score" column, so there is no baseline to compare with.',
    );
    expect(none.baseline?.facts).toEqual([]);
    expect(none.baseline?.table).toBeNull();
    expect(none.pr?.series).toHaveLength(1);
    expect(view.summary.notes).toEqual([
      '100 rows have no number in the "engine_score" column, so the baseline comparison leaves them out.',
    ]);
  });

  it('is attached to the first yes/no target only', () => {
    const rows = Array.from({ length: 40 }, (_, i) =>
      answeredRow(
        `r${i}`,
        { is_fraud: i % 4 === 0, is_late: i % 3 === 0, engine_score: (i % 10) / 10 },
        {
          fraud: { type: 'noul', probability: i % 4 === 0 ? 0.8 : 0.2 },
          late: { type: 'noul', probability: i % 3 === 0 ? 0.7 : 0.3 },
        },
      ),
    );
    const view = buildResultsView(
      runOf(rows, {
        baselineColumn: 'engine_score',
        questions: { fraud: { type: 'noul' }, late: { type: 'noul' } },
        targets: [
          { kind: 'binary', question: 'fraud', labelColumn: 'is_fraud', positive: true },
          {
            kind: 'binary',
            name: 'Late delivery',
            question: 'late',
            labelColumn: 'is_late',
            positive: true,
          },
        ],
      }),
    );
    const first = targetOf(view, 'binary', 0);
    const second = targetOf(view, 'binary', 1);
    expect(first.baseline).not.toBeNull();
    expect(second.baseline).toBeNull();
    expect(second.pr?.series).toHaveLength(1);
    expect([first.key, second.key]).toEqual(['target-0', 'target-1']);
    expect([first.heading, second.heading]).toEqual(['fraud', 'Late delivery']);
    expect(view.announcement).toBe(first.announcement);
  });
});

describe('slices', () => {
  const sliceRows = (): SavedRunRow[] => {
    const rows: SavedRunRow[] = [];
    const add = (region: string | null, positive: boolean, score: number, id: string): void => {
      rows.push(noulRow(id, { is_fraud: positive, region }, score));
    };
    for (let i = 0; i < 10; i++) add('EU', true, 0.9, `eu-p${i}`);
    for (let i = 0; i < 20; i++) add('EU', false, 0.1, `eu-n${i}`);
    for (let i = 0; i < 10; i++) add('US', true, i < 3 ? 0.9 : 0.1, `us-p${i}`);
    for (let i = 0; i < 20; i++) add('US', false, 0.1, `us-n${i}`);
    add('APAC', true, 0.9, 'apac-p0');
    add('APAC', true, 0.9, 'apac-p1');
    add('APAC', false, 0.1, 'apac-n0');
    add('APAC', false, 0.1, 'apac-n1');
    add('APAC', false, 0.1, 'apac-n2');
    return rows;
  };
  const run = runOf(sliceRows(), { sliceColumns: ['region'] });

  it('has no breakdown when the task names no slice column', () => {
    expect(buildResultsView(rareRun()).slices).toBeNull();
  });

  it('lists the large slices with their rates, and hides the small ones with a reason', () => {
    const column = buildResultsView(run).slices?.columns[0];
    expect(column?.column).toBe('region');
    expect(column?.basis).toBe(
      'Rates for "fraud", flagging a row when its probability is at least 50%.',
    );
    expect(column?.table?.columns.map((entry) => entry.header)).toEqual([
      'region',
      'Rows',
      'Positives',
      'Recall',
      'False positive rate',
      'Precision',
    ]);
    expect(column?.table?.rows.map((row) => row.cells)).toEqual([
      ['EU', '30', '10', '100.0%', '0.0%', '100.0%'],
      ['US', '30', '10', '30.0%', '0.0%', '100.0%'],
    ]);
    expect(column?.hidden).toBe(
      '1 slice has fewer than 20 orders and is left out, because rates from so few orders are mostly noise: APAC.',
    );
    expect(column?.empty).toBeNull();
  });

  it('flags a large gap in plain words, with the chance caveat', () => {
    const column = buildResultsView(run).slices?.columns[0];
    expect(column?.findings).toEqual([
      'Recall is lowest in US (30.0%) and highest in EU (100.0%), a gap of 70 percentage points. Their 95% confidence intervals do not overlap, so chance is an unlikely explanation.',
    ]);
  });

  it('says when the intervals overlap, so a gap could be chance', () => {
    const rows: SavedRunRow[] = [];
    for (let i = 0; i < 4; i++) rows.push(noulRow(`a-p${i}`, { is_fraud: true, region: 'A' }, 0.9));
    for (let i = 0; i < 4; i++)
      rows.push(noulRow(`b-p${i}`, { is_fraud: true, region: 'B' }, i < 2 ? 0.9 : 0.1));
    for (let i = 0; i < 6; i++)
      rows.push(noulRow(`a-n${i}`, { is_fraud: false, region: 'A' }, 0.1));
    for (let i = 0; i < 6; i++)
      rows.push(noulRow(`b-n${i}`, { is_fraud: false, region: 'B' }, 0.1));
    const column = buildResultsView(runOf(rows, { sliceColumns: ['region'] }), { minSliceCount: 5 })
      .slices?.columns[0];
    expect(column?.findings).toHaveLength(1);
    expect(column?.findings[0]).toContain('a gap of 50 percentage points.');
    expect(column?.findings[0]).toContain('could be chance');
  });

  it('shows a small slice when the minimum count is lowered', () => {
    const column = buildResultsView(run, { minSliceCount: 3 }).slices?.columns[0];
    expect(column?.table?.rows.map((row) => row.cells[0])).toEqual(['EU', 'US', 'APAC']);
    expect(column?.hidden).toBeNull();
  });

  it('says no slice is large enough when every slice is small', () => {
    const column = buildResultsView(run, { minSliceCount: 100 }).slices?.columns[0];
    expect(column?.table).toBeNull();
    expect(column?.findings).toEqual([]);
    expect(column?.empty).toBe(
      'No value of "region" has 100 orders or more, so no slice is large enough to show.',
    );
    expect(column?.hidden).toContain('3 slices have fewer than 100 orders and are left out');
  });

  it('says there is nothing to compare when only one slice is large enough', () => {
    const rows = sliceRows().filter((row) => row.record['region'] !== 'US');
    const column = buildResultsView(runOf(rows, { sliceColumns: ['region'] })).slices?.columns[0];
    expect(column?.table?.rows).toHaveLength(1);
    expect(column?.findings).toEqual(['Fewer than two slices have enough rows to compare.']);
  });

  it('says there is no large gap when the slices behave alike', () => {
    const rows: SavedRunRow[] = [];
    for (const region of ['EU', 'US']) {
      for (let i = 0; i < 10; i++)
        rows.push(noulRow(`${region}-p${i}`, { is_fraud: true, region }, 0.9));
      for (let i = 0; i < 20; i++)
        rows.push(noulRow(`${region}-n${i}`, { is_fraud: false, region }, 0.1));
    }
    const column = buildResultsView(runOf(rows, { sliceColumns: ['region'] })).slices?.columns[0];
    expect(column?.findings).toEqual([
      'No gap of 10 percentage points or more in recall or false positive rate between these slices.',
    ]);
  });

  it('groups rows with no value in the column and says so', () => {
    const rows = sliceRows().map((row, i) =>
      i < 12 ? { ...row, record: { ...row.record, region: null } } : row,
    );
    const column = buildResultsView(runOf(rows, { sliceColumns: ['region'] }), { minSliceCount: 3 })
      .slices?.columns[0];
    expect(column?.basis).toContain('Rows with no value in "region" are grouped as (missing).');
    expect(column?.table?.rows.map((row) => row.cells[0])).toContain('(missing)');
  });

  it('breaks down several columns and follows the first yes/no target', () => {
    const rows = sliceRows().map((row) => ({ ...row, record: { ...row.record, channel: 'web' } }));
    const view = buildResultsView(runOf(rows, { sliceColumns: ['region', 'channel', 'region'] }));
    expect(view.slices?.columns.map((column) => column.column)).toEqual(['region', 'channel']);
    expect(view.slices?.columns[1]?.table?.rows.map((row) => row.cells[0])).toEqual(['web']);
  });
});

describe('a category target', () => {
  const choiceRow = (id: string, actual: string, choice: string, extra: Cells = {}): SavedRunRow =>
    answeredRow(
      id,
      { actual, ...extra },
      { kind: { type: 'choice', choice, confidence: null, probabilities: {} } },
    );

  const task: Partial<EvalTask> = {
    questions: { kind: { type: 'choice', criteria: { a: null, b: null, c: null, unsure: null } } },
    targets: [{ kind: 'multiclass', question: 'kind', labelColumn: 'actual', abstain: 'unsure' }],
  };

  // Actual a: right, right, right, abstained. Actual b: right, right, called a. Actual c: right, right, right.
  const pairs: [string, string][] = [
    ['a', 'a'],
    ['a', 'a'],
    ['a', 'a'],
    ['a', 'unsure'],
    ['b', 'b'],
    ['b', 'b'],
    ['b', 'a'],
    ['c', 'c'],
    ['c', 'c'],
    ['c', 'c'],
  ];
  const rows = (): SavedRunRow[] =>
    pairs.map(([actual, choice], i) =>
      choiceRow(`r${i}`, actual, choice, { region: i === 3 || i === 6 ? 'US' : 'EU' }),
    );
  const view = buildResultsView(runOf(rows(), task));
  const target = targetOf(view, 'multiclass');

  it('counts an abstention as a miss and shows it', () => {
    expect(target.heading).toBe('kind');
    expect(target.intro).toBe('10 orders scored across 3 classes.');
    expect(factOf(target.facts, 'Accuracy')).toEqual({
      term: 'Accuracy',
      value: '80.0%',
      note: 'Abstentions count as misses',
    });
    expect(factOf(target.facts, 'Abstained')).toEqual({
      term: 'Abstained',
      value: '1 of 10',
      note: 'The model answered "unsure"',
    });
    expect(factOf(target.facts, 'Accuracy when it answered')?.value).toBe('88.9%');
    expect(factOf(target.facts, 'Macro F1')?.value).toBe('85.0%');
  });

  it('draws the matrix from answered rows and says what it leaves out', () => {
    expect(target.matrix).toEqual({
      title: 'Orders by actual and predicted class',
      labels: ['a', 'b', 'c'],
      counts: [
        [3, 0, 0],
        [1, 2, 0],
        [0, 0, 3],
      ],
    });
    expect(target.matrixNote).toBe(
      'The matrix shows answered rows only. Abstentions (1) are left out of it and count as misses everywhere else.',
    );
  });

  it('tabulates precision, recall, F1, support and abstentions per class', () => {
    expect(target.classes?.columns.map((column) => column.header)).toEqual([
      'Class',
      'Support',
      'Predicted',
      'Precision',
      'Recall',
      'F1',
      'Abstained',
    ]);
    expect(target.classes?.rows.map((row) => row.cells)).toEqual([
      ['a', '4', '4', '75.0%', '75.0%', '75.0%', '1'],
      ['b', '3', '2', '100.0%', '66.7%', '80.0%', '0'],
      ['c', '3', '3', '100.0%', '100.0%', '100.0%', '0'],
    ]);
    expect(target.notes).toEqual([]);
  });

  it('leaves out the abstention columns and facts when nothing was abstained', () => {
    const clean = pairs.map(([actual, choice], i) =>
      choiceRow(`r${i}`, actual, choice === 'unsure' ? 'a' : choice),
    );
    const plain = targetOf(buildResultsView(runOf(clean, task)), 'multiclass');
    expect(plain.matrixNote).toBeNull();
    expect(factOf(plain.facts, 'Abstained')).toBeUndefined();
    expect(plain.classes?.columns.map((column) => column.header)).not.toContain('Abstained');
    expect(factOf(plain.facts, 'Accuracy')?.note).toBeUndefined();
  });

  it('warns when only one class occurs in the labels', () => {
    const same = [0, 1, 2].map((i) => choiceRow(`r${i}`, 'a', 'a'));
    const one = targetOf(buildResultsView(runOf(same, task)), 'multiclass');
    expect(one.notes).toEqual([
      'Only one class occurs in the labels, so accuracy cannot tell a model that works from one that always gives the same answer.',
    ]);
  });

  it('breaks accuracy down by slice, with abstentions as misses', () => {
    const sliced = buildResultsView(runOf(rows(), { ...task, sliceColumns: ['region'] }), {
      minSliceCount: 2,
    });
    const column = sliced.slices?.columns[0];
    expect(column?.basis).toBe('Accuracy for "kind". An abstention counts as a miss.');
    expect(column?.table?.columns.map((entry) => entry.header)).toEqual([
      'region',
      'Rows',
      'Right',
      'Accuracy',
    ]);
    expect(column?.table?.rows.map((row) => row.cells)).toEqual([
      ['EU', '8', '8', '100.0%'],
      ['US', '2', '0', '0.0%'],
    ]);
    expect(column?.findings[0]).toContain(
      'Accuracy is lowest in US (0.0%) and highest in EU (100.0%), a gap of 100 percentage points.',
    );
  });

  it('hides small category slices and says so', () => {
    const sliced = buildResultsView(runOf(rows(), { ...task, sliceColumns: ['region'] }));
    const column = sliced.slices?.columns[0];
    expect(column?.table).toBeNull();
    expect(column?.empty).toBe(
      'No value of "region" has 20 orders or more, so no slice is large enough to show.',
    );
    expect(column?.hidden).toContain('2 slices have fewer than 20 orders and are left out');
  });

  it('says there is nothing to score when no row has a choice answer', () => {
    const noAnswers = [0, 1].map((i) => answeredRow(`r${i}`, { actual: 'a' }, {}));
    const none = targetOf(buildResultsView(runOf(noAnswers, task)), 'multiclass');
    expect(none.unavailable).toBe(
      'No answered row has both a value in the "actual" column and a choice answer to "kind", so there is nothing to score here.',
    );
    expect(none.matrix).toBeNull();
    expect(none.classes).toBeNull();
  });
});

describe('an ordinal target', () => {
  const scoreRow = (id: string, level: string | number, score: number): SavedRunRow =>
    answeredRow(id, { level }, { quality: { type: 'score', score, confidence: null, levels: [] } });

  const task: Partial<EvalTask> = {
    questions: { quality: { type: 'score', criteria: ['None', 'Low', 'Medium', 'High'] } },
    targets: [{ kind: 'ordinal', question: 'quality', labelColumn: 'level' }],
  };
  const rows = [
    scoreRow('r0', 0, 0.2),
    scoreRow('r1', 1, 1.1),
    scoreRow('r2', 1, 2),
    scoreRow('r3', 2, 2),
    scoreRow('r4', 2, 3),
    scoreRow('r5', 3, 3),
    scoreRow('r6', 3, 1),
    scoreRow('r7', 'Low', 1),
    scoreRow('r8', 'High', 3),
    scoreRow('r9', 0, 0),
  ];
  const view = buildResultsView(runOf(rows, task));
  const target = targetOf(view, 'ordinal');

  it('reports the average miss, the share within one level and the exact share', () => {
    expect(target.heading).toBe('quality');
    expect(target.intro).toBe('10 orders scored on a scale of 4 levels.');
    expect(factOf(target.facts, 'Average miss')?.value).toBe('0.43 levels');
    expect(factOf(target.facts, 'Within one level')?.value).toBe('90.0%');
    expect(factOf(target.facts, 'Exact level')?.value).toBe('70.0%');
    expect(factOf(target.facts, 'Average lean')?.value).toMatch(/^\+0\.03 levels$/);
    expect(factOf(target.facts, 'Rank correlation')?.value).toMatch(/^0\.\d+$/);
  });

  it('names the matrix levels from the question, and reads a level given by name', () => {
    expect(target.matrix).toEqual({
      title: 'Orders by actual and predicted level',
      labels: ['None', 'Low', 'Medium', 'High'],
      counts: [
        [2, 0, 0, 0],
        [0, 2, 1, 0],
        [0, 0, 1, 1],
        [0, 1, 0, 2],
      ],
    });
    expect(view.summary.notes).toEqual([]);
  });

  it('counts a label that is not a level as unusable and says so', () => {
    const withBad = [...rows, scoreRow('bad', 'Excellent', 2)];
    const bad = buildResultsView(runOf(withBad, task));
    expect(bad.summary.notes).toHaveLength(1);
    expect(bad.summary.notes[0]).toContain('"level" column');
    expect(targetOf(bad, 'ordinal').intro).toBe('10 orders scored on a scale of 4 levels.');
  });

  it('uses the singular for one level', () => {
    const exact = [scoreRow('r0', 1, 1), scoreRow('r1', 2, 3)];
    const one = targetOf(buildResultsView(runOf(exact, task)), 'ordinal');
    expect(factOf(one.facts, 'Average miss')?.value).toBe('0.5 levels');
    const oneOff = [scoreRow('r0', 1, 2)];
    expect(
      factOf(targetOf(buildResultsView(runOf(oneOff, task)), 'ordinal').facts, 'Average miss')
        ?.value,
    ).toBe('1 level');
  });
});

describe('a multi-label target', () => {
  const tagRow = (id: string, tags: string[], a: number | null, b: number | null): SavedRunRow => {
    const answers: Answers = {};
    if (a !== null) answers['qa'] = { type: 'noul', probability: a };
    if (b !== null) answers['qb'] = { type: 'noul', probability: b };
    return answeredRow(id, { tags }, answers);
  };
  const task: Partial<EvalTask> = {
    questions: { qa: { type: 'noul' }, qb: { type: 'noul' } },
    targets: [
      {
        kind: 'multilabel',
        labelColumn: 'tags',
        labels: [
          { question: 'qa', label: 'alpha' },
          { question: 'qb', label: 'beta' },
        ],
      },
    ],
  };
  const rows = [
    tagRow('r1', ['alpha'], 0.9, 0.1),
    tagRow('r2', ['alpha', 'beta'], 0.8, 0.7),
    tagRow('r3', ['beta'], 0.3, 0.9),
    tagRow('r4', [], 0.2, 0.1),
    tagRow('r5', ['alpha'], 0.4, 0.6),
    tagRow('r6', ['beta'], 0.7, 0.8),
    tagRow('r7', ['alpha'], 0.6, 0.2),
    tagRow('r8', ['alpha'], 0.9, null),
  ];
  const view = buildResultsView(runOf(rows, task));
  const target = targetOf(view, 'multilabel');

  it('has one row per label, then micro and macro averages', () => {
    expect(target.heading).toBe('tags');
    expect(target.intro).toBe(
      '8 orders scored across 2 labels. A label counts as given when its probability is at least 50%.',
    );
    expect(target.labels?.columns.map((column) => column.header)).toEqual([
      'Label',
      'Support',
      'Precision',
      'Recall',
      'F1',
      'Average precision',
    ]);
    expect(target.labels?.rows.map((row) => row.cells.slice(0, 5))).toEqual([
      ['alpha', '5', '80.0%', '80.0%', '80.0%'],
      ['beta', '3', '75.0%', '100.0%', '85.7%'],
      ['Micro average', '8', '77.8%', '87.5%', '82.4%'],
      ['Macro average', '–', '77.5%', '90.0%', '82.9%'],
    ]);
  });

  it('reports exact set match and wrong decisions on the rows that answered every label', () => {
    expect(factOf(target.facts, 'Exact set match')).toEqual({
      term: 'Exact set match',
      value: '71.4%',
      note: 'Rows where every label was right, among the 7 orders with an answer for each',
    });
    expect(factOf(target.facts, 'Wrong label decisions')?.value).toBe('21.4%');
  });

  it('explains micro against macro and the row that lacks an answer', () => {
    expect(target.notes).toEqual([
      'The micro average pools every yes/no decision, so common labels weigh more. The macro average counts each label equally.',
      '1 row lacks an answer for at least one label and is left out of the exact set match and the wrong label decisions.',
    ]);
  });

  it('says there is nothing to score when no row has a label value', () => {
    const blank = rows.map((row) => ({ ...row, record: {} }));
    const none = targetOf(buildResultsView(runOf(blank, task)), 'multilabel');
    expect(none.unavailable).toBe(
      'No answered row has both a value in the "tags" column and answers to the label questions, so there is nothing to score here.',
    );
    expect(none.labels).toBeNull();
  });

  it('treats an empty list as "no label applies", not as missing', () => {
    expect(view.summary.notes).toEqual([]);
  });
});

describe('a task with only an ordinal target and slice columns', () => {
  it('says a breakdown needs a yes/no or category target', () => {
    const rows = [scoreOf('r0', 1, 1), scoreOf('r1', 2, 2)];
    function scoreOf(id: string, level: number, score: number): SavedRunRow {
      return answeredRow(
        id,
        { level, region: 'EU' },
        { quality: { type: 'score', score, confidence: null, levels: [] } },
      );
    }
    const view = buildResultsView(
      runOf(rows, {
        questions: { quality: { type: 'score', criteria: ['None', 'Low', 'Medium'] } },
        targets: [{ kind: 'ordinal', question: 'quality', labelColumn: 'level' }],
        sliceColumns: ['region'],
      }),
    );
    expect(view.slices).toEqual({
      columns: [],
      unavailable:
        'A breakdown needs a yes/no or category target to measure, and this task has neither.',
    });
  });
});

describe('operations', () => {
  const run = rareRun();
  const prices = { inputPerMillion: 1, outputPerMillion: 2 };

  it('reports latency, tokens and the cost per 1,000 rows at the price given', () => {
    const operations = buildResultsView(run, { prices }).operations;
    expect(operations?.latency?.facts).toEqual([
      { term: 'Median (p50)', value: '100 ms', note: 'Half of the calls were quicker' },
      { term: 'p95', value: '100 ms', note: 'One call in 20 was slower' },
      { term: 'Slowest', value: '100 ms', note: 'Out of 100 answered calls timed' },
    ]);
    expect(operations?.tokens).toEqual([
      { term: 'Tokens in', value: '10,000', note: '100 per call on average' },
      { term: 'Tokens out', value: '500', note: '5 per call on average' },
    ]);
    expect(operations?.cost?.facts).toEqual([
      {
        term: 'Per 1,000 rows',
        value: '$0.11',
        note: 'The average over 100 calls that reported token counts',
      },
      { term: 'This run', value: '$0.011' },
      { term: 'Price used', value: '$1.00 in, $2.00 out', note: 'Per million tokens' },
    ]);
    expect(operations?.cost?.note).toContain('It is not a bill.');
    expect(operations?.notes).toEqual([]);
    expect(operations?.empty).toBeNull();
  });

  it('says where the latency comes from: the lab server when live, the recording when replayed', () => {
    const live = buildResultsView(runOf(rareEventRows(), {}, { mode: 'live' })).operations;
    expect(live?.latency?.basis).toBe('Measured by the lab server for each call.');
    const recorded = buildResultsView(run).operations;
    expect(recorded?.latency?.basis).toBe(
      'Recorded upstream latency, replayed with each answer. It is not the speed of this replay.',
    );
  });

  it('shows no cost, and says why, when no price is set', () => {
    const operations = buildResultsView(run).operations;
    expect(operations?.cost).toBeNull();
    expect(operations?.tokens).not.toBeNull();
    expect(operations?.notes).toEqual(['No price is set, so cost is not estimated.']);
  });

  it('shows speed alone when no call reported tokens', () => {
    const rows = rareEventRows().map((row) => ({ ...row, usage: null }));
    const operations = buildResultsView(runOf(rows), { prices }).operations;
    expect(operations?.latency).not.toBeNull();
    expect(operations?.tokens).toBeNull();
    expect(operations?.cost).toBeNull();
    expect(operations?.notes).toEqual([
      'No call reported token counts, so token use and cost are not shown.',
    ]);
  });

  it('shows tokens alone when no call reported a latency', () => {
    const rows = rareEventRows().map((row) => ({ ...row, latencyMs: null }));
    const operations = buildResultsView(runOf(rows), { prices }).operations;
    expect(operations?.latency).toBeNull();
    expect(operations?.cost).not.toBeNull();
    expect(operations?.notes).toEqual(['No answered call recorded its latency.']);
  });

  it('says there is nothing to show when the run recorded neither', () => {
    const rows = rareEventRows().map((row) => ({ ...row, latencyMs: null, usage: null }));
    const operations = buildResultsView(runOf(rows), { prices }).operations;
    expect(operations?.latency).toBeNull();
    expect(operations?.tokens).toBeNull();
    expect(operations?.empty).toBe(
      'This run recorded neither call timings nor token counts, so there is nothing to show about speed or cost.',
    );
  });

  it('converts the lab price to the metrics price', () => {
    expect(toTokenPrices({ inputPerMillionUsd: 0.5, outputPerMillionUsd: 1.5 })).toEqual({
      inputPerMillion: 0.5,
      outputPerMillion: 1.5,
    });
  });

  it('works the cost out at the price it is given, so the same tokens cost differently at another price', () => {
    const factsAt = (given: TokenPrices): Record<string, string> =>
      Object.fromEntries(
        (buildResultsView(run, { prices: given }).operations?.cost?.facts ?? []).map((fact) => [
          fact.term,
          fact.value,
        ]),
      );
    expect(factsAt(prices)).toMatchObject({
      'Per 1,000 rows': '$0.11',
      'Price used': '$1.00 in, $2.00 out',
    });
    expect(factsAt({ inputPerMillion: 3, outputPerMillion: 15 })).toMatchObject({
      'Per 1,000 rows': '$0.375',
      'Price used': '$3.00 in, $15.00 out',
    });
  });
});

describe('the price a run is worked out at', () => {
  const chosen = { inputPerMillionUsd: 0.5, outputPerMillionUsd: 1.5 };
  const chat = { inputPerMillionUsd: 3, outputPerMillionUsd: 15 };

  it('is the price chosen in the settings when the run brings none', () => {
    expect(resolveRunPrices(undefined, chosen)).toEqual({
      inputPerMillion: 0.5,
      outputPerMillion: 1.5,
    });
  });

  it('is the price of the run when it brings one', () => {
    expect(resolveRunPrices(chat, chosen)).toEqual({ inputPerMillion: 3, outputPerMillion: 15 });
  });

  it('is no price when the run is said to have none, which is not the chosen price', () => {
    expect(resolveRunPrices(null, chosen)).toBeUndefined();
  });
});

describe('every view', () => {
  const runs: Record<string, SavedRun> = {
    rare: rareRun(),
    empty: runOf([]),
    failed: runOf([failedRow('f1', 'timeout'), failedRow('f2')]),
    oneClass: runOf([0.1, 0.9].map((score, i) => noulRow(`r${i}`, { is_fraud: false }, score))),
    noLabels: runOf([noulRow('r0', { is_fraud: null }, 0.5)]),
    baseline: runOf(
      rareEventRows(() => ({ engine_score: 0.5 })),
      { baselineColumn: 'engine_score' },
    ),
    sliced: runOf(
      rareEventRows((_, i) => ({ region: i % 2 === 0 ? 'EU' : 'US' })),
      { sliceColumns: ['region'] },
    ),
  };

  for (const [name, run] of Object.entries(runs)) {
    it(`is plain JSON that survives a round trip: ${name}`, () => {
      const view = buildResultsView(run, {
        threshold: 0.4,
        prices: { inputPerMillion: 1, outputPerMillion: 2 },
      });
      expect(JSON.parse(JSON.stringify(view))).toEqual(view);
    });

    it(`is the same every time: ${name}`, () => {
      expect(buildResultsView(run)).toEqual(buildResultsView(structuredClone(run)));
    });
  }
});
