import { createRng } from '../rng';
import { percentileSorted, sum } from './stats';

export interface McNemarResult {
  /** Pairs. */
  n: number;
  /** Cases only A got right. */
  onlyA: number;
  /** Cases only B got right. */
  onlyB: number;
  /** Exact two-sided p-value (see {@link signTestPValue}); 1 when the two never disagree. */
  pValue: number;
}

/** P(X <= k) for X ~ Binomial(n, 1/2). */
function binomialLowerTail(k: number, n: number): number {
  if (n <= 1000) {
    let term = 2 ** -n;
    let total = term;
    for (let i = 0; i < k; i++) {
      term = (term * (n - i)) / (i + 1);
      total += term;
    }
    return total;
  }
  let logTerm = -n * Math.LN2;
  let total = Math.exp(logTerm);
  for (let i = 0; i < k; i++) {
    logTerm += Math.log((n - i) / (i + 1));
    total += Math.exp(logTerm);
  }
  return total;
}

/**
 * Exact two-sided sign-test p-value for `a` wins against `b` wins with ties already removed:
 * min(1, 2 * P(X <= min(a, b))) with X ~ Binomial(a + b, 1/2). Returns 1 when a + b is 0.
 */
export function signTestPValue(a: number, b: number): number {
  const wins = Math.max(0, Math.floor(a));
  const losses = Math.max(0, Math.floor(b));
  const n = wins + losses;
  if (n === 0) return 1;
  return Math.min(1, 2 * binomialLowerTail(Math.min(wins, losses), n));
}

/**
 * Exact McNemar test on paired correctness: `a[i]` and `b[i]` say whether system A and system B
 * got case i right. Only the discordant cases matter; the p-value is the exact two-sided binomial
 * test of onlyA against onlyB (min(1, 2 * P(X <= min(onlyA, onlyB))), X ~ Binomial(onlyA + onlyB, 1/2),
 * as in statsmodels). Null when the lists differ in length or are empty.
 */
export function mcnemarExact(a: readonly boolean[], b: readonly boolean[]): McNemarResult | null {
  if (a.length !== b.length || a.length === 0) return null;
  let onlyA = 0;
  let onlyB = 0;
  a.forEach((right, i) => {
    const other = b[i] as boolean;
    if (right && !other) onlyA++;
    else if (!right && other) onlyB++;
  });
  return { n: a.length, onlyA, onlyB, pValue: signTestPValue(onlyA, onlyB) };
}

export interface BootstrapOptions<T> {
  /** Resamples (default 500, between 2 and 100000). */
  iterations?: number;
  /** Seed for the random draws (default 'bootstrap'); the same seed gives the same interval. */
  seed?: number | string;
  /** Confidence level between 0 and 1 (default 0.95). */
  level?: number;
  /** Resample inside each group so every resample keeps the group sizes, for example the class label of imbalanced data. */
  stratify?: (item: T) => string | number | boolean;
}

export interface BootstrapInterval {
  /** The statistic on the original items. */
  estimate: number;
  /** Percentile interval of the resampled statistic. */
  low: number;
  high: number;
  level: number;
  iterations: number;
  /** Resamples where the statistic was defined (it can be null, for example a resample with a single class). */
  valid: number;
}

const DEFAULT_ITERATIONS = 500;
const MAX_ITERATIONS = 100_000;
const DEFAULT_SEED = 'bootstrap';

function resolveIterations(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_ITERATIONS;
  return Math.min(MAX_ITERATIONS, Math.max(2, Math.floor(value)));
}

function resolveLevel(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) && value > 0 && value < 1 ? value : 0.95;
}

/** Calls `evaluate` on each resample (drawn with replacement from `items`) and keeps the finite results. */
function resampleStatistics<T>(
  items: readonly T[],
  options: BootstrapOptions<T>,
  iterations: number,
  evaluate: (sample: readonly T[]) => (number | null)[],
): number[][] {
  const strata = new Map<string | number | boolean, number[]>();
  items.forEach((item, i) => {
    const key = options.stratify ? options.stratify(item) : 'all';
    const indices = strata.get(key);
    if (indices) indices.push(i);
    else strata.set(key, [i]);
  });
  const groups = [...strata.values()];
  const rng = createRng(options.seed ?? DEFAULT_SEED);
  const replicates: number[][] = [];
  for (let iteration = 0; iteration < iterations; iteration++) {
    const sample: T[] = [];
    for (const indices of groups) {
      for (let k = 0; k < indices.length; k++) {
        sample.push(items[indices[rng.int(0, indices.length - 1)] as number] as T);
      }
    }
    const values = evaluate(sample);
    if (values.every((value) => value !== null && Number.isFinite(value)))
      replicates.push(values as number[]);
  }
  return replicates;
}

