import { effectiveWilson } from './internal';
import type { Interval } from './stats';

export interface SliceRow {
  /** The slice value this case belongs to (for example a region or carrier). */
  slice: string;
  score: number;
  positive: boolean;
  weight?: number;
}

export interface SliceOptions {
  /** A case is flagged when `score >= threshold`. */
  threshold: number;
  /** Slices with fewer cases are marked `small`. Default 20. */
  minCount?: number;
  /** Normal quantile for the confidence intervals. Default 1.96. */
  z?: number;
}

export interface SliceStats {
  slice: string;
  /** Cases in the slice. */
  n: number;
  /** Total weight (equals `n` without weights). */
  weight: number;
  /** Positive cases (a count, not weighted). */
  positives: number;
  /** Weighted share of positives; null for an empty slice. */
  prevalence: number | null;
  flaggedRate: number | null;
  /** Share of positives flagged; null without positives. */
  tpr: number | null;
  /** Share of negatives flagged; null without negatives. */
  fpr: number | null;
  fnr: number | null;
  /** Share of flagged cases that are positive; null when nothing is flagged. */
  precision: number | null;
  /** Weighted mean score. */
  meanScore: number | null;
  /** Wilson intervals; with weights they use Kish's effective sample size. */
  tprCi: Interval | null;
  fprCi: Interval | null;
  /** True when the slice has fewer than `minCount` cases, so its rates are too noisy to compare. */
  small: boolean;
}

interface Accumulator {
  n: number;
  positives: number;
  weight: number;
  scoreWeight: number;
  positiveWeight: number;
  positiveSquares: number;
  negativeWeight: number;
  negativeSquares: number;
  tp: number;
  fp: number;
}

const DEFAULT_MIN_COUNT = 20;

const share = (numerator: number, denominator: number): number | null =>
  denominator > 0 ? numerator / denominator : null;

/**
 * Per-slice confusion rates at one threshold. Rows with a non-finite score or a weight that is not a
 * finite number above 0 are ignored. Slices are ordered by size (largest first), then by name
 * (UTF-16 code units), so the output does not depend on input order. Every undefined rate is null.
 * An empty input gives [].
 */
export function sliceReport(rows: readonly SliceRow[], options: SliceOptions): SliceStats[] {
  const minCount = options.minCount ?? DEFAULT_MIN_COUNT;
  const groups = new Map<string, Accumulator>();
  for (const row of rows) {
    const weight = row.weight ?? 1;
    if (!Number.isFinite(row.score) || !Number.isFinite(weight) || weight <= 0) continue;
    let group = groups.get(row.slice);
    if (!group) {
      group = {
        n: 0,
        positives: 0,
        weight: 0,
        scoreWeight: 0,
        positiveWeight: 0,
        positiveSquares: 0,
        negativeWeight: 0,
        negativeSquares: 0,
        tp: 0,
        fp: 0,
      };
      groups.set(row.slice, group);
    }
    const flagged = row.score >= options.threshold;
    group.n++;
    group.weight += weight;
    group.scoreWeight += weight * row.score;
    if (row.positive) {
      group.positives++;
      group.positiveWeight += weight;
      group.positiveSquares += weight * weight;
      if (flagged) group.tp += weight;
    } else {
      group.negativeWeight += weight;
      group.negativeSquares += weight * weight;
      if (flagged) group.fp += weight;
    }
  }

  const report: SliceStats[] = [];
  for (const [slice, g] of groups) {
    const tpr = share(g.tp, g.positiveWeight);
    report.push({
      slice,
      n: g.n,
      weight: g.weight,
      positives: g.positives,
      prevalence: share(g.positiveWeight, g.weight),
      flaggedRate: share(g.tp + g.fp, g.weight),
      tpr,
      fpr: share(g.fp, g.negativeWeight),
      fnr: tpr === null ? null : 1 - tpr,
      precision: share(g.tp, g.tp + g.fp),
      meanScore: share(g.scoreWeight, g.weight),
      tprCi: effectiveWilson(g.tp, g.positiveWeight, g.positiveSquares, options.z),
      fprCi: effectiveWilson(g.fp, g.negativeWeight, g.negativeSquares, options.z),
      small: g.n < minCount,
    });
  }
  return report.sort((a, b) => b.n - a.n || (a.slice < b.slice ? -1 : a.slice > b.slice ? 1 : 0));
}

export interface SliceDisparity {
  /** Slices that were large enough to compare. */
  compared: number;
  /** Names of the small slices that were left out. */
  ignoredSmall: string[];
  /** Highest minus lowest false positive rate among the compared slices; null with fewer than two defined rates. */
  fprGap: number | null;
  /** Highest over lowest false positive rate; null when the lowest is 0 or the gap is null. */
  fprRatio: number | null;
  /** Highest minus lowest true positive rate; null with fewer than two defined rates. */
  tprGap: number | null;
  /** Slice with the highest false positive rate (the larger slice on a tie); null when the gap is null. */
  worstFprSlice: string | null;
  /** Slice with the lowest true positive rate (the larger slice on a tie); null when the gap is null. */
  worstTprSlice: string | null;
}

interface Extremes {
  high: { slice: string; value: number };
  low: { slice: string; value: number };
}

function extremes(
  slices: readonly SliceStats[],
  pick: (slice: SliceStats) => number | null,
): Extremes | null {
  let high: Extremes['high'] | null = null;
  let low: Extremes['low'] | null = null;
  let count = 0;
  for (const slice of slices) {
    const value = pick(slice);
    if (value === null) continue;
    count++;
    if (high === null || value > high.value) high = { slice: slice.slice, value };
    if (low === null || value < low.value) low = { slice: slice.slice, value };
  }
  return count >= 2 && high !== null && low !== null ? { high, low } : null;
}

/**
 * Gaps between slices, ignoring slices flagged `small` (they are listed in `ignoredSmall`). The
 * order of `slices` breaks ties, so pass the output of {@link sliceReport} (largest first).
 * Gaps are null when fewer than two compared slices have the rate defined.
 */
export function disparity(slices: readonly SliceStats[]): SliceDisparity {
  const eligible = slices.filter((slice) => !slice.small);
  const fpr = extremes(eligible, (slice) => slice.fpr);
  const tpr = extremes(eligible, (slice) => slice.tpr);
  return {
    compared: eligible.length,
    ignoredSmall: slices.filter((slice) => slice.small).map((slice) => slice.slice),
    fprGap: fpr ? fpr.high.value - fpr.low.value : null,
    fprRatio: fpr && fpr.low.value > 0 ? fpr.high.value / fpr.low.value : null,
    tprGap: tpr ? tpr.high.value - tpr.low.value : null,
    worstFprSlice: fpr ? fpr.high.slice : null,
    worstTprSlice: tpr ? tpr.low.slice : null,
  };
}
