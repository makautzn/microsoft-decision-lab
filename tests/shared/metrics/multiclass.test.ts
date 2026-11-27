import { describe, expect, it } from 'vitest';
import {
  MAX_ORDINAL_CONFUSION_LEVELS,
  multiclassConfidencePoints,
  multiclassReport,
  ordinalReport,
  type MulticlassPair,
} from '@shared/metrics';

const pair = (actual: string, predicted: string): MulticlassPair => ({ actual, predicted });

const repeatPair = (count: number, actual: string, predicted: string): MulticlassPair[] =>
  Array.from({ length: count }, () => pair(actual, predicted));

/** approve: 2 right, 1 sent to review; review: 2 right, 1 approved; hold: 3 right, 1 sent to review. */
const decisions: MulticlassPair[] = [
  ...repeatPair(2, 'approve', 'approve'),
  pair('approve', 'review'),
  ...repeatPair(2, 'review', 'review'),
  pair('review', 'approve'),
  ...repeatPair(3, 'hold', 'hold'),
  pair('hold', 'review'),
];

const order = ['approve', 'review', 'hold'];

describe('multiclassReport', () => {
  it('builds the confusion matrix and the per-class metrics by hand', () => {
    const report = multiclassReport(decisions, { labels: order });
    expect(report).not.toBeNull();
    if (!report) return;
    expect(report.confusion.labels).toEqual(order);
    expect(report.confusion.matrix).toEqual([
      [2, 1, 0],
      [1, 2, 0],
      [0, 1, 3],
    ]);
    expect(report.confusion.rowTotals).toEqual([3, 3, 4]);
    expect(report.confusion.columnTotals).toEqual([3, 4, 3]);
    expect(report.confusion.abstained).toEqual([0, 0, 0]);
    expect(report.confusion.total).toBe(10);
    expect([report.total, report.answered, report.abstained, report.correct]).toEqual([
      10, 10, 0, 7,
    ]);
    expect(report.accuracy).toBeCloseTo(0.7, 12);
    expect(report.accuracyAnswered).toBeCloseTo(0.7, 12);
    expect(report.coverage).toBe(1);

    const [approve, review, hold] = report.classes;
    expect(approve).toMatchObject({ label: 'approve', support: 3, predicted: 3, tp: 2 });
    expect(approve?.precision).toBeCloseTo(2 / 3, 12);
    expect(approve?.recall).toBeCloseTo(2 / 3, 12);
    expect(approve?.f1).toBeCloseTo(2 / 3, 12);
    expect(review).toMatchObject({ support: 3, predicted: 4, tp: 2, precision: 0.5 });
    expect(review?.recall).toBeCloseTo(2 / 3, 12);
    expect(review?.f1).toBeCloseTo(4 / 7, 12);
    expect(hold).toMatchObject({ support: 4, predicted: 3, tp: 3, precision: 1, recall: 0.75 });
    expect(hold?.f1).toBeCloseTo(6 / 7, 12);

    expect(report.macroF1).toBeCloseTo(44 / 63, 12);
    expect(report.weightedF1).toBeCloseTo(5 / 7, 12);
    expect(report.microF1).toBeCloseTo(report.accuracy, 12);
  });

  it('counts an abstention as a miss and leaves it out of the matrix', () => {
    const withAbstentions = [...decisions, pair('approve', 'unsure'), pair('hold', 'unsure')];
    const report = multiclassReport(withAbstentions, { labels: order, abstain: 'unsure' });
    expect(report).not.toBeNull();
    if (!report) return;
    expect([report.total, report.answered, report.abstained]).toEqual([12, 10, 2]);
    expect(report.coverage).toBeCloseTo(10 / 12, 12);
    expect(report.accuracy).toBeCloseTo(7 / 12, 12);
    expect(report.accuracyAnswered).toBeCloseTo(0.7, 12);
    expect(report.confusion.labels).toEqual(order);
    expect(report.confusion.abstained).toEqual([1, 0, 1]);
    expect(report.confusion.rowTotals).toEqual([4, 3, 5]);
    expect(report.confusion.columnTotals).toEqual([3, 4, 3]);
    const [approve, review, hold] = report.classes;
    expect(approve?.recall).toBeCloseTo(0.5, 12);
    expect(approve?.f1).toBeCloseTo(4 / 7, 12);
    expect(review?.f1).toBeCloseTo(4 / 7, 12);
    expect(hold?.recall).toBeCloseTo(0.6, 12);
    expect(hold?.f1).toBeCloseTo(0.75, 12);
    expect(report.macroF1).toBeCloseTo(53 / 84, 12);
    expect(report.microF1).toBeCloseTo(7 / 11, 12);
  });

  it('treats the abstain label as a class only when it is an actual label', () => {
    const report = multiclassReport([pair('unsure', 'unsure'), pair('a', 'a')], {
      abstain: 'unsure',
    });
    expect(report?.confusion.labels).toEqual(['a', 'unsure']);
    expect(report?.abstained).toBe(1);
    expect(report?.accuracy).toBeCloseTo(0.5, 12);
  });

  it('reports an all-abstained run without NaN', () => {
    const report = multiclassReport([pair('a', 'none'), pair('b', 'none')], { abstain: 'none' });
    expect(report).toMatchObject({
      answered: 0,
      abstained: 2,
      coverage: 0,
      accuracy: 0,
      accuracyAnswered: null,
      microF1: 0,
      macroF1: 0,
    });
  });

  it('keeps the requested label order and appends unlisted labels sorted', () => {
    const report = multiclassReport(
      [pair('zebra', 'approve'), pair('approve', 'apple'), pair('hold', 'hold')],
      { labels: ['hold', 'approve'] },
    );
    expect(report?.confusion.labels).toEqual(['hold', 'approve', 'apple', 'zebra']);
    expect(multiclassReport([pair('b', 'a'), pair('a', 'a')])?.confusion.labels).toEqual([
      'a',
      'b',
    ]);
  });

  it('matches labels exactly, so a different case is a different class', () => {
    const report = multiclassReport([pair('Approve', 'approve')]);
    expect(report?.correct).toBe(0);
    expect(report?.confusion.labels).toEqual(['Approve', 'approve']);
  });

  it('uses null, not NaN, for classes without cases', () => {
    const report = multiclassReport(decisions, { labels: [...order, 'escalate'] });
    const escalate = report?.classes.find((entry) => entry.label === 'escalate');
    expect(escalate).toEqual({
      label: 'escalate',
      support: 0,
      predicted: 0,
      tp: 0,
      precision: null,
      recall: null,
      f1: null,
    });
    expect(report?.macroF1).toBeCloseTo(44 / 63, 12);

    const spurious = multiclassReport([pair('a', 'b'), pair('a', 'a')]);
    const b = spurious?.classes.find((entry) => entry.label === 'b');
    expect(b).toMatchObject({ support: 0, predicted: 1, precision: 0, recall: null, f1: 0 });
    expect(spurious?.macroF1).toBeCloseTo(1 / 3, 12);
    expect(spurious?.weightedF1).toBeCloseTo(2 / 3, 12);
  });

  it('measures top-2 accuracy and the mean top probability when probabilities exist', () => {
    const report = multiclassReport([
      { actual: 'a', predicted: 'a', probabilities: { a: 0.6, b: 0.3, c: 0.1 } },
      { actual: 'b', predicted: 'a', probabilities: { a: 0.5, b: 0.3, c: 0.2 } },
      { actual: 'c', predicted: 'a', probabilities: { a: 0.5, b: 0.3, c: 0.2 } },
      pair('c', 'c'),
    ]);
    expect(report?.top2Accuracy).toBeCloseTo(2 / 3, 12);
    expect(report?.meanTopProbability).toBeCloseTo(1.6 / 3, 12);
  });

  it('ranks a tie against the actual label and ignores non-finite probabilities', () => {
    const report = multiclassReport([
      { actual: 'c', predicted: 'a', probabilities: { a: 0.4, b: 0.3, c: 0.3 } },
      { actual: 'b', predicted: 'a', probabilities: { a: 0.6, b: Number.NaN, c: 0.4 } },
    ]);
    expect(report?.top2Accuracy).toBe(0);
    expect(report?.meanTopProbability).toBeCloseTo(0.5, 12);
  });

  it('has no top-2 figures without probabilities', () => {
    const report = multiclassReport(decisions);
    expect(report?.top2Accuracy).toBeNull();
    expect(report?.meanTopProbability).toBeNull();
  });

  it('returns null for an empty list and does not mutate its input', () => {
    expect(multiclassReport([])).toBeNull();
    const frozen = Object.freeze(decisions.map((entry) => Object.freeze({ ...entry })));
    expect(multiclassReport(frozen, { labels: order })).toEqual(
      multiclassReport(decisions, { labels: order }),
    );
  });
});

