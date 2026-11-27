import { describe, expect, it } from 'vitest';
import { createRng } from '@shared/rng';
import {
  agreementRate,
  auc,
  bootstrapCi,
  cohenKappa,
  mcnemarExact,
  mean,
  pairedBootstrapDifference,
  signTestPValue,
  type BinaryPoint,
} from '@shared/metrics';

const repeat = <T>(count: number, value: T): T[] => Array.from({ length: count }, () => value);

describe('signTestPValue', () => {
  it('is the exact two-sided binomial tail', () => {
    expect(signTestPValue(1, 5)).toBeCloseTo(0.21875, 12);
    expect(signTestPValue(5, 1)).toBeCloseTo(0.21875, 12);
    expect(signTestPValue(0, 10)).toBeCloseTo(2 / 1024, 15);
    expect(signTestPValue(0, 1)).toBe(1);
    expect(signTestPValue(2, 8)).toBeCloseTo((2 * (1 + 10 + 45)) / 1024, 12);
  });

  it('is 1 when nothing disagrees or the split is even', () => {
    expect(signTestPValue(0, 0)).toBe(1);
    expect(signTestPValue(5, 5)).toBe(1);
    expect(signTestPValue(3, 4)).toBe(1);
  });

  it('stays accurate for a large number of discordant pairs', () => {
    expect(signTestPValue(500, 501)).toBeCloseTo(1, 9);
    expect(signTestPValue(500, 700)).toBeGreaterThan(0);
    expect(signTestPValue(500, 700)).toBeLessThan(1e-6);
    expect(signTestPValue(300, 701)).toBeLessThan(1e-20);
    expect(signTestPValue(300, 701)).toBeGreaterThan(0);
  });
});

describe('mcnemarExact', () => {
  it('counts the discordant pairs and tests them exactly', () => {
    const a = [true, ...repeat(5, false), ...repeat(4, true), ...repeat(2, false)];
    const b = [false, ...repeat(5, true), ...repeat(4, true), ...repeat(2, false)];
    const result = mcnemarExact(a, b);
    expect(result).toEqual({ n: 12, onlyA: 1, onlyB: 5, pValue: 0.21875 });
  });

  it('is symmetric in the two systems', () => {
    const a = [true, true, true, false, false, true, false, false, false, false];
    const b = [false, false, false, true, true, false, true, true, true, true];
    expect(mcnemarExact(a, b)?.pValue).toBeCloseTo(mcnemarExact(b, a)?.pValue ?? Number.NaN, 15);
    expect(mcnemarExact(a, b)).toMatchObject({ onlyA: 4, onlyB: 6 });
  });

  it('gives p = 1 when the systems never disagree', () => {
    expect(mcnemarExact([true, false, true], [true, false, true])).toEqual({
      n: 3,
      onlyA: 0,
      onlyB: 0,
      pValue: 1,
    });
  });

  it('finds a clear difference significant', () => {
    const a = [...repeat(12, true), ...repeat(8, false)];
    const b = [...repeat(12, false), ...repeat(8, false)];
    expect(mcnemarExact(a, b)?.pValue).toBeCloseTo(2 / 4096, 12);
  });

  it('returns null for empty or unequal lists', () => {
    expect(mcnemarExact([], [])).toBeNull();
    expect(mcnemarExact([true], [true, false])).toBeNull();
  });
});

describe('agreementRate', () => {
  it('is the share of positions where two label lists agree', () => {
    expect(agreementRate([1, 2, 3, 4], [1, 2, 0, 4])).toBe(0.75);
    expect(agreementRate(['a', 'b'], ['a', 'b'])).toBe(1);
    expect(agreementRate([true, false], [false, true])).toBe(0);
  });

  it('compares strictly and returns null for empty or unequal lists', () => {
    expect(agreementRate([1], ['1'])).toBe(0);
    expect(agreementRate([], [])).toBeNull();
    expect(agreementRate(['a'], ['a', 'b'])).toBeNull();
  });
});

