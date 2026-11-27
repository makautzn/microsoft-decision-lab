/** A two-sided interval; `low <= high`. */
export interface Interval {
  low: number;
  high: number;
}

const finiteValues = (values: readonly number[]): number[] =>
  values.filter((value) => Number.isFinite(value));

/** Compensated (Neumaier) sum. Non-finite values are skipped; an empty list sums to 0. */
export function sum(values: readonly number[]): number {
  let total = 0;
  let compensation = 0;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    const next = total + value;
    compensation +=
      Math.abs(total) >= Math.abs(value) ? total - next + value : value - next + total;
    total = next;
  }
  return total + compensation;
}

/** Arithmetic mean of the finite values; null when there are none. */
export function mean(values: readonly number[]): number | null {
  const clean = finiteValues(values);
  return clean.length === 0 ? null : sum(clean) / clean.length;
}

/**
 * Variance of the finite values with `ddof` delta degrees of freedom: 0 (default) divides by n
 * (population), 1 divides by n - 1 (sample). Null when n <= ddof.
 */
export function variance(values: readonly number[], ddof = 0): number | null {
  const clean = finiteValues(values);
  const delta = Math.max(0, ddof);
  if (clean.length === 0 || clean.length <= delta) return null;
  const centre = sum(clean) / clean.length;
  return sum(clean.map((value) => (value - centre) ** 2)) / (clean.length - delta);
}

/** Square root of {@link variance}; same `ddof` convention and null cases. */
export function stdev(values: readonly number[], ddof = 0): number | null {
  const spread = variance(values, ddof);
  return spread === null ? null : Math.sqrt(spread);
}

/** Clamps to [0, 1]; NaN becomes 0. */
export function clamp01(value: number): number {
  return Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value));
}

/**
 * Percentile of an ascending list by linear interpolation between order statistics
 * (Hyndman-Fan type 7, the numpy / Excel PERCENTILE.INC default): position h = (n - 1) * p / 100,
 * value = x[floor(h)] + (h - floor(h)) * (x[floor(h) + 1] - x[floor(h)]).
 * `p` is clamped to 0..100. Null for an empty list or a non-finite `p`. The input must already be sorted.
 */
export function percentileSorted(sorted: readonly number[], p: number): number | null {
  const n = sorted.length;
  if (n === 0 || !Number.isFinite(p)) return null;
  const position = ((n - 1) * Math.min(100, Math.max(0, p))) / 100;
  const lower = Math.floor(position);
  const a = sorted[lower] as number;
  const b = sorted[Math.min(n - 1, lower + 1)] as number;
  return a + (position - lower) * (b - a);
}

/** Type 7 percentile (see {@link percentileSorted}) of the finite values in any order; null when there are none. */
export function percentile(values: readonly number[], p: number): number | null {
  return percentileSorted(
    finiteValues(values).sort((a, b) => a - b),
    p,
  );
}

/** The 50th percentile; for an even count the mean of the two middle values. */
export function median(values: readonly number[]): number | null {
  return percentile(values, 50);
}

/**
 * Wilson score interval for a proportion `successes / n` at normal quantile `z` (1.96 = 95%).
 * `n` may be fractional (an effective sample size). Null when n <= 0 or an input is not finite;
 * `successes` is clamped to 0..n.
 */
export function wilsonInterval(successes: number, n: number, z = 1.96): Interval | null {
  if (!Number.isFinite(successes) || !Number.isFinite(n) || !Number.isFinite(z) || n <= 0)
    return null;
  const p = Math.min(1, Math.max(0, successes / n));
  const z2 = z * z;
  const denominator = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denominator;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denominator;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

/** 1-based ranks in input order; tied values share the average of the ranks they span. Non-finite values are not expected. */
export function averageRanks(values: readonly number[]): number[] {
  const order = values
    .map((_, index) => index)
    .sort((a, b) => (values[a] as number) - (values[b] as number) || a - b);
  const ranks = new Array<number>(values.length).fill(0);
  let start = 0;
  while (start < order.length) {
    let end = start;
    while (
      end + 1 < order.length &&
      values[order[end + 1] as number] === values[order[start] as number]
    )
      end++;
    const rank = (start + end) / 2 + 1;
    for (let i = start; i <= end; i++) ranks[order[i] as number] = rank;
    start = end + 1;
  }
  return ranks;
}

function finitePairs(x: readonly number[], y: readonly number[]): [number[], number[]] | null {
  if (x.length !== y.length) return null;
  const xs: number[] = [];
  const ys: number[] = [];
  x.forEach((value, index) => {
    const other = y[index] as number;
    if (Number.isFinite(value) && Number.isFinite(other)) {
      xs.push(value);
      ys.push(other);
    }
  });
  return [xs, ys];
}

function pearsonClean(xs: readonly number[], ys: readonly number[]): number | null {
  const n = xs.length;
  if (n < 2) return null;
  const mx = sum(xs) / n;
  const my = sum(ys) / n;
  const sxy = sum(xs.map((value, i) => (value - mx) * ((ys[i] as number) - my)));
  const sxx = sum(xs.map((value) => (value - mx) ** 2));
  const syy = sum(ys.map((value) => (value - my) ** 2));
  if (sxx === 0 || syy === 0) return null;
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

/**
 * Pearson correlation of paired values. Pairs with a non-finite value are dropped. Null when the
 * lengths differ, fewer than 2 pairs remain, or either side is constant.
 */
export function pearson(x: readonly number[], y: readonly number[]): number | null {
  const pairs = finitePairs(x, y);
  return pairs ? pearsonClean(pairs[0], pairs[1]) : null;
}

/** Spearman rank correlation: Pearson on average ranks (ties share the mean rank). Same null cases as {@link pearson}. */
export function spearman(x: readonly number[], y: readonly number[]): number | null {
  const pairs = finitePairs(x, y);
  return pairs ? pearsonClean(averageRanks(pairs[0]), averageRanks(pairs[1])) : null;
}
