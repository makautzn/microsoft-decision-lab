import { describe, expect, it } from 'vitest';
import {
  auc,
  averagePrecision,
  capacityPolicy,
  confusionAt,
  costCurve,
  evaluatePolicy,
  optimizeBands,
  reweightPoints,
  reweightToPrevalence,
  type BinaryPoint,
  type PolicyCosts,
} from '@shared/metrics';

/** Six orders: fraud at 0.95, 0.70 and 0.30; legitimate at 0.85, 0.55 and 0.10. */
const orders: BinaryPoint[] = [
  { score: 0.95, positive: true },
  { score: 0.85, positive: false },
  { score: 0.7, positive: true },
  { score: 0.55, positive: false },
  { score: 0.3, positive: true },
  { score: 0.1, positive: false },
];

const costs: PolicyCosts = { missedFraud: 100, reviewCase: 5, falseHold: 20 };

describe('evaluatePolicy', () => {
  it('prices the bands by hand', () => {
    const outcome = evaluatePolicy(orders, { reviewFrom: 0.5, holdFrom: 0.9 }, costs);
    expect(outcome).not.toBeNull();
    if (!outcome) return;
    expect(outcome.bands.hold).toEqual({ count: 1, positives: 1, negatives: 0 });
    expect(outcome.bands.review).toEqual({ count: 3, positives: 1, negatives: 2 });
    expect(outcome.bands.approve).toEqual({ count: 2, positives: 1, negatives: 1 });
    expect(outcome.shares.approve).toBeCloseTo(2 / 6, 12);
    expect(outcome.shares.review).toBeCloseTo(3 / 6, 12);
    expect(outcome.shares.hold).toBeCloseTo(1 / 6, 12);
    expect(outcome.fraudCaught).toBe(2);
    expect(outcome.fraudMissed).toBe(1);
    expect(outcome.recall).toBeCloseTo(2 / 3, 12);
    expect(outcome.falseHolds).toBe(0);
    expect(outcome.falseHoldRate).toBe(0);
    expect(outcome.reviewPrecision).toBeCloseTo(1 / 3, 12);
    expect(outcome.holdPrecision).toBe(1);
    expect(outcome.cost).toMatchObject({ missedFraud: 100, review: 15, falseHold: 0, total: 115 });
    expect(outcome.cost.perCase).toBeCloseTo(115 / 6, 12);
  });

  it('counts a hold of a legitimate order as a false hold', () => {
    const outcome = evaluatePolicy(orders, { reviewFrom: 0.2, holdFrom: 0.6 }, costs);
    expect(outcome?.bands.hold).toEqual({ count: 3, positives: 2, negatives: 1 });
    expect(outcome?.falseHolds).toBe(1);
    expect(outcome?.falseHoldRate).toBeCloseTo(1 / 3, 12);
    expect(outcome?.cost).toMatchObject({ missedFraud: 0, review: 10, falseHold: 20, total: 30 });
  });

  it('lets reviewers miss some of the fraud they see', () => {
    const outcome = evaluatePolicy(
      orders,
      { reviewFrom: 0.5, holdFrom: 0.9 },
      { ...costs, reviewerRecall: 0.5 },
    );
    expect(outcome?.fraudCaught).toBeCloseTo(1.5, 12);
    expect(outcome?.fraudMissed).toBeCloseTo(1.5, 12);
    expect(outcome?.cost.total).toBeCloseTo(150 + 15, 12);
  });

  it('treats negative or non-finite costs as zero', () => {
    const outcome = evaluatePolicy(
      orders,
      { reviewFrom: 0.2, holdFrom: 0.6 },
      { missedFraud: -5, reviewCase: Number.NaN, falseHold: 20 },
    );
    expect(outcome?.cost).toMatchObject({ missedFraud: 0, review: 0, falseHold: 20, total: 20 });
  });

  it('has an empty review band when reviewFrom >= holdFrom and no hold band above 1', () => {
    const noReview = evaluatePolicy(orders, { reviewFrom: 0.6, holdFrom: 0.5 }, costs);
    expect(noReview?.bands.review.count).toBe(0);
    expect(noReview?.bands.hold.count).toBe(4);
    const noHold = evaluatePolicy(orders, { reviewFrom: 0.5, holdFrom: 1.01 }, costs);
    expect(noHold?.bands.hold.count).toBe(0);
    expect(noHold?.bands.review.count).toBe(4);
  });

  it('prices the policy as if fraud made up a given share of the volume', () => {
    const outcome = evaluatePolicy(orders, { reviewFrom: 0.5, holdFrom: 0.9 }, costs, {
      baseRate: 0.25,
    });
    expect(outcome?.total).toBeCloseTo(6, 12);
    expect(outcome?.positives).toBeCloseTo(1.5, 12);
    expect(outcome?.cost.missedFraud).toBeCloseTo(50, 12);
    expect(outcome?.cost.review).toBeCloseTo(17.5, 12);
    expect(outcome?.cost.total).toBeCloseTo(67.5, 12);
    expect(outcome?.cost.perCase).toBeCloseTo(11.25, 12);
  });

  it('matches the unweighted result at the sample base rate', () => {
    const policy = { reviewFrom: 0.5, holdFrom: 0.9 };
    const plain = evaluatePolicy(orders, policy, costs);
    const sameRate = evaluatePolicy(orders, policy, costs, { baseRate: 0.5 });
    expect(sameRate?.cost.total).toBeCloseTo(plain?.cost.total ?? Number.NaN, 12);
  });

  it('treats a weight as a repeat count', () => {
    const weighted: BinaryPoint[] = [
      { score: 0.9, positive: true, weight: 3 },
      { score: 0.6, positive: false, weight: 2 },
      { score: 0.2, positive: true, weight: 1 },
    ];
    const repeated: BinaryPoint[] = [
      ...Array.from({ length: 3 }, () => ({ score: 0.9, positive: true })),
      ...Array.from({ length: 2 }, () => ({ score: 0.6, positive: false })),
      { score: 0.2, positive: true },
    ];
    const policy = { reviewFrom: 0.5, holdFrom: 0.95 };
    expect(evaluatePolicy(weighted, policy, costs)).toEqual(
      evaluatePolicy(repeated, policy, costs),
    );
  });

  it('returns null for empty input or an impossible re-weighting', () => {
    const policy = { reviewFrom: 0.5, holdFrom: 0.9 };
    expect(evaluatePolicy([], policy, costs)).toBeNull();
    expect(evaluatePolicy(orders, policy, costs, { baseRate: 0 })).toBeNull();
    expect(evaluatePolicy(orders, policy, costs, { baseRate: 1 })).toBeNull();
    expect(
      evaluatePolicy(
        orders.filter((point) => point.positive),
        policy,
        costs,
        { baseRate: 0.1 },
      ),
    ).toBeNull();
  });

  it('reports null ratios when a class or a band is empty', () => {
    const onlyLegit = evaluatePolicy(
      [{ score: 0.2, positive: false }],
      { reviewFrom: 0.5, holdFrom: 0.9 },
      costs,
    );
    expect(onlyLegit?.recall).toBeNull();
    expect(onlyLegit?.reviewPrecision).toBeNull();
    expect(onlyLegit?.holdPrecision).toBeNull();
    expect(onlyLegit?.falseHoldRate).toBe(0);
  });
});