function percentileInterval(
  values: readonly number[],
  level: number,
): { low: number; high: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const tail = ((1 - level) / 2) * 100;
  return {
    low: percentileSorted(sorted, tail) as number,
    high: percentileSorted(sorted, 100 - tail) as number,
  };
}

/**
 * Percentile bootstrap confidence interval for any statistic of a list of items (numbers, points,
 * rows ...). Deterministic: draws come from `createRng(seed)`. The statistic may return null for a
 * resample where it is undefined (for example AUC with one class left); such resamples are skipped.
 * Null when `items` is empty, the statistic is undefined on the original items, or fewer than 2
 * resamples are defined.
 */
export function bootstrapCi<T>(
  items: readonly T[],
  statistic: (sample: readonly T[]) => number | null,
  options: BootstrapOptions<T> = {},
): BootstrapInterval | null {
  if (items.length === 0) return null;
  const estimate = statistic(items);
  if (estimate === null || !Number.isFinite(estimate)) return null;
  const iterations = resolveIterations(options.iterations);
  const level = resolveLevel(options.level);
  const replicates = resampleStatistics(items, options, iterations, (sample) => [
    statistic(sample),
  ]);
  if (replicates.length < 2) return null;
  return {
    estimate,
    ...percentileInterval(
      replicates.map((values) => values[0] as number),
      level,
    ),
    level,
    iterations,
    valid: replicates.length,
  };
}

export interface PairedDifference {
  estimateA: number;
  estimateB: number;
  /** estimateA - estimateB. */
  difference: number;
  /** Percentile interval of the difference over the resamples. */
  low: number;
  high: number;
  /** Share of resamples where A is above B. */
  shareAbove: number;
  /** True when the interval does not contain 0. */
  excludesZero: boolean;
  level: number;
  iterations: number;
  valid: number;
}

/**
 * Bootstrap interval for statA - statB on the same items: each resample is evaluated by both
 * statistics, so the difference is paired (for example the AUC of two models scored on the same
 * cases). Same determinism and null rules as {@link bootstrapCi}; either statistic being undefined
 * on a resample skips that resample.
 */
export function pairedBootstrapDifference<T>(
  items: readonly T[],
  statisticA: (sample: readonly T[]) => number | null,
  statisticB: (sample: readonly T[]) => number | null,
  options: BootstrapOptions<T> = {},
): PairedDifference | null {
  if (items.length === 0) return null;
  const estimateA = statisticA(items);
  const estimateB = statisticB(items);
  if (
    estimateA === null ||
    estimateB === null ||
    !Number.isFinite(estimateA) ||
    !Number.isFinite(estimateB)
  )
    return null;
  const iterations = resolveIterations(options.iterations);
  const level = resolveLevel(options.level);
  const replicates = resampleStatistics(items, options, iterations, (sample) => [
    statisticA(sample),
    statisticB(sample),
  ]);
  if (replicates.length < 2) return null;
  const differences = replicates.map(([a, b]) => (a as number) - (b as number));
  const { low, high } = percentileInterval(differences, level);
  return {
    estimateA,
    estimateB,
    difference: estimateA - estimateB,
    low,
    high,
    shareAbove: differences.filter((value) => value > 0).length / differences.length,
    excludesZero: low > 0 || high < 0,
    level,
    iterations,
    valid: replicates.length,
  };
}

type Label = string | number | boolean;

/** Share of positions where the two label lists agree; null when the lists differ in length or are empty. */
export function agreementRate(a: readonly Label[], b: readonly Label[]): number | null {
  if (a.length !== b.length || a.length === 0) return null;
  return a.filter((label, i) => label === b[i]).length / a.length;
}

/**
 * Cohen's kappa for two raters (or a prediction and a reference): (po - pe) / (1 - pe), where po is
 * the observed agreement and pe the agreement expected from the label frequencies of each side.
 * Labels are compared with strict equality. Null when the lists differ in length, are empty, or
 * pe is 1 (both sides use one identical label, so kappa is undefined).
 */
export function cohenKappa(a: readonly Label[], b: readonly Label[]): number | null {
  const observed = agreementRate(a, b);
  if (observed === null) return null;
  const countsA = new Map<Label, number>();
  const countsB = new Map<Label, number>();
  a.forEach((label, i) => {
    countsA.set(label, (countsA.get(label) ?? 0) + 1);
    const other = b[i] as Label;
    countsB.set(other, (countsB.get(other) ?? 0) + 1);
  });
  const n = a.length;
  const expected = sum(
    [...countsA].map(([label, count]) => (count / n) * ((countsB.get(label) ?? 0) / n)),
  );
  return expected >= 1 ? null : (observed - expected) / (1 - expected);
}
