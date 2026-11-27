import { describe, expect, it } from 'vitest';
import { brierScore, ece, logLoss, mce, reliabilityBins, type BinaryPoint } from '@shared/metrics';

const hand: BinaryPoint[] = [
  { score: 0.9, positive: true },
  { score: 0.8, positive: true },
  { score: 0.3, positive: false },
  { score: 0.6, positive: false },
];

const repeat = (count: number, point: BinaryPoint): BinaryPoint[] =>
  Array.from({ length: count }, () => ({ ...point }));

describe('reliabilityBins', () => {
  it('bins uniformly on 0..1 and omits empty bins', () => {
    const bins = reliabilityBins(hand);
    expect(bins.map((bin) => [bin.lower, bin.upper, bin.count])).toEqual([
      [0.3, 0.4, 1],
      [0.6, 0.7, 1],
      [0.8, 0.9, 1],
      [0.9, 1, 1],
    ]);
    expect(bins.map((bin) => bin.observedRate)).toEqual([0, 0, 1, 1]);
    expect(bins.map((bin) => bin.meanScore)).toEqual([0.3, 0.6, 0.8, 0.9]);
  });

  it('puts a score of exactly 1 in the last bin and clamps out-of-range scores', () => {
    const bins = reliabilityBins([
      { score: 1, positive: true },
      { score: 1.4, positive: true },
      { score: -0.2, positive: false },
    ]);
    expect(bins).toHaveLength(2);
    expect(bins[0]).toMatchObject({ lower: 0, count: 1, meanScore: 0, observedRate: 0 });
    expect(bins[1]).toMatchObject({ upper: 1, count: 2, meanScore: 1, observedRate: 1 });
  });

  it('uses the requested number of bins', () => {
    const bins = reliabilityBins(
      [
        { score: 0.1, positive: false },
        { score: 0.2, positive: false },
        { score: 0.4, positive: true },
        { score: 0.5, positive: true },
      ],
      { bins: 2 },
    );
    expect(bins).toHaveLength(2);
    expect(bins[0]).toMatchObject({ lower: 0, upper: 0.5, count: 3 });
    expect(bins[0]?.observedRate).toBeCloseTo(1 / 3, 12);
    expect(bins[0]?.meanScore).toBeCloseTo(0.7 / 3, 12);
    expect(bins[1]).toMatchObject({ lower: 0.5, upper: 1, count: 1, observedRate: 1 });
  });

  it('attaches a Wilson interval to each bin', () => {
    const tenAtHalf = [
      ...repeat(5, { score: 0.5, positive: true }),
      ...repeat(5, { score: 0.5, positive: false }),
    ];
    const [bin] = reliabilityBins(tenAtHalf);
    expect(bin?.count).toBe(10);
    expect(bin?.ci?.low).toBeCloseTo(0.2366, 4);
    expect(bin?.ci?.high).toBeCloseTo(0.7634, 4);
  });

  it('builds equal-mass quantile bins and never splits a tie group', () => {
    const scores = [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75];
    const distinct = scores.map((score, i) => ({ score, positive: i >= 4 }));
    const bins = reliabilityBins(distinct, { bins: 4, strategy: 'quantile' });
    expect(bins.map((bin) => bin.count)).toEqual([2, 2, 2, 2]);
    expect(bins[0]).toMatchObject({ lower: 0.05, upper: 0.15 });
    expect(bins.map((bin) => bin.observedRate)).toEqual([0, 0, 1, 1]);

    const tied = reliabilityBins(repeat(8, { score: 0.4, positive: true }), {
      bins: 4,
      strategy: 'quantile',
    });
    expect(tied).toHaveLength(1);
    expect(tied[0]?.count).toBe(8);
  });

  it('weights a bin by its weight and behaves like repeated points', () => {
    const weighted: BinaryPoint[] = [
      { score: 0.2, positive: true, weight: 3 },
      { score: 0.2, positive: false, weight: 1 },
      { score: 0.8, positive: true, weight: 2 },
    ];
    const repeated = [
      ...repeat(3, { score: 0.2, positive: true }),
      { score: 0.2, positive: false },
      ...repeat(2, { score: 0.8, positive: true }),
    ];
    const bins = reliabilityBins(weighted);
    expect(bins[0]).toMatchObject({ count: 2, weight: 4, observedRate: 0.75 });
    expect(ece(weighted)).toBeCloseTo(ece(repeated) ?? Number.NaN, 12);
    expect(brierScore(weighted)).toBeCloseTo(brierScore(repeated) ?? Number.NaN, 12);
    expect(logLoss(weighted)).toBeCloseTo(logLoss(repeated) ?? Number.NaN, 12);
  });

  it('returns no bins for empty input', () => {
    expect(reliabilityBins([])).toEqual([]);
    expect(reliabilityBins([], { strategy: 'quantile' })).toEqual([]);
  });
});

describe('ece and mce', () => {
  it('computes the count-weighted and the worst gap by hand', () => {
    expect(ece(hand)).toBeCloseTo(0.3, 12);
    expect(mce(hand)).toBeCloseTo(0.6, 12);
    const twoBins = [
      { score: 0.1, positive: false },
      { score: 0.2, positive: false },
      { score: 0.4, positive: true },
      { score: 0.5, positive: true },
    ];
    expect(ece(twoBins, { bins: 2 })).toBeCloseTo(0.2, 12);
    expect(mce(twoBins, { bins: 2 })).toBeCloseTo(0.5, 12);
  });

  it('is zero for a perfectly calibrated bin', () => {
    const calibrated = [
      ...repeat(7, { score: 0.7, positive: true }),
      ...repeat(3, { score: 0.7, positive: false }),
    ];
    expect(ece(calibrated)).toBeCloseTo(0, 12);
    expect(mce(calibrated)).toBeCloseTo(0, 12);
  });

  it('returns null for empty input', () => {
    expect(ece([])).toBeNull();
    expect(mce([])).toBeNull();
  });
});

describe('brierScore and logLoss', () => {
  it('computes the Brier score by hand', () => {
    expect(brierScore(hand)).toBeCloseTo(0.125, 12);
    expect(brierScore([{ score: 1, positive: true }])).toBe(0);
    expect(brierScore([{ score: 1, positive: false }])).toBe(1);
  });

  it('computes the log loss by hand', () => {
    const expected = (-Math.log(0.9) - Math.log(0.8) - Math.log(0.7) - Math.log(0.4)) / 4;
    expect(logLoss(hand)).toBeCloseTo(expected, 12);
    expect(logLoss(hand)).toBeCloseTo(0.4003674, 6);
  });

  it('clips probabilities so a confident miss costs a finite amount', () => {
    expect(logLoss([{ score: 0, positive: true }])).toBeCloseTo(-Math.log(1e-15), 9);
    expect(logLoss([{ score: 1, positive: false }])).toBeCloseTo(-Math.log(1e-15), 2);
    expect(logLoss([{ score: 0, positive: true }], 0.01)).toBeCloseTo(-Math.log(0.01), 12);
    expect(logLoss([{ score: 1, positive: true }])).toBeCloseTo(0, 12);
  });

  it('returns null for empty input', () => {
    expect(brierScore([])).toBeNull();
    expect(logLoss([])).toBeNull();
  });
});