describe('multiclassConfidencePoints', () => {
  it('scores the predicted label and marks whether it was right', () => {
    const points = multiclassConfidencePoints(
      [
        { actual: 'a', predicted: 'a', probabilities: { a: 0.6, b: 0.3, c: 0.1 } },
        { actual: 'b', predicted: 'a', probabilities: { a: 0.5, b: 0.3, c: 0.2 } },
        pair('c', 'c'),
        { actual: 'a', predicted: 'zzz', probabilities: { a: 0.7, b: 0.3 } },
        { actual: 'a', predicted: 'none', probabilities: { a: 0.7, b: 0.3 } },
      ],
      { abstain: 'none' },
    );
    expect(points).toEqual([
      { score: 0.6, positive: true },
      { score: 0.5, positive: false },
      { score: 0.7, positive: false },
    ]);
  });
});

describe('ordinalReport', () => {
  const actual = [0, 1, 2, 3];
  const predicted = [0.2, 1.6, 2.4, 2.5];
  const pairs = actual.map((value, i) => ({ actual: value, predicted: predicted[i] as number }));

  it('computes error and agreement figures by hand', () => {
    const report = ordinalReport(pairs, { levelCount: 4 });
    expect(report).not.toBeNull();
    if (!report) return;
    expect(report.n).toBe(4);
    expect(report.mae).toBeCloseTo(0.425, 12);
    expect(report.rmse).toBeCloseTo(0.45, 12);
    expect(report.bias).toBeCloseTo(0.175, 12);
    expect(report.exactAccuracy).toBeCloseTo(0.75, 12);
    expect(report.within1Accuracy).toBe(1);
    expect(report.spearman).toBeCloseTo(1, 12);
    expect(report.confusion).toEqual({
      levels: [0, 1, 2, 3],
      matrix: [
        [1, 0, 0, 0],
        [0, 0, 1, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1],
      ],
      total: 4,
    });
  });

  it('shows the direction of the bias', () => {
    const low = ordinalReport([
      { actual: 2, predicted: 1.5 },
      { actual: 3, predicted: 2 },
    ]);
    expect(low?.bias).toBeCloseTo(-0.75, 12);
    expect(low?.mae).toBeCloseTo(0.75, 12);
  });

  it('clamps rounded predictions into the scale and fills the whole matrix', () => {
    const report = ordinalReport(
      [
        { actual: 3, predicted: 3.7 },
        { actual: 0, predicted: -0.8 },
      ],
      { levelCount: 4 },
    );
    expect(report?.exactAccuracy).toBe(1);
    expect(report?.confusion?.levels).toEqual([0, 1, 2, 3]);
    expect(report?.confusion?.matrix[3]?.[3]).toBe(1);
    expect(report?.confusion?.matrix[0]?.[0]).toBe(1);
    expect(report?.mae).toBeCloseTo(0.75, 12);
  });

  it('spans the observed levels without a level count and never reports -0', () => {
    const report = ordinalReport([
      { actual: 1, predicted: 1 },
      { actual: 2, predicted: 3.2 },
    ]);
    expect(report?.confusion?.levels).toEqual([1, 2, 3]);
    const zero = ordinalReport([
      { actual: 0, predicted: -0.4 },
      { actual: 1, predicted: 1.2 },
    ]);
    expect(zero?.confusion?.levels).toEqual([0, 1]);
    expect(zero?.exactAccuracy).toBe(1);
  });

  it('drops pairs with a non-finite value and returns null when nothing is left', () => {
    const report = ordinalReport([
      { actual: 1, predicted: Number.NaN },
      { actual: 1, predicted: 1 },
      { actual: Number.POSITIVE_INFINITY, predicted: 2 },
    ]);
    expect(report?.n).toBe(1);
    expect(report?.spearman).toBeNull();
    expect(ordinalReport([])).toBeNull();
    expect(ordinalReport([{ actual: Number.NaN, predicted: 1 }])).toBeNull();
  });

  it('skips the confusion matrix when the labels are not a small scale', () => {
    const report = ordinalReport([{ actual: 0, predicted: MAX_ORDINAL_CONFUSION_LEVELS + 10 }]);
    expect(report?.confusion).toBeNull();
    expect(report?.n).toBe(1);
    expect(
      ordinalReport([{ actual: 0, predicted: MAX_ORDINAL_CONFUSION_LEVELS - 1 }])?.confusion,
    ).not.toBeNull();
  });

  it('uses average ranks for ties in the rank correlation', () => {
    const report = ordinalReport([
      { actual: 0, predicted: 1 },
      { actual: 1, predicted: 1 },
      { actual: 2, predicted: 2 },
    ]);
    expect(report?.spearman).toBeCloseTo(Math.sqrt(3) / 2, 12);
  });
});