describe('cohenKappa', () => {
  const table = (yy: number, yn: number, ny: number, nn: number) => ({
    a: [...repeat(yy, 'y'), ...repeat(yn, 'y'), ...repeat(ny, 'n'), ...repeat(nn, 'n')],
    b: [...repeat(yy, 'y'), ...repeat(yn, 'n'), ...repeat(ny, 'y'), ...repeat(nn, 'n')],
  });

  it('matches the textbook 2x2 table', () => {
    const { a, b } = table(20, 5, 10, 15);
    expect(agreementRate(a, b)).toBeCloseTo(0.7, 12);
    expect(cohenKappa(a, b)).toBeCloseTo(0.4, 12);
  });

  it('is 1 for perfect agreement, 0 at chance level and -1 for perfect disagreement', () => {
    expect(cohenKappa(['y', 'n', 'y', 'n'], ['y', 'n', 'y', 'n'])).toBeCloseTo(1, 12);
    const chance = table(5, 5, 5, 5);
    expect(cohenKappa(chance.a, chance.b)).toBeCloseTo(0, 12);
    expect(cohenKappa(['y', 'y', 'n', 'n'], ['n', 'n', 'y', 'y'])).toBeCloseTo(-1, 12);
  });

  it('handles more than two labels, numbers and booleans', () => {
    expect(cohenKappa([1, 2, 3, 1, 2, 3], [1, 2, 3, 1, 2, 3])).toBeCloseTo(1, 12);
    expect(cohenKappa([true, true, false], [true, false, false])).toBeCloseTo(0.4, 12);
  });

  it('is undefined when both sides only ever use the same label', () => {
    expect(cohenKappa(['y', 'y'], ['y', 'y'])).toBeNull();
    expect(cohenKappa(['y', 'y'], ['n', 'n'])).toBeCloseTo(0, 12);
  });

  it('returns null for empty or unequal lists', () => {
    expect(cohenKappa([], [])).toBeNull();
    expect(cohenKappa(['a'], ['a', 'b'])).toBeNull();
  });
});

describe('bootstrapCi', () => {
  const values = Array.from({ length: 20 }, (_, i) => i + 1);

  it('brackets the estimate and is close to the analytic interval of a mean', () => {
    const interval = bootstrapCi(values, mean);
    expect(interval).not.toBeNull();
    if (!interval) return;
    expect(interval.estimate).toBeCloseTo(10.5, 12);
    expect(interval.low).toBeLessThan(10.5);
    expect(interval.high).toBeGreaterThan(10.5);
    expect(interval.low).toBeGreaterThan(7);
    expect(interval.low).toBeLessThan(9);
    expect(interval.high).toBeGreaterThan(12);
    expect(interval.high).toBeLessThan(14);
    expect(interval).toMatchObject({ level: 0.95, iterations: 500, valid: 500 });
  });

  it('is reproducible for a given seed and varies with the seed', () => {
    const first = bootstrapCi(values, mean, { seed: 7 });
    expect(bootstrapCi(values, mean, { seed: 7 })).toEqual(first);
    expect(bootstrapCi(values, mean, { seed: 'seven' })).toEqual(
      bootstrapCi(values, mean, { seed: 'seven' }),
    );
    expect(bootstrapCi(values, mean, { seed: 8 })).not.toEqual(first);
    expect(bootstrapCi(values, mean)).toEqual(bootstrapCi(values, mean));
  });

  it('gives a narrower interval at a lower level and honours the iteration count', () => {
    const wide = bootstrapCi(values, mean, { seed: 1, level: 0.95 });
    const narrow = bootstrapCi(values, mean, { seed: 1, level: 0.5 });
    expect((narrow?.high ?? 0) - (narrow?.low ?? 0)).toBeLessThan(
      (wide?.high ?? 0) - (wide?.low ?? 0),
    );
    expect(narrow?.level).toBe(0.5);
    expect(bootstrapCi(values, mean, { iterations: 100 })).toMatchObject({
      iterations: 100,
      valid: 100,
    });
    expect(bootstrapCi(values, mean, { iterations: 1 })?.iterations).toBe(2);
    expect(bootstrapCi(values, mean, { level: 2 })?.level).toBe(0.95);
  });

  it('collapses to a point for constant data', () => {
    expect(bootstrapCi([5, 5, 5, 5], mean)).toMatchObject({ estimate: 5, low: 5, high: 5 });
  });

  it('accepts any statistic of any items, for example the AUC of scored points', () => {
    const rng = createRng('auc-fixture');
    const points: BinaryPoint[] = Array.from({ length: 200 }, () => {
      const positive = rng.chance(0.3);
      return { positive, score: rng.normal(positive ? 0.7 : 0.3, 0.2) };
    });
    const interval = bootstrapCi(points, auc, { seed: 3 });
    expect(interval).not.toBeNull();
    expect(interval?.estimate).toBeCloseTo(auc(points) ?? Number.NaN, 12);
    expect(interval?.low).toBeLessThan(interval?.estimate ?? 0);
    expect(interval?.high).toBeGreaterThan(interval?.estimate ?? 1);
    expect(interval?.high).toBeLessThanOrEqual(1);
  });

  it('keeps the class sizes of every resample when stratified', () => {
    const rare: BinaryPoint[] = [
      { score: 0.9, positive: true },
      ...Array.from({ length: 19 }, (_, i) => ({ score: i / 40, positive: false })),
    ];
    const plain = bootstrapCi(rare, auc, { iterations: 200, seed: 1 });
    const stratified = bootstrapCi(rare, auc, {
      iterations: 200,
      seed: 1,
      stratify: (point) => point.positive,
    });
    expect(plain?.valid).toBeLessThan(200);
    expect(stratified?.valid).toBe(200);
    expect(stratified?.estimate).toBe(1);
  });

  it('returns null for empty items, an undefined statistic or too few defined resamples', () => {
    expect(bootstrapCi([], mean)).toBeNull();
    expect(bootstrapCi([1, 2, 3], () => null)).toBeNull();
    expect(bootstrapCi([1, 2, 3], () => Number.NaN)).toBeNull();
    let calls = 0;
    expect(bootstrapCi([1, 2, 3], () => (calls++ === 0 ? 1 : null))).toBeNull();
  });

  it('does not mutate the items', () => {
    const frozen = Object.freeze([...values]);
    expect(bootstrapCi(frozen, mean, { seed: 7 })).toEqual(bootstrapCi(values, mean, { seed: 7 }));
  });
});