describe('costCurve', () => {
  it('prices every threshold and picks the cheapest, lowest threshold on a tie', () => {
    const curve = costCurve(orders, costs, 10);
    expect(curve?.points).toHaveLength(11);
    const at = (threshold: number) =>
      curve?.points.find((point) => Math.abs(point.threshold - threshold) < 1e-12);
    expect(at(0)?.cost).toBe(30);
    expect(at(0.2)?.cost).toBe(25);
    expect(at(0.3)?.cost).toBe(25);
    expect(at(0.4)?.cost).toBe(120);
    expect(at(0.9)?.cost).toBe(205);
    expect(at(1)?.cost).toBe(300);
    expect(curve?.best.threshold).toBeCloseTo(0.2, 12);
    expect(curve?.best).toMatchObject({ cost: 25, fraudCaught: 3, fraudMissed: 0, falseAlarms: 2 });
    expect(curve?.best.flaggedShare).toBeCloseTo(5 / 6, 12);
    expect(curve?.best.costPerCase).toBeCloseTo(25 / 6, 12);
  });

  it('can hold the flagged cases instead of reviewing them', () => {
    const curve = costCurve(orders, costs, 10, { action: 'hold' });
    expect(curve?.best.threshold).toBeCloseTo(0.2, 12);
    expect(curve?.best.cost).toBe(40);
    expect(curve?.best.falseAlarms).toBe(2);
  });

  it('defaults to 100 steps and returns null for empty input', () => {
    expect(costCurve(orders, costs)?.points).toHaveLength(101);
    expect(costCurve([], costs)).toBeNull();
  });
});

