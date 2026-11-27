import { describe, expect, it } from 'vitest';
import {
  auc,
  averagePrecision,
  bestThresholdBy,
  confusionAt,
  fbeta,
  gainsCurve,
  lift,
  prCurve,
  precisionAtReviewRate,
  rates,
  recallAtReviewRate,
  rocCurve,
  thresholdSweep,
  type BinaryPoint,
} from '@shared/metrics';

const points = (scores: number[], labels: number[], weights?: number[]): BinaryPoint[] =>
  scores.map((score, i) => ({
    score,
    positive: labels[i] === 1,
    ...(weights ? { weight: weights[i] } : {}),
  }));

/** The textbook example: AUC 0.75, AP 0.8333. */
const textbook = points([0.1, 0.4, 0.35, 0.8], [0, 0, 1, 1]);

/** Ten cases ranked by score; the positives sit at ranks 1, 2 and 4. */
const ranked = points(
  [0.95, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1],
  [1, 1, 0, 1, 0, 0, 0, 0, 0, 0],
);

const duplicate = (items: BinaryPoint[]): BinaryPoint[] =>
  items.flatMap((point) =>
    Array.from({ length: point.weight ?? 1 }, () => ({
      score: point.score,
      positive: point.positive,
    })),
  );

describe('confusionAt and rates', () => {
  it('flags a point when score >= threshold', () => {
    expect(confusionAt(textbook, 0.4)).toEqual({ tp: 1, fp: 1, tn: 1, fn: 1 });
    expect(confusionAt(textbook, 0.35)).toEqual({ tp: 2, fp: 1, tn: 1, fn: 0 });
    expect(confusionAt(textbook, 0)).toEqual({ tp: 2, fp: 2, tn: 0, fn: 0 });
    expect(confusionAt(textbook, 1)).toEqual({ tp: 0, fp: 0, tn: 2, fn: 2 });
    expect(confusionAt([], 0.5)).toEqual({ tp: 0, fp: 0, tn: 0, fn: 0 });
  });

  it('computes every rate for an imbalanced table (8 caught, 2 false alarms, 2 missed, 88 cleared)', () => {
    const weighted: BinaryPoint[] = [
      { score: 0.9, positive: true, weight: 8 },
      { score: 0.1, positive: true, weight: 2 },
      { score: 0.9, positive: false, weight: 2 },
      { score: 0.1, positive: false, weight: 88 },
    ];
    const confusion = confusionAt(weighted, 0.5);
    expect(confusion).toEqual({ tp: 8, fp: 2, tn: 88, fn: 2 });
    const result = rates(confusion);
    expect(result.tpr).toBeCloseTo(0.8, 12);
    expect(result.recall).toBe(result.tpr);
    expect(result.fnr).toBeCloseTo(0.2, 12);
    expect(result.fpr).toBeCloseTo(2 / 90, 12);
    expect(result.tnr).toBeCloseTo(88 / 90, 12);
    expect(result.precision).toBeCloseTo(0.8, 12);
    expect(result.npv).toBeCloseTo(88 / 90, 12);
    expect(result.accuracy).toBeCloseTo(0.96, 12);
    expect(result.f1).toBeCloseTo(0.8, 12);
    expect(result.prevalence).toBeCloseTo(0.1, 12);
    expect(result.flaggedRate).toBeCloseTo(0.1, 12);
    expect(result.balancedAccuracy).toBeCloseTo((0.8 + 88 / 90) / 2, 12);
    expect(result.youden).toBeCloseTo(0.8 - 2 / 90, 12);
    expect(result.mcc).toBeCloseTo(7 / 9, 12);
  });

  it('returns null, never NaN, when a denominator is empty', () => {
    const empty = rates({ tp: 0, fp: 0, tn: 0, fn: 0 });
    expect(Object.values(empty).every((value) => value === null)).toBe(true);
    const nothingFlagged = rates({ tp: 0, fp: 0, tn: 5, fn: 5 });
    expect(nothingFlagged.precision).toBeNull();
    expect(nothingFlagged.f1).toBe(0);
    expect(nothingFlagged.tpr).toBe(0);
    expect(nothingFlagged.npv).toBe(0.5);
    const noNegatives = rates({ tp: 3, fp: 0, tn: 0, fn: 1 });
    expect(noNegatives.fpr).toBeNull();
    expect(noNegatives.youden).toBeNull();
    expect(noNegatives.mcc).toBeNull();
  });

  it('computes F-beta from the confusion table', () => {
    const confusion = { tp: 6, fp: 4, tn: 88, fn: 2 };
    expect(fbeta(confusion, 1)).toBeCloseTo(12 / 18, 12);
    expect(fbeta(confusion, 2)).toBeCloseTo(30 / 42, 12);
    expect(fbeta(confusion, 0.5)).toBeCloseTo(7.5 / 12, 12);
    expect(fbeta({ tp: 0, fp: 0, tn: 5, fn: 0 }, 1)).toBeNull();
    expect(fbeta(confusion, Number.NaN)).toBeNull();
  });
});

