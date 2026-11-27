import {
  cleanPoints,
  flaggedGroupCount,
  groupByScore,
  ratio,
  subsample,
  type GroupIndex,
} from './internal';
import { clamp01 } from './stats';

/** One scored case. `positive` marks the event of interest (for example fraud); `weight` defaults to 1. */
export interface BinaryPoint {
  score: number;
  positive: boolean;
  weight?: number;
}

/** Weighted counts: tp/fn are positives that were/were not flagged, fp/tn are negatives that were/were not flagged. */
export interface Confusion {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

/**
 * Confusion counts when every point with `score >= threshold` is predicted positive. Points with a
 * non-finite score or a weight that is not a finite number above 0 are ignored. Empty input gives zeros.
 */
export function confusionAt(points: readonly BinaryPoint[], threshold: number): Confusion {
  const confusion: Confusion = { tp: 0, fp: 0, tn: 0, fn: 0 };
  for (const point of cleanPoints(points)) {
    const flagged = point.score >= threshold;
    if (point.positive) {
      if (flagged) confusion.tp += point.weight;
      else confusion.fn += point.weight;
    } else if (flagged) confusion.fp += point.weight;
    else confusion.tn += point.weight;
  }
  return confusion;
}

/** Every ratio is null when its denominator is 0, never NaN. */
export interface Rates {
  /** Share of positives that are flagged (recall, sensitivity). */
  tpr: number | null;
  /** Alias of `tpr`. */
  recall: number | null;
  /** Share of negatives that are flagged (false alarm rate). */
  fpr: number | null;
  /** Share of positives that are missed. */
  fnr: number | null;
  /** Share of negatives that are not flagged (specificity). */
  tnr: number | null;
  /** Share of flagged cases that are positive (PPV). */
  precision: number | null;
  /** Share of unflagged cases that are negative. */
  npv: number | null;
  accuracy: number | null;
  f1: number | null;
  /** Positive share of all cases. */
  prevalence: number | null;
  /** Flagged share of all cases. */
  flaggedRate: number | null;
  /** (tpr + tnr) / 2. */
  balancedAccuracy: number | null;
  /** Youden's J = tpr - fpr. */
  youden: number | null;
  /** Matthews correlation coefficient; null when a marginal total is 0. */
  mcc: number | null;
}

/** F-beta = (1 + b^2) tp / ((1 + b^2) tp + b^2 fn + fp). Null when the denominator is 0 or `beta` is not finite. */
export function fbeta(confusion: Confusion, beta: number): number | null {
  if (!Number.isFinite(beta)) return null;
  const weight = beta * beta;
  const denominator = (1 + weight) * confusion.tp + weight * confusion.fn + confusion.fp;
  return denominator > 0 ? ((1 + weight) * confusion.tp) / denominator : null;
}

/** All rates for one confusion table. Null fields mark undefined ratios (for example no negatives, nothing flagged). */
export function rates(confusion: Confusion): Rates {
  const { tp, fp, tn, fn } = confusion;
  const positives = tp + fn;
  const negatives = fp + tn;
  const total = positives + negatives;
  const tpr = ratio(tp, positives);
  const fpr = ratio(fp, negatives);
  const tnr = ratio(tn, negatives);
  const mccDenominator = Math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn));
  return {
    tpr,
    recall: tpr,
    fpr,
    fnr: ratio(fn, positives),
    tnr,
    precision: ratio(tp, tp + fp),
    npv: ratio(tn, tn + fn),
    accuracy: ratio(tp + tn, total),
    f1: fbeta(confusion, 1),
    prevalence: ratio(positives, total),
    flaggedRate: ratio(tp + fp, total),
    balancedAccuracy: tpr !== null && tnr !== null ? (tpr + tnr) / 2 : null,
    youden: tpr !== null && fpr !== null ? tpr - fpr : null,
    mcc: mccDenominator > 0 ? (tp * tn - fp * fn) / mccDenominator : null,
  };
}

export type ThresholdMetrics = Confusion & Rates & { threshold: number };

function metricsAt(index: GroupIndex, flaggedGroups: number, threshold: number): ThresholdMetrics {
  const tp = flaggedGroups === 0 ? 0 : (index.cumPos[flaggedGroups - 1] as number);
  const fp = flaggedGroups === 0 ? 0 : (index.cumNeg[flaggedGroups - 1] as number);
  const confusion: Confusion = { tp, fp, fn: index.totalPos - tp, tn: index.totalNeg - fp };
  return { threshold, ...confusion, ...rates(confusion) };
}

export interface CurveOptions {
  /** Keep at most this many vertices (evenly subsampled; first and last are always kept). */
  maxPoints?: number;
}

export interface RocPoint {
  fpr: number;
  tpr: number;
  /** Score of the group that produced this vertex; null for the origin. */
  threshold: number | null;
}

/**
 * ROC vertices from (0, 0) with one vertex per distinct score, highest first (tied scores form one
 * step, never an arbitrary order). Empty when there are no positives or no negatives.
 */