describe('optimizeBands', () => {
  it('finds the cheapest bands on an explicit grid', () => {
    const best = optimizeBands(orders, costs, { grid: [0.2, 0.9, 1.01] });
    expect(best?.policy).toEqual({ reviewFrom: 0.2, holdFrom: 0.9 });
    expect(best?.outcome.cost.total).toBe(20);
    expect(best?.evaluated).toBe(6);
  });

  it('agrees with evaluatePolicy at the bands it returns', () => {
    const best = optimizeBands(orders, costs);
    expect(best).not.toBeNull();
    if (!best) return;
    expect(best.outcome.cost.total).toBeCloseTo(20, 9);
    expect(best.policy.reviewFrom).toBeGreaterThan(0.1);
    expect(best.policy.reviewFrom).toBeLessThanOrEqual(0.3);
    expect(best.policy.holdFrom).toBeGreaterThan(0.85);
    expect(best.policy.holdFrom).toBeLessThanOrEqual(0.95);
    const direct = evaluatePolicy(orders, best.policy, costs);
    expect(direct?.cost.total).toBeCloseTo(best.outcome.cost.total, 12);
  });

  it('is never beaten by a single threshold on the same grid', () => {
    const best = optimizeBands(orders, costs, { grid: 10 });
    const single = costCurve(orders, costs, 10);
    expect(best && single && best.outcome.cost.total <= single.best.cost + 1e-9).toBe(true);
  });

  it('breaks ties towards the lowest reviewFrom, then the highest holdFrom', () => {
    const best = optimizeBands(orders, costs, { grid: 5 });
    expect(best?.outcome.cost.total).toBe(25);
    expect(best?.policy.reviewFrom).toBeCloseTo(0.2, 12);
    expect(best?.policy.holdFrom).toBeCloseTo(1.2, 12);
  });

  it('keeps a minimum gap between the two cut-offs', () => {
    const wide = optimizeBands(orders, costs, { grid: [0.2, 0.9, 1.01], minGap: 0.75 });
    expect(wide?.policy).toEqual({ reviewFrom: 0.2, holdFrom: 1.01 });
    expect(wide?.outcome.cost.total).toBe(25);
    expect(optimizeBands(orders, costs, { grid: [0.2, 0.9, 1.01], minGap: 0.9 })).toBeNull();
  });

  it('is deterministic and does not mutate its input', () => {
    const frozen = Object.freeze(orders.map((point) => Object.freeze({ ...point })));
    expect(optimizeBands(frozen, costs)).toEqual(optimizeBands(orders, costs));
  });

  it('returns null for empty input or an empty grid', () => {
    expect(optimizeBands([], costs)).toBeNull();
    expect(optimizeBands(orders, costs, { grid: [] })).toBeNull();
  });
});

