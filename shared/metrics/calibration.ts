import type { BinaryPoint } from './binary';
import { cleanPoints, effectiveWilson, type CleanPoint } from './internal';
import { clamp01, type Interval } from './stats';

export interface ReliabilityBin {
  /** Lower edge: the bin edge for uniform bins, the lowest score in the bin for quantile bins. */
  lower: number;
  /** Upper edge: the bin edge (inclusive only for the last bin) for uniform bins, the highest score for quantile bins. */
  upper: number;
  /** Number of points in the bin. */
  count: number;
  /** Total weight of the points in the bin (equals `count` without weights). */
  weight: number;
  /** Weighted mean score (the confidence the model expressed). */
  meanScore: number;
  /** Weighted share of positives (the frequency actually observed). */
  observedRate: number;
  /** Wilson interval of the observed rate (on Kish's effective sample size when weighted). */
  ci: Interval | null;
}

export interface ReliabilityOptions {
  /** Number of bins (default 10, at least 1). Quantile bins can come out fewer when scores tie. */
  bins?: number;
  /** 'uniform' = equal-width bins on 0..1; 'quantile' = equal-mass bins cut only between distinct scores. Default 'uniform'. */
  strategy?: 'uniform' | 'quantile';
  /** Normal quantile for `ci` (default 1.96). */
  z?: number;
}

const MAX_BINS = 1000;

function calibrationPoints(points: readonly BinaryPoint[]): CleanPoint[] {
  return cleanPoints(points).map((point) => ({ ...point, score: clamp01(point.score) }));
}

function binCountOf(options: ReliabilityOptions): number {
  const requested = options.bins ?? 10;
  return Number.isFinite(requested) ? Math.min(MAX_BINS, Math.max(1, Math.floor(requested))) : 10;
}

function uniformBuckets(points: readonly CleanPoint[], binCount: number): CleanPoint[][] {
  const buckets: CleanPoint[][] = Array.from({ length: binCount }, () => []);
  for (const point of points) {
    // Compare with the computed edges so a score such as 0.3 lands in the same bin as the literal 3 / 10.
    let i = Math.min(binCount - 1, Math.max(0, Math.floor(point.score * binCount)));
    while (i > 0 && point.score < i / binCount) i--;
    while (i < binCount - 1 && point.score >= (i + 1) / binCount) i++;
    (buckets[i] as CleanPoint[]).push(point);
  }
  return buckets;
}

function quantileBuckets(points: readonly CleanPoint[], binCount: number): CleanPoint[][] {
  const sorted = [...points].sort((a, b) => a.score - b.score);
  const mass = sorted.reduce((total, point) => total + point.weight, 0) / binCount;
  const buckets: CleanPoint[][] = [];
  let current: CleanPoint[] = [];
  let cumulative = 0;
  let closed = 0;
  let i = 0;
  while (i < sorted.length) {
    const score = (sorted[i] as CleanPoint).score;
    while (i < sorted.length && (sorted[i] as CleanPoint).score === score) {
      const point = sorted[i] as CleanPoint;
      current.push(point);
      cumulative += point.weight;
      i++;
    }
    const reached = Math.min(binCount, Math.floor(cumulative / mass + 1e-9));
    if (reached > closed) {
      buckets.push(current);
      current = [];
      closed = reached;
    }
  }
  if (current.length > 0) buckets.push(current);
  return buckets;
}

/**
 * Reliability (calibration) bins: for each non-empty bin the mean score against the share of
 * positives actually observed. Empty bins are omitted, so the result can be shorter than `bins`.
 * Scores are clamped to 0..1 first; uniform bins are [lower, upper) with the last bin closed at 1.
 * The same function serves a noul probability (score = P(true), positive = label true) and top-label
 * confidence for a choice (score = confidence, positive = the choice was correct).
 * Empty input gives [].
 */
export function reliabilityBins(
  points: readonly BinaryPoint[],
  options: ReliabilityOptions = {},
): ReliabilityBin[] {
  const clean = calibrationPoints(points);
  if (clean.length === 0) return [];
  const binCount = binCountOf(options);
  const uniform = (options.strategy ?? 'uniform') === 'uniform';
  const buckets = uniform ? uniformBuckets(clean, binCount) : quantileBuckets(clean, binCount);
  const bins: ReliabilityBin[] = [];
  buckets.forEach((bucket, i) => {
    if (bucket.length === 0) return;
    let weight = 0;
    let positive = 0;
    let squares = 0;
    let scoreSum = 0;
    let lowest = Infinity;
    let highest = -Infinity;
    for (const point of bucket) {
      weight += point.weight;
      squares += point.weight * point.weight;
      scoreSum += point.weight * point.score;
      if (point.positive) positive += point.weight;
      lowest = Math.min(lowest, point.score);
      highest = Math.max(highest, point.score);
    }
    bins.push({
      lower: uniform ? i / binCount : lowest,
      upper: uniform ? (i + 1) / binCount : highest,
      count: bucket.length,
      weight,
      meanScore: scoreSum / weight,
      observedRate: positive / weight,
      ci: effectiveWilson(positive, weight, squares, options.z),
    });
  });
  return bins;
}

/**
 * Expected calibration error: sum over bins of (bin weight / total weight) * |observed rate - mean
 * score|. Defaults to 10 uniform bins. Null for empty input.
 */
export function ece(
  points: readonly BinaryPoint[],
  options: ReliabilityOptions = {},
): number | null {
  const bins = reliabilityBins(points, options);
  const total = bins.reduce((sum, bin) => sum + bin.weight, 0);
  if (bins.length === 0 || !(total > 0)) return null;
  return bins.reduce(
    (sum, bin) => sum + (bin.weight / total) * Math.abs(bin.observedRate - bin.meanScore),
    0,
  );
}

/** Maximum calibration error: the largest |observed rate - mean score| over non-empty bins. Null for empty input. */
export function mce(
  points: readonly BinaryPoint[],
  options: ReliabilityOptions = {},
): number | null {
  const bins = reliabilityBins(points, options);
  if (bins.length === 0) return null;
  return Math.max(...bins.map((bin) => Math.abs(bin.observedRate - bin.meanScore)));
}

/** Weighted mean of (score - outcome)^2, with scores clamped to 0..1 and outcome 1 for a positive. Null for empty input. */
export function brierScore(points: readonly BinaryPoint[]): number | null {
  let error = 0;
  let weight = 0;
  for (const point of calibrationPoints(points)) {
    const miss = point.score - (point.positive ? 1 : 0);
    error += point.weight * miss * miss;
    weight += point.weight;
  }
  return weight > 0 ? error / weight : null;
}

/**
 * Weighted mean negative log-likelihood (natural log): -ln(p) for a positive and -ln(1 - p) for a
 * negative, with p clamped to [eps, 1 - eps] (default eps = 1e-15) so a confident miss costs about
 * 34.5 nats instead of infinity. Null for empty input.
 */
export function logLoss(points: readonly BinaryPoint[], eps = 1e-15): number | null {
  const floor = Math.min(0.5, Math.max(Number.MIN_VALUE, Number.isFinite(eps) ? eps : 1e-15));
  let loss = 0;
  let weight = 0;
  for (const point of calibrationPoints(points)) {
    const p = Math.min(1 - floor, Math.max(floor, point.score));
    loss += point.weight * -Math.log(point.positive ? p : 1 - p);
    weight += point.weight;
  }
  return weight > 0 ? loss / weight : null;
}