describe('AUC and average precision', () => {
  it('matches the known values for the textbook example', () => {
    expect(auc(textbook)).toBeCloseTo(0.75, 12);
    expect(averagePrecision(textbook)).toBeCloseTo(5 / 6, 12);
  });

  it('matches hand-computed values for a ranked list', () => {
    expect(auc(ranked)).toBeCloseTo(20 / 21, 12);
    expect(averagePrecision(ranked)).toBeCloseTo(1 / 3 + 1 / 3 + 0.25, 12);
  });

  it('counts tied pairs as half and treats a tie group as one step', () => {
    const tied = points([0.5, 0.5, 0.5, 0.5], [1, 1, 0, 0]);
    expect(auc(tied)).toBe(0.5);
    expect(averagePrecision(tied)).toBe(0.5);
    const partlyTied = points([0.8, 0.5, 0.5, 0.2], [1, 1, 0, 0]);
    expect(auc(partlyTied)).toBeCloseTo(0.875, 12);
  });

  it('does not depend on the order of the input', () => {
    const shuffled = [...ranked].reverse();
    expect(auc(shuffled)).toBe(auc(ranked));
    expect(averagePrecision(shuffled)).toBe(averagePrecision(ranked));
  });

  it('is 1 for a perfect ranking and 0 for a reversed one', () => {
    expect(auc(points([0.9, 0.8, 0.2, 0.1], [1, 1, 0, 0]))).toBe(1);
    expect(auc(points([0.9, 0.8, 0.2, 0.1], [0, 0, 1, 1]))).toBe(0);
    expect(averagePrecision(points([0.9, 0.8, 0.2, 0.1], [1, 1, 0, 0]))).toBe(1);
  });

  it('returns null without both classes', () => {
    expect(auc([])).toBeNull();
    expect(averagePrecision([])).toBeNull();
    expect(auc(points([0.2, 0.9], [1, 1]))).toBeNull();
    expect(averagePrecision(points([0.2, 0.9], [0, 0]))).toBeNull();
  });
});