describe('capacityPolicy', () => {
  it('reviews the best-scoring share of the volume', () => {
    const outcome = capacityPolicy(orders, 0.5);
    expect(outcome?.bands.review).toEqual({ count: 3, positives: 2, negatives: 1 });
    expect(outcome?.bands.approve).toEqual({ count: 3, positives: 1, negatives: 2 });
    expect(outcome?.bands.hold.count).toBe(0);
    expect(outcome?.recall).toBeCloseTo(2 / 3, 12);
    expect(outcome?.reviewFrom).toBe(0.7);
    expect(outcome?.holdFrom).toBeNull();
    expect(outcome?.reviewShare).toBe(0.5);
  });

  it('holds the very top and reviews the next best share of the total volume', () => {
    const outcome = capacityPolicy(orders, 0.5, { holdFrom: 0.9 });
    expect(outcome?.bands.hold).toEqual({ count: 1, positives: 1, negatives: 0 });
    expect(outcome?.bands.review).toEqual({ count: 3, positives: 1, negatives: 2 });
    expect(outcome?.bands.approve).toEqual({ count: 2, positives: 1, negatives: 1 });
    expect(outcome?.recall).toBeCloseTo(2 / 3, 12);
    expect(outcome?.reviewFrom).toBe(0.55);
    expect(outcome?.holdFrom).toBe(0.9);
  });

  it('splits a tie group that straddles the capacity limit, whatever the input order', () => {
    const tied: BinaryPoint[] = [
      { score: 0.9, positive: true },
      { score: 0.5, positive: true },
      { score: 0.5, positive: false },
      { score: 0.5, positive: false },
      { score: 0.5, positive: false },
      { score: 0.1, positive: false },
    ];
    for (const input of [tied, [...tied].reverse()]) {
      const outcome = capacityPolicy(input, 0.5);
      expect(outcome?.bands.review.count).toBeCloseTo(3, 12);
      expect(outcome?.bands.review.positives).toBeCloseTo(1.5, 12);
      expect(outcome?.bands.approve.count).toBeCloseTo(3, 12);
      expect(outcome?.recall).toBeCloseTo(0.75, 12);
    }
  });

  it('clamps the share and returns null for NaN or empty input', () => {
    expect(capacityPolicy(orders, 0)?.recall).toBe(0);
    expect(capacityPolicy(orders, 0)?.reviewFrom).toBeNull();
    expect(capacityPolicy(orders, 1)?.recall).toBe(1);
    const over = capacityPolicy(orders, 3);
    expect(over?.reviewShare).toBe(1);
    expect(over?.recall).toBe(1);
    expect(capacityPolicy(orders, Number.NaN)).toBeNull();
    expect(capacityPolicy([], 0.5)).toBeNull();
  });

  it('applies the reviewer recall', () => {
    const outcome = capacityPolicy(orders, 0.5, { reviewerRecall: 0.5 });
    expect(outcome?.fraudCaught).toBeCloseTo(1, 12);
    expect(outcome?.recall).toBeCloseTo(1 / 3, 12);
  });
});

describe('reweightToPrevalence', () => {
  it('shows how precision collapses at a low base rate', () => {
    const scenario = reweightToPrevalence({ tpr: 0.8, fpr: 0.1 }, 0.01);
    expect(scenario).not.toBeNull();
    if (!scenario) return;
    expect(scenario.volume).toBe(1_000_000);
    expect(scenario.tp).toBeCloseTo(8000, 6);
    expect(scenario.fn).toBeCloseTo(2000, 6);
    expect(scenario.fp).toBeCloseTo(99_000, 6);
    expect(scenario.tn).toBeCloseTo(891_000, 6);
    expect(scenario.ppv).toBeCloseTo(8000 / 107_000, 12);
    expect(scenario.ppv).toBeCloseTo(0.0748, 4);
    expect(scenario.npv).toBeCloseTo(891_000 / 893_000, 12);
    expect(scenario.flaggedShare).toBeCloseTo(0.107, 12);
    expect(scenario.falseAlarmsPerCatch).toBeCloseTo(12.375, 12);
    expect(scenario.alertsPerTenThousand).toBeCloseTo(1070, 6);
  });

  it('scales with the volume', () => {
    const scenario = reweightToPrevalence({ tpr: 0.5, fpr: 0.02 }, 0.1, 10_000);
    expect(scenario?.tp).toBeCloseTo(500, 9);
    expect(scenario?.fp).toBeCloseTo(180, 9);
    expect(scenario?.alertsPerTenThousand).toBeCloseTo(680, 9);
  });

  it('has no precision when nothing is flagged and no ratio when nothing is caught', () => {
    const silent = reweightToPrevalence({ tpr: 0, fpr: 0 }, 0.05);
    expect(silent?.ppv).toBeNull();
    expect(silent?.falseAlarmsPerCatch).toBeNull();
    expect(silent?.flaggedShare).toBe(0);
    const noisy = reweightToPrevalence({ tpr: 0, fpr: 0.1 }, 0.05);
    expect(noisy?.ppv).toBe(0);
    expect(noisy?.falseAlarmsPerCatch).toBeNull();
  });

  it('returns null for impossible inputs', () => {
    expect(reweightToPrevalence({ tpr: null, fpr: 0.1 }, 0.01)).toBeNull();
    expect(reweightToPrevalence({ tpr: 0.8, fpr: null }, 0.01)).toBeNull();
    expect(reweightToPrevalence({ tpr: 1.2, fpr: 0.1 }, 0.01)).toBeNull();
    expect(reweightToPrevalence({ tpr: 0.8, fpr: -0.1 }, 0.01)).toBeNull();
    expect(reweightToPrevalence({ tpr: 0.8, fpr: 0.1 }, 0)).toBeNull();
    expect(reweightToPrevalence({ tpr: 0.8, fpr: 0.1 }, 1)).toBeNull();
    expect(reweightToPrevalence({ tpr: 0.8, fpr: 0.1 }, Number.NaN)).toBeNull();
    expect(reweightToPrevalence({ tpr: 0.8, fpr: 0.1 }, 0.01, 0)).toBeNull();
  });
});