describe('pairedBootstrapDifference', () => {
  interface Row {
    x: number;
    y: number;
  }
  const rows: Row[] = [
    { x: 1, y: 0 },
    { x: 2, y: 1 },
    { x: 3, y: 2 },
  ];
  const meanOf = (pick: (row: Row) => number) => (sample: readonly Row[]) => mean(sample.map(pick));

  it('is exact when the difference is the same in every resample', () => {
    const result = pairedBootstrapDifference(
      rows,
      meanOf((row) => row.x),
      meanOf((row) => row.y),
    );
    expect(result).toMatchObject({
      estimateA: 2,
      estimateB: 1,
      difference: 1,
      shareAbove: 1,
      excludesZero: true,
      level: 0.95,
      iterations: 500,
      valid: 500,
    });
    expect(result?.low).toBeCloseTo(1, 12);
    expect(result?.high).toBeCloseTo(1, 12);
  });

  it('does not exclude zero when both statistics are the same', () => {
    const same = meanOf((row) => row.x);
    const result = pairedBootstrapDifference(rows, same, same);
    expect(result).toMatchObject({
      difference: 0,
      low: 0,
      high: 0,
      shareAbove: 0,
      excludesZero: false,
    });
  });

  it('shows that a much better scorer is better, on the same cases', () => {
    interface Case {
      positive: boolean;
      good: number;
      poor: number;
    }
    const rng = createRng('paired-fixture');
    const cases: Case[] = Array.from({ length: 200 }, () => {
      const positive = rng.chance(0.3);
      return {
        positive,
        good: rng.normal(positive ? 0.7 : 0.3, 0.15),
        poor: rng.normal(positive ? 0.55 : 0.45, 0.2),
      };
    });
    const aucOf = (pick: (row: Case) => number) => (sample: readonly Case[]) =>
      auc(sample.map((row) => ({ positive: row.positive, score: pick(row) })));
    const result = pairedBootstrapDifference(
      cases,
      aucOf((row) => row.good),
      aucOf((row) => row.poor),
      { seed: 11 },
    );
    expect(result?.difference).toBeGreaterThan(0.2);
    expect(result?.low).toBeGreaterThan(0);
    expect(result?.excludesZero).toBe(true);
    expect(result?.shareAbove).toBeGreaterThan(0.99);
    expect(
      pairedBootstrapDifference(
        cases,
        aucOf((row) => row.good),
        aucOf((row) => row.poor),
        { seed: 11 },
      ),
    ).toEqual(result);
  });

  it('returns null for empty items or an undefined statistic', () => {
    const stat = meanOf((row) => row.x);
    expect(pairedBootstrapDifference([], stat, stat)).toBeNull();
    expect(pairedBootstrapDifference(rows, stat, () => null)).toBeNull();
    expect(pairedBootstrapDifference(rows, () => null, stat)).toBeNull();
  });
});