describe('ROC and PR curves', () => {
  it('has one vertex per distinct score, starting at the origin', () => {
    expect(rocCurve(textbook)).toEqual([
      { fpr: 0, tpr: 0, threshold: null },
      { fpr: 0, tpr: 0.5, threshold: 0.8 },
      { fpr: 0.5, tpr: 0.5, threshold: 0.4 },
      { fpr: 0.5, tpr: 1, threshold: 0.35 },
      { fpr: 1, tpr: 1, threshold: 0.1 },
    ]);
  });

  it('starts the PR curve at recall 0 and precision 1', () => {
    const curve = prCurve(textbook);
    expect(curve[0]).toEqual({ recall: 0, precision: 1, threshold: null });
    expect(curve).toHaveLength(5);
    expect(curve[3]?.recall).toBe(1);
    expect(curve[3]?.precision).toBeCloseTo(2 / 3, 12);
    expect(curve[4]).toEqual({ recall: 1, precision: 0.5, threshold: 0.1 });
  });

  it('merges tied scores into a single step', () => {
    const tied = points([0.5, 0.5, 0.5, 0.5], [1, 1, 0, 0]);
    expect(rocCurve(tied)).toEqual([
      { fpr: 0, tpr: 0, threshold: null },
      { fpr: 1, tpr: 1, threshold: 0.5 },
    ]);
    expect(prCurve(tied)).toEqual([
      { recall: 0, precision: 1, threshold: null },
      { recall: 1, precision: 0.5, threshold: 0.5 },
    ]);
  });

  it('subsamples evenly and keeps the first and last vertex', () => {
    const many = points(
      Array.from({ length: 50 }, (_, i) => (i + 1) / 51),
      Array.from({ length: 50 }, (_, i) => (i % 3 === 0 ? 1 : 0)),
    );
    const full = rocCurve(many);
    const capped = rocCurve(many, { maxPoints: 10 });
    expect(full).toHaveLength(51);
    expect(capped).toHaveLength(10);
    expect(capped[0]).toEqual(full[0]);
    expect(capped[9]).toEqual(full[50]);
  });

  it('is empty without both classes', () => {
    expect(rocCurve([])).toEqual([]);
    expect(prCurve(points([0.1, 0.2], [1, 1]))).toEqual([]);
    expect(rocCurve(points([0.1, 0.2], [0, 0]))).toEqual([]);
  });
});

describe('thresholdSweep', () => {
  it('defaults to every distinct score plus 0 and 1, ascending', () => {
    const sweep = thresholdSweep(textbook);
    expect(sweep.map((row) => row.threshold)).toEqual([0, 0.1, 0.35, 0.4, 0.8, 1]);
    const at = (threshold: number) => sweep.find((row) => row.threshold === threshold);
    expect(at(0)).toMatchObject({ tp: 2, fp: 2, tn: 0, fn: 0 });
    expect(at(0.35)).toMatchObject({ tp: 2, fp: 1, tn: 1, fn: 0 });
    expect(at(0.4)).toMatchObject({ tp: 1, fp: 1, tn: 1, fn: 1, precision: 0.5, tpr: 0.5 });
    expect(at(0.8)).toMatchObject({ tp: 1, fp: 0, tn: 2, fn: 1, precision: 1 });
    expect(at(1)).toMatchObject({ tp: 0, fp: 0, tn: 2, fn: 2, precision: null });
  });

  it('caps the default thresholds and keeps the extremes', () => {
    const many = points(
      Array.from({ length: 30 }, (_, i) => (i + 1) / 31),
      Array.from({ length: 30 }, (_, i) => i % 2),
    );
    const sweep = thresholdSweep(many, { maxPoints: 5 });
    expect(sweep).toHaveLength(5);
    expect(sweep[0]?.threshold).toBe(0);
    expect(sweep[4]?.threshold).toBe(1);
    const thresholds = sweep.map((row) => row.threshold);
    expect([...thresholds].sort((a, b) => a - b)).toEqual(thresholds);
  });

  it('keeps explicit thresholds in the given order and drops non-finite ones', () => {
    expect(thresholdSweep(textbook, [0.5, 0.2, Number.NaN]).map((row) => row.threshold)).toEqual([
      0.5, 0.2,
    ]);
    expect(
      thresholdSweep(textbook, { thresholds: [0.9, 0.1] }).map((row) => row.threshold),
    ).toEqual([0.9, 0.1]);
  });

  it('is empty for empty input', () => {
    expect(thresholdSweep([])).toEqual([]);
  });
});

