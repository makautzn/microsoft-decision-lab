import { describe, expect, it } from 'vitest';
import { costFromUsage, latencyStats, projectCost, throughput, tokenTotals } from '@shared/metrics';

const prices = { inputPerMillion: 2, outputPerMillion: 8 };

describe('latencyStats', () => {
  it('summarises a list with interpolated percentiles', () => {
    expect(latencyStats([400, 100, 300, 200])).toEqual({
      count: 4,
      mean: 250,
      p50: 250,
      p90: expect.closeTo(370, 9),
      p95: expect.closeTo(385, 9),
      p99: expect.closeTo(397, 9),
      min: 100,
      max: 400,
    });
  });

  it('handles a single value', () => {
    expect(latencyStats([120])).toEqual({
      count: 1,
      mean: 120,
      p50: 120,
      p90: 120,
      p95: 120,
      p99: 120,
      min: 120,
      max: 120,
    });
  });

  it('ignores values that are negative or not finite', () => {
    const stats = latencyStats([Number.NaN, -5, Number.POSITIVE_INFINITY, 50, 0]);
    expect(stats?.count).toBe(2);
    expect(stats?.min).toBe(0);
    expect(stats?.max).toBe(50);
    expect(stats?.mean).toBe(25);
  });

  it('returns null when nothing usable remains and does not mutate the input', () => {
    expect(latencyStats([])).toBeNull();
    expect(latencyStats([Number.NaN, -1])).toBeNull();
    const frozen = Object.freeze([30, 10, 20]);
    expect(latencyStats(frozen)?.p50).toBe(20);
    expect(frozen).toEqual([30, 10, 20]);
  });
});

describe('costFromUsage', () => {
  it('prices a call per million tokens', () => {
    expect(costFromUsage({ inputTokens: 1200, outputTokens: 300 }, prices)).toBeCloseTo(0.0048, 12);
    expect(costFromUsage({ inputTokens: 0, outputTokens: 0 }, prices)).toBe(0);
    expect(
      costFromUsage(
        { inputTokens: 5, outputTokens: 5 },
        { inputPerMillion: 0, outputPerMillion: 0 },
      ),
    ).toBe(0);
  });

  it('returns null for missing usage, bad token counts or bad prices', () => {
    expect(costFromUsage(null, prices)).toBeNull();
    expect(costFromUsage(undefined, prices)).toBeNull();
    expect(costFromUsage({ inputTokens: -1, outputTokens: 5 }, prices)).toBeNull();
    expect(costFromUsage({ inputTokens: Number.NaN, outputTokens: 5 }, prices)).toBeNull();
    expect(
      costFromUsage(
        { inputTokens: 1, outputTokens: 1 },
        { inputPerMillion: -2, outputPerMillion: 8 },
      ),
    ).toBeNull();
    expect(
      costFromUsage(
        { inputTokens: 1, outputTokens: 1 },
        { inputPerMillion: 2, outputPerMillion: Number.NaN },
      ),
    ).toBeNull();
  });
});

describe('projectCost', () => {
  it('projects the token volume and the cost of a number of calls', () => {
    const projection = projectCost(
      { avgInputTokens: 1000, avgOutputTokens: 50, volume: 1_000_000 },
      prices,
    );
    expect(projection).not.toBeNull();
    if (!projection) return;
    expect(projection.inputTokens).toBe(1e9);
    expect(projection.outputTokens).toBe(5e7);
    expect(projection.totalTokens).toBe(1.05e9);
    expect(projection.inputCost).toBeCloseTo(2000, 9);
    expect(projection.outputCost).toBeCloseTo(400, 9);
    expect(projection.totalCost).toBeCloseTo(2400, 9);
    expect(projection.costPerCase).toBeCloseTo(0.0024, 12);
  });

  it('agrees with the cost of a single call', () => {
    const one = projectCost({ avgInputTokens: 1200, avgOutputTokens: 300, volume: 1 }, prices);
    expect(one?.totalCost).toBeCloseTo(
      costFromUsage({ inputTokens: 1200, outputTokens: 300 }, prices) ?? Number.NaN,
      12,
    );
  });

  it('gives zero totals for no volume and null for invalid inputs', () => {
    const none = projectCost({ avgInputTokens: 1000, avgOutputTokens: 50, volume: 0 }, prices);
    expect(none?.totalCost).toBe(0);
    expect(none?.totalTokens).toBe(0);
    expect(none?.costPerCase).toBeCloseTo(0.0024, 12);
    expect(projectCost({ avgInputTokens: -1, avgOutputTokens: 50, volume: 10 }, prices)).toBeNull();
    expect(
      projectCost({ avgInputTokens: 1, avgOutputTokens: Number.NaN, volume: 10 }, prices),
    ).toBeNull();
    expect(projectCost({ avgInputTokens: 1, avgOutputTokens: 1, volume: -10 }, prices)).toBeNull();
    expect(
      projectCost(
        { avgInputTokens: 1, avgOutputTokens: 1, volume: 10 },
        { inputPerMillion: -1, outputPerMillion: 1 },
      ),
    ).toBeNull();
  });
});

describe('throughput', () => {
  it('converts a count and a wall-clock time to a rate', () => {
    expect(throughput(120, 60_000)).toEqual({ perSecond: 2, perMinute: 120 });
    expect(throughput(0, 1000)).toEqual({ perSecond: 0, perMinute: 0 });
  });

  it('returns null without a positive duration or a valid count', () => {
    expect(throughput(10, 0)).toBeNull();
    expect(throughput(10, -5)).toBeNull();
    expect(throughput(10, Number.NaN)).toBeNull();
    expect(throughput(-1, 1000)).toBeNull();
    expect(throughput(Number.NaN, 1000)).toBeNull();
  });
});

describe('tokenTotals', () => {
  it('sums the calls that reported usage and skips the rest', () => {
    expect(
      tokenTotals([
        { inputTokens: 100, outputTokens: 10 },
        null,
        undefined,
        { inputTokens: 300, outputTokens: 30 },
        { inputTokens: -1, outputTokens: 5 },
        { inputTokens: Number.NaN, outputTokens: 1 },
      ]),
    ).toEqual({
      rows: 2,
      input: 400,
      output: 40,
      total: 440,
      meanInputPerRow: 200,
      meanOutputPerRow: 20,
    });
  });

  it('gives zero totals and null means for an empty list', () => {
    expect(tokenTotals([])).toEqual({
      rows: 0,
      input: 0,
      output: 0,
      total: 0,
      meanInputPerRow: null,
      meanOutputPerRow: null,
    });
  });
});