export function rocCurve(points: readonly BinaryPoint[], options: CurveOptions = {}): RocPoint[] {
  const index = groupByScore(cleanPoints(points));
  if (!(index.totalPos > 0) || !(index.totalNeg > 0)) return [];
  const curve: RocPoint[] = [{ fpr: 0, tpr: 0, threshold: null }];
  index.groups.forEach((group, i) => {
    curve.push({
      fpr: (index.cumNeg[i] as number) / index.totalNeg,
      tpr: (index.cumPos[i] as number) / index.totalPos,
      threshold: group.score,
    });
  });
  return subsample(curve, options.maxPoints);
}

export interface PrPoint {
  recall: number;
  precision: number;
  /** Score of the group that produced this vertex; null for the starting vertex. */
  threshold: number | null;
}

/**
 * Precision-recall vertices, one per distinct score (highest first). Follows scikit-learn in
 * starting at recall 0 / precision 1 (threshold null) so the curve always begins at the top left.
 * Empty when there are no positives or no negatives.
 */
export function prCurve(points: readonly BinaryPoint[], options: CurveOptions = {}): PrPoint[] {
  const index = groupByScore(cleanPoints(points));
  if (!(index.totalPos > 0) || !(index.totalNeg > 0)) return [];
  const curve: PrPoint[] = [{ recall: 0, precision: 1, threshold: null }];
  index.groups.forEach((group, i) => {
    const pos = index.cumPos[i] as number;
    const neg = index.cumNeg[i] as number;
    curve.push({
      recall: pos / index.totalPos,
      precision: pos / (pos + neg),
      threshold: group.score,
    });
  });
  return subsample(curve, options.maxPoints);
}

/**
 * Area under the ROC curve as the Mann-Whitney probability that a random positive outscores a
 * random negative; tied pairs count 0.5. Weighted. Null when there are no positives or no negatives.
 */
export function auc(points: readonly BinaryPoint[]): number | null {
  const index = groupByScore(cleanPoints(points));
  if (!(index.totalPos > 0) || !(index.totalNeg > 0)) return null;
  let wins = 0;
  index.groups.forEach((group, i) => {
    const negativesBelow = index.totalNeg - (index.cumNeg[i] as number);
    wins += group.pos * (negativesBelow + 0.5 * group.neg);
  });
  return Math.min(1, wins / (index.totalPos * index.totalNeg));
}

/**
 * Average precision as scikit-learn computes it: the sum over distinct thresholds (highest first)
 * of (recall_n - recall_{n-1}) * precision_n, so ties are one step. Null when there are no
 * positives or no negatives.
 */
export function averagePrecision(points: readonly BinaryPoint[]): number | null {
  const index = groupByScore(cleanPoints(points));
  if (!(index.totalPos > 0) || !(index.totalNeg > 0)) return null;
  let total = 0;
  let previousRecall = 0;
  index.groups.forEach((_, i) => {
    const pos = index.cumPos[i] as number;
    const neg = index.cumNeg[i] as number;
    const recall = pos / index.totalPos;
    total += (recall - previousRecall) * (pos / (pos + neg));
    previousRecall = recall;
  });
  return Math.min(1, total);
}

export interface SweepOptions {
  /** Thresholds to evaluate, kept in the order given (non-finite values are dropped). */
  thresholds?: readonly number[];
  /** Cap for the default thresholds (evenly subsampled, extremes kept). Default 200. */
  maxPoints?: number;
}

const DEFAULT_SWEEP_POINTS = 200;

const isThresholdList = (
  value: readonly number[] | SweepOptions | undefined,
): value is readonly number[] => Array.isArray(value);

/**
 * Confusion counts and rates at each threshold (`score >= threshold` is flagged). By default the
 * thresholds are every distinct score plus 0 and 1, ascending, capped at `maxPoints`. Empty input gives [].
 */
export function thresholdSweep(
  points: readonly BinaryPoint[],
  thresholdsOrOptions?: readonly number[] | SweepOptions,
): ThresholdMetrics[] {
  const index = groupByScore(cleanPoints(points));
  if (index.groups.length === 0) return [];
  const options: SweepOptions = isThresholdList(thresholdsOrOptions)
    ? { thresholds: thresholdsOrOptions }
    : (thresholdsOrOptions ?? {});
  let thresholds: number[];
  if (options.thresholds) {
    thresholds = options.thresholds.filter((value) => Number.isFinite(value));
  } else {
    const distinct = new Set<number>([0, 1]);
    for (const group of index.groups) distinct.add(group.score);
    thresholds = subsample(
      [...distinct].sort((a, b) => a - b),
      options.maxPoints ?? DEFAULT_SWEEP_POINTS,
    );
  }
  return thresholds.map((threshold) =>
    metricsAt(index, flaggedGroupCount(index.groups, threshold), threshold),
  );
}

export type ThresholdCriterion = 'f1' | 'youden' | ((metrics: ThresholdMetrics) => number | null);

