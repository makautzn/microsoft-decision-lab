import { describe, expect, it } from 'vitest';
import {
  averageRanks,
  clamp01,
  mean,
  median,
  pearson,
  percentile,
  percentileSorted,
  spearman,
  stdev,
  sum,
  variance,
  wilsonInterval,
} from '@shared/metrics';

describe('sum, mean, variance, stdev', () => {
  it('sums with compensation and skips non-finite values', () => {
    expect(sum([])).toBe(0);
    expect(sum([1e16, 1, -1e16])).toBe(1);
    expect(sum([1, Number.NaN, Number.POSITIVE_INFINITY, 2])).toBe(3);
  });

  it('averages finite values and returns null when there are none', () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    expect(mean([Number.NaN, 2, 4])).toBe(3);
    expect(mean([])).toBeNull();
    expect(mean([Number.NaN])).toBeNull();
  });

  it('uses the population variance by default and the sample variance with ddof 1', () => {
    expect(variance([1, 2, 3, 4])).toBeCloseTo(1.25, 12);
    expect(variance([1, 2, 3, 4], 1)).toBeCloseTo(5 / 3, 12);
    expect(stdev([1, 2, 3, 4])).toBeCloseTo(Math.sqrt(1.25), 12);
    expect(stdev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2, 12);
    expect(variance([5])).toBe(0);
    expect(variance([5], 1)).toBeNull();
    expect(variance([])).toBeNull();
    expect(stdev([])).toBeNull();
  });
});

describe('clamp01', () => {
  it('limits to 0..1 and maps NaN to 0', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(0.3)).toBe(0.3);
    expect(clamp01(Number.NaN)).toBe(0);
  });
});

describe('percentile (type 7)', () => {
  it('interpolates linearly between order statistics', () => {
    expect(percentile([1, 2, 3, 4], 50)).toBeCloseTo(2.5, 12);
    expect(percentile([1, 2, 3, 4], 90)).toBeCloseTo(3.7, 12);
    expect(percentile([1, 2, 3, 4], 0)).toBe(1);
    expect(percentile([1, 2, 3, 4], 100)).toBe(4);
    expect(percentile([10], 99)).toBe(10);
  });

  it('accepts unsorted input without mutating it and ignores non-finite values', () => {
    const values = Object.freeze([4, 1, Number.NaN, 3, 2]);
    expect(percentile(values, 50)).toBeCloseTo(2.5, 12);
    expect(values).toEqual([4, 1, Number.NaN, 3, 2]);
  });

  it('clamps p to 0..100 and returns null for empty input or a non-finite p', () => {
    expect(percentile([1, 2, 3, 4], 250)).toBe(4);
    expect(percentile([1, 2, 3, 4], -5)).toBe(1);
    expect(percentile([], 50)).toBeNull();
    expect(percentile([1, 2], Number.NaN)).toBeNull();
    expect(percentileSorted([], 50)).toBeNull();
  });

  it('gives the median as the 50th percentile', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe('wilsonInterval', () => {
  it('matches the textbook interval for 5 of 10', () => {
    const interval = wilsonInterval(5, 10);
    expect(interval?.low).toBeCloseTo(0.2366, 4);
    expect(interval?.high).toBeCloseTo(0.7634, 4);
  });

  it('stays inside 0..1 at the extremes', () => {
    const none = wilsonInterval(0, 10);
    expect(none?.low).toBeCloseTo(0, 12);
    expect(none?.high).toBeCloseTo(0.2775, 4);
    const all = wilsonInterval(10, 10);
    expect(all?.high).toBeCloseTo(1, 12);
    expect(all?.low).toBeCloseTo(0.7225, 4);
    expect(wilsonInterval(15, 10)?.high).toBeCloseTo(1, 12);
  });

  it('narrows with more data and widens with a larger z', () => {
    const small = wilsonInterval(5, 10) ?? { low: 0, high: 1 };
    const large = wilsonInterval(500, 1000) ?? { low: 0, high: 1 };
    expect(large.high - large.low).toBeLessThan(small.high - small.low);
    const wide = wilsonInterval(5, 10, 2.576) ?? { low: 1, high: 0 };
    expect(wide.high - wide.low).toBeGreaterThan(small.high - small.low);
  });

  it('returns null without observations or with non-finite input', () => {
    expect(wilsonInterval(0, 0)).toBeNull();
    expect(wilsonInterval(1, -3)).toBeNull();
    expect(wilsonInterval(Number.NaN, 10)).toBeNull();
    expect(wilsonInterval(1, 10, Number.NaN)).toBeNull();
  });
});

describe('correlations', () => {
  it('gives tied values the average of their ranks', () => {
    expect(averageRanks([10, 20, 20, 30])).toEqual([1, 2.5, 2.5, 4]);
    expect(averageRanks([3, 1, 2])).toEqual([3, 1, 2]);
    expect(averageRanks([])).toEqual([]);
  });

  it('computes Pearson correlation', () => {
    expect(pearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 12);
    expect(pearson([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1, 12);
    expect(pearson([1, 2, 3, Number.NaN], [2, 4, 6, 9])).toBeCloseTo(1, 12);
  });

  it('returns null for constant, too-short or mismatched input', () => {
    expect(pearson([1, 1, 1], [1, 2, 3])).toBeNull();
    expect(pearson([1], [1])).toBeNull();
    expect(pearson([1, 2], [1, 2, 3])).toBeNull();
    expect(spearman([], [])).toBeNull();
  });

  it('computes Spearman correlation on average ranks', () => {
    expect(spearman([1, 2, 3, 4, 5], [1, 4, 9, 16, 25])).toBeCloseTo(1, 12);
    expect(spearman([1, 2, 3, 4, 5], [25, 16, 9, 4, 1])).toBeCloseTo(-1, 12);
    expect(spearman([1, 2, 2, 3], [1, 2, 3, 4])).toBeCloseTo(4.5 / Math.sqrt(22.5), 12);
  });
});