describe('reweightPoints', () => {
  const sample: BinaryPoint[] = [
    ...Array.from({ length: 8 }, () => ({ score: 0.9, positive: true })),
    ...Array.from({ length: 2 }, () => ({ score: 0.1, positive: true })),
    ...Array.from({ length: 10 }, () => ({ score: 0.9, positive: false })),
    ...Array.from({ length: 80 }, () => ({ score: 0.1, positive: false })),
  ];

  it('gives precision at the new base rate while tpr, fpr and AUC stay put', () => {
    const lowRate = reweightPoints(sample, 0.01);
    const before = confusionAt(sample, 0.5);
    const after = confusionAt(lowRate, 0.5);
    const tpr = after.tp / (after.tp + after.fn);
    const fpr = after.fp / (after.fp + after.tn);
    expect(tpr).toBeCloseTo(before.tp / (before.tp + before.fn), 12);
    expect(fpr).toBeCloseTo(before.fp / (before.fp + before.tn), 12);
    expect(after.tp / (after.tp + after.fp)).toBeCloseTo(0.008 / (0.008 + (10 / 90) * 0.99), 12);
    expect(auc(lowRate)).toBeCloseTo(auc(sample) ?? Number.NaN, 12);
    expect((after.tp + after.fn) / 100).toBeCloseTo(0.01, 12);
  });

  it('keeps the total weight and makes average precision fall at a lower base rate', () => {
    const lowRate = reweightPoints(sample, 0.01);
    const total = lowRate.reduce((sum, point) => sum + (point.weight ?? 0), 0);
    expect(total).toBeCloseTo(100, 9);
    expect(averagePrecision(lowRate) ?? 1).toBeLessThan(averagePrecision(sample) ?? 0);
    const highRate = reweightPoints(sample, 0.5);
    expect(averagePrecision(highRate) ?? 0).toBeGreaterThan(averagePrecision(sample) ?? 1);
  });

  it('multiplies existing weights and never mutates the input', () => {
    const weighted: BinaryPoint[] = [
      { score: 0.9, positive: true, weight: 2 },
      { score: 0.1, positive: false, weight: 6 },
    ];
    const frozen = Object.freeze(weighted.map((point) => Object.freeze({ ...point })));
    const result = reweightPoints(frozen, 0.5);
    expect(result.map((point) => point.weight)).toEqual([4, 4]);
    expect(frozen.map((point) => point.weight)).toEqual([2, 6]);
  });

  it('returns an empty list when the base rate is invalid or only one class is present', () => {
    expect(reweightPoints(sample, 0)).toEqual([]);
    expect(reweightPoints(sample, 1)).toEqual([]);
    expect(reweightPoints(sample, Number.NaN)).toEqual([]);
    expect(
      reweightPoints(
        sample.filter((point) => point.positive),
        0.1,
      ),
    ).toEqual([]);
    expect(reweightPoints([], 0.1)).toEqual([]);
  });
});