export interface BestThreshold {
  threshold: number;
  value: number;
  metrics: ThresholdMetrics;
}

/**
 * The distinct score that maximises a criterion: 'f1', 'youden' (tpr - fpr) or a custom function
 * returning a number (null skips a candidate). Candidates are scanned from the highest score down and
 * only a strictly better value (by more than 1e-12) replaces the best, so ties keep the higher
 * threshold. Null when there are no positives or no negatives, or no candidate has a value.
 */
export function bestThresholdBy(
  points: readonly BinaryPoint[],
  criterion: ThresholdCriterion = 'f1',
): BestThreshold | null {
  const index = groupByScore(cleanPoints(points));
  if (!(index.totalPos > 0) || !(index.totalNeg > 0)) return null;
  const valueOf =
    criterion === 'f1'
      ? (metrics: ThresholdMetrics) => metrics.f1
      : criterion === 'youden'
        ? (metrics: ThresholdMetrics) => metrics.youden
        : criterion;
  let best: BestThreshold | null = null;
  for (const [i, group] of index.groups.entries()) {
    const metrics = metricsAt(index, i + 1, group.score);
    const value = valueOf(metrics);
    if (value === null || !Number.isFinite(value)) continue;
    if (best === null || value > best.value + 1e-12)
      best = { threshold: group.score, value, metrics };
  }
  return best;
}

export interface GainsPoint {
  /** Share of all cases reviewed (0..1). */
  reviewed: number;
  /** Share of all positives found among them (0..1). */
  found: number;
  /** Score of the group that produced this vertex; null for the origin. */
  threshold: number | null;
}

/**
 * Cumulative gains: share of positives found against share of cases reviewed when cases are
 * reviewed in descending score order, one vertex per distinct score from (0, 0). Weighted.
 * Empty when there are no positives.
 */
export function gainsCurve(
  points: readonly BinaryPoint[],
  options: CurveOptions = {},
): GainsPoint[] {
  const index = groupByScore(cleanPoints(points));
  if (!(index.totalPos > 0)) return [];
  const total = index.totalPos + index.totalNeg;
  const curve: GainsPoint[] = [{ reviewed: 0, found: 0, threshold: null }];
  index.groups.forEach((group, i) => {
    curve.push({
      reviewed: ((index.cumPos[i] as number) + (index.cumNeg[i] as number)) / total,
      found: (index.cumPos[i] as number) / index.totalPos,
      threshold: group.score,
    });
  });
  return subsample(curve, options.maxPoints);
}

/**
 * Reviews the top `rate` share of the weighted volume by score. A tie group that straddles the
 * cut-off is split proportionally, which is the expected result of breaking that tie at random and
 * keeps the answer independent of input order.
 */
function reviewTop(index: GroupIndex, rate: number): { found: number; reviewed: number } {
  const total = index.totalPos + index.totalNeg;
  const target = clamp01(rate) * total;
  const slack = 1e-9 * total;
  let reviewed = 0;
  let found = 0;
  for (const group of index.groups) {
    const weight = group.pos + group.neg;
    if (reviewed + weight <= target + slack) {
      reviewed += weight;
      found += group.pos;
      continue;
    }
    const fraction = Math.max(0, (target - reviewed) / weight);
    reviewed += fraction * weight;
    found += fraction * group.pos;
    break;
  }
  return { found, reviewed };
}

/**
 * Share of positives found when the top `rate` share (0..1, clamped) of cases by score is reviewed;
 * ties across the cut-off are split proportionally. Null when there are no positives or `rate` is NaN.
 */
export function recallAtReviewRate(points: readonly BinaryPoint[], rate: number): number | null {
  const index = groupByScore(cleanPoints(points));
  if (!(index.totalPos > 0) || Number.isNaN(rate)) return null;
  return Math.min(1, reviewTop(index, rate).found / index.totalPos);
}

/**
 * Share of the reviewed top `rate` of cases that are positive; ties across the cut-off are split
 * proportionally. Null when nothing is reviewed (rate <= 0), the input is empty or `rate` is NaN.
 */
export function precisionAtReviewRate(points: readonly BinaryPoint[], rate: number): number | null {
  const index = groupByScore(cleanPoints(points));
  if (index.groups.length === 0 || Number.isNaN(rate)) return null;
  const { found, reviewed } = reviewTop(index, rate);
  return reviewed > 0 ? Math.min(1, found / reviewed) : null;
}

/** Precision at the review rate divided by the overall positive share (1 = no better than random). Null when either is undefined. */
export function lift(points: readonly BinaryPoint[], rate: number): number | null {
  const index = groupByScore(cleanPoints(points));
  const total = index.totalPos + index.totalNeg;
  if (!(index.totalPos > 0) || Number.isNaN(rate)) return null;
  const { found, reviewed } = reviewTop(index, rate);
  if (!(reviewed > 0)) return null;
  return found / reviewed / (index.totalPos / total);
}