describe('bestThresholdBy', () => {
  it('maximises F1 over the distinct scores', () => {
    const best = bestThresholdBy(textbook, 'f1');
    expect(best?.threshold).toBe(0.35);
    expect(best?.value).toBeCloseTo(0.8, 12);
    expect(best?.metrics).toMatchObject({ tp: 2, fp: 1, fn: 0, tn: 1 });
    expect(bestThresholdBy(textbook)?.threshold).toBe(0.35);
  });

  it('keeps the higher threshold when two thresholds tie', () => {
    const best = bestThresholdBy(textbook, 'youden');
    expect(best?.threshold).toBe(0.8);
    expect(best?.value).toBeCloseTo(0.5, 12);
  });

  it('accepts a custom criterion and skips candidates it rejects', () => {
    const cheapest = bestThresholdBy(textbook, (metrics) => -(10 * metrics.fn + metrics.fp));
    expect(cheapest?.threshold).toBe(0.35);
    expect(cheapest?.value).toBe(-1);
    expect(bestThresholdBy(textbook, () => null)).toBeNull();
    const onlyHigh = bestThresholdBy(textbook, (metrics) =>
      metrics.threshold >= 0.8 ? metrics.tp : null,
    );
    expect(onlyHigh?.threshold).toBe(0.8);
  });

  it('returns null without both classes', () => {
    expect(bestThresholdBy([])).toBeNull();
    expect(bestThresholdBy(points([0.1, 0.9], [1, 1]))).toBeNull();
  });
});

describe('gains and review capacity', () => {
  it('builds the cumulative gains curve from the highest score down', () => {
    expect(gainsCurve(textbook)).toEqual([
      { reviewed: 0, found: 0, threshold: null },
      { reviewed: 0.25, found: 0.5, threshold: 0.8 },
      { reviewed: 0.5, found: 0.5, threshold: 0.4 },
      { reviewed: 0.75, found: 1, threshold: 0.35 },
      { reviewed: 1, found: 1, threshold: 0.1 },
    ]);
    expect(gainsCurve(textbook, { maxPoints: 3 }).map((vertex) => vertex.reviewed)).toEqual([
      0, 0.5, 1,
    ]);
  });

  it('finds the share of positives in the top slice of the ranking', () => {
    expect(recallAtReviewRate(ranked, 0.1)).toBeCloseTo(1 / 3, 12);
    expect(recallAtReviewRate(ranked, 0.2)).toBeCloseTo(2 / 3, 12);
    expect(recallAtReviewRate(ranked, 0.4)).toBeCloseTo(1, 12);
    expect(precisionAtReviewRate(ranked, 0.2)).toBe(1);
    expect(precisionAtReviewRate(ranked, 0.4)).toBeCloseTo(0.75, 12);
    expect(lift(ranked, 0.4)).toBeCloseTo(2.5, 12);
    expect(lift(ranked, 1)).toBeCloseTo(1, 12);
    expect(recallAtReviewRate(ranked, 1)).toBe(1);
    expect(precisionAtReviewRate(ranked, 1)).toBeCloseTo(0.3, 12);
  });

  it('clamps the rate and returns null where nothing is reviewed', () => {
    expect(recallAtReviewRate(ranked, 0)).toBe(0);
    expect(precisionAtReviewRate(ranked, 0)).toBeNull();
    expect(lift(ranked, 0)).toBeNull();
    expect(recallAtReviewRate(ranked, 7)).toBe(1);
    expect(recallAtReviewRate(ranked, -1)).toBe(0);
    expect(recallAtReviewRate(ranked, Number.NaN)).toBeNull();
    expect(precisionAtReviewRate(ranked, Number.NaN)).toBeNull();
    expect(lift(ranked, Number.NaN)).toBeNull();
  });

  it('splits a tie group that straddles the cut-off proportionally, whatever the input order', () => {
    const tied = points([0.9, 0.5, 0.5, 0.5, 0.5, 0.1], [1, 1, 0, 0, 0, 0]);
    for (const input of [tied, [...tied].reverse()]) {
      expect(recallAtReviewRate(input, 0.5)).toBeCloseTo(0.75, 12);
      expect(precisionAtReviewRate(input, 0.5)).toBeCloseTo(0.5, 12);
    }
    const allTied = points([0.5, 0.5, 0.5, 0.5], [1, 1, 0, 0]);
    expect(recallAtReviewRate(allTied, 0.5)).toBeCloseTo(0.5, 12);
    expect(lift(allTied, 0.5)).toBeCloseTo(1, 12);
  });

  it('handles single-class input', () => {
    const onlyPositives = points([0.2, 0.4, 0.6, 0.8], [1, 1, 1, 1]);
    expect(gainsCurve(onlyPositives)).toHaveLength(5);
    expect(recallAtReviewRate(onlyPositives, 0.5)).toBeCloseTo(0.5, 12);
    expect(precisionAtReviewRate(onlyPositives, 0.5)).toBe(1);
    const onlyNegatives = points([0.2, 0.4], [0, 0]);
    expect(gainsCurve(onlyNegatives)).toEqual([]);
    expect(recallAtReviewRate(onlyNegatives, 0.5)).toBeNull();
    expect(lift(onlyNegatives, 0.5)).toBeNull();
    expect(precisionAtReviewRate(onlyNegatives, 0.5)).toBe(0);
  });

  it('returns null or empty for empty input', () => {
    expect(gainsCurve([])).toEqual([]);
    expect(recallAtReviewRate([], 0.5)).toBeNull();
    expect(precisionAtReviewRate([], 0.5)).toBeNull();
    expect(lift([], 0.5)).toBeNull();
  });
});

describe('weights and input hygiene', () => {
  const weighted = points([0.2, 0.4, 0.6, 0.8, 0.4], [0, 1, 0, 1, 1], [2, 3, 1, 2, 1]);
  const copies = duplicate(weighted);

  it('treats a weight as a repeat count', () => {
    expect(copies).toHaveLength(9);
    expect(auc(weighted)).toBeCloseTo(auc(copies) ?? Number.NaN, 12);
    expect(averagePrecision(weighted)).toBeCloseTo(averagePrecision(copies) ?? Number.NaN, 12);
    expect(confusionAt(weighted, 0.4)).toEqual(confusionAt(copies, 0.4));
    expect(rocCurve(weighted)).toEqual(rocCurve(copies));
    expect(prCurve(weighted)).toEqual(prCurve(copies));
    expect(gainsCurve(weighted)).toEqual(gainsCurve(copies));
    expect(thresholdSweep(weighted)).toEqual(thresholdSweep(copies));
    expect(bestThresholdBy(weighted, 'f1')).toEqual(bestThresholdBy(copies, 'f1'));
    for (const rate of [0.1, 0.3, 0.5, 0.9]) {
      expect(recallAtReviewRate(weighted, rate)).toBeCloseTo(
        recallAtReviewRate(copies, rate) ?? Number.NaN,
        12,
      );
      expect(precisionAtReviewRate(weighted, rate)).toBeCloseTo(
        precisionAtReviewRate(copies, rate) ?? Number.NaN,
        12,
      );
    }
  });

  it('ignores points with a non-finite score or a weight that is not a positive number', () => {
    const noisy: BinaryPoint[] = [
      { score: Number.NaN, positive: true },
      { score: Number.POSITIVE_INFINITY, positive: false },
      { score: 0.5, positive: true, weight: 0 },
      { score: 0.5, positive: true, weight: -1 },
      { score: 0.5, positive: true, weight: Number.NaN },
      { score: 0.7, positive: true },
      { score: 0.3, positive: false },
    ];
    expect(confusionAt(noisy, 0.5)).toEqual({ tp: 1, fp: 0, tn: 1, fn: 0 });
    expect(auc(noisy)).toBe(1);
  });

  it('never mutates its input', () => {
    const frozen = Object.freeze(textbook.map((point) => Object.freeze({ ...point })));
    const snapshot = JSON.parse(JSON.stringify(frozen)) as unknown;
    confusionAt(frozen, 0.5);
    auc(frozen);
    averagePrecision(frozen);
    rocCurve(frozen);
    prCurve(frozen);
    gainsCurve(frozen);
    thresholdSweep(frozen);
    bestThresholdBy(frozen, 'f1');
    recallAtReviewRate(frozen, 0.5);
    precisionAtReviewRate(frozen, 0.5);
    lift(frozen, 0.5);
    expect(JSON.parse(JSON.stringify(frozen))).toEqual(snapshot);
  });
});
