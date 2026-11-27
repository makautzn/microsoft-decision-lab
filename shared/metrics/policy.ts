import type { BinaryPoint } from './binary';
import { cleanPoints, groupByScore, ratio, type CleanPoint } from './internal';
import { clamp01 } from './stats';

export interface PolicyCosts {
  /** Cost of one fraud that gets through (approved, or reviewed but not caught). */
  missedFraud: number;
  /** Cost of one manual review. */
  reviewCase: number;
  /** Cost of holding (blocking) one legitimate order. */
  falseHold: number;
  /** Share of the fraud in the review queue that the reviewer catches, 0..1. Default 1. */
  reviewerRecall?: number;
}

/**
 * Three actions by score: approve below `reviewFrom`, review from `reviewFrom` up to (not including)
 * `holdFrom`, hold at or above `holdFrom`. A value above 1 means the band is never reached (for
 * example `holdFrom: 1.01` has no hold band); `reviewFrom >= holdFrom` leaves the review band empty.
 */
export interface BandPolicy {
  reviewFrom: number;
  holdFrom: number;
}

/** Weighted cases in a band: `count = positives + negatives`. */
export interface BandCount {
  count: number;
  positives: number;
  negatives: number;
}

export interface BandSet {
  approve: BandCount;
  review: BandCount;
  hold: BandCount;
}

export interface BandOutcome {
  /** Total weighted volume. */
  total: number;
  positives: number;
  negatives: number;
  bands: BandSet;
  /** Share of the volume in each band. */
  shares: { approve: number; review: number; hold: number };
  /** Fraud held plus reviewed fraud times the reviewer recall. */
  fraudCaught: number;
  /** Fraud approved plus reviewed fraud the reviewer misses. */
  fraudMissed: number;
  /** fraudCaught over all fraud; null when there is no fraud. */
  recall: number | null;
  /** Legitimate cases that were held. */
  falseHolds: number;
  /** Held legitimate cases over all legitimate cases; null when there are none. */
  falseHoldRate: number | null;
  /** Fraud share of the review queue; null when it is empty. */
  reviewPrecision: number | null;
  /** Fraud share of the held cases; null when none are held. */
  holdPrecision: number | null;
}

export interface PolicyOutcome extends BandOutcome {
  cost: { missedFraud: number; review: number; falseHold: number; total: number; perCase: number };
}

export interface PolicyOptions {
  /** Re-weight the points so that fraud makes up this share (0 to 1, exclusive) of the volume first. */
  baseRate?: number;
}

interface ResolvedCosts {
  missedFraud: number;
  reviewCase: number;
  falseHold: number;
  reviewerRecall: number;
}

function resolveCosts(costs: PolicyCosts): ResolvedCosts {
  const money = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);
  const recall = costs.reviewerRecall;
  return {
    missedFraud: money(costs.missedFraud),
    reviewCase: money(costs.reviewCase),
    falseHold: money(costs.falseHold),
    reviewerRecall: recall === undefined || !Number.isFinite(recall) ? 1 : clamp01(recall),
  };
}

const emptyBand = (): BandCount => ({ count: 0, positives: 0, negatives: 0 });

function addToBand(band: BandCount, positives: number, negatives: number): void {
  band.positives += positives;
  band.negatives += negatives;
  band.count += positives + negatives;
}

function describeBands(bands: BandSet, reviewerRecall: number): BandOutcome {
  const total = bands.approve.count + bands.review.count + bands.hold.count;
  const positives = bands.approve.positives + bands.review.positives + bands.hold.positives;
  const negatives = bands.approve.negatives + bands.review.negatives + bands.hold.negatives;
  const fraudCaught = bands.hold.positives + reviewerRecall * bands.review.positives;
  return {
    total,
    positives,
    negatives,
    bands,
    shares: {
      approve: bands.approve.count / total,
      review: bands.review.count / total,
      hold: bands.hold.count / total,
    },
    fraudCaught,
    fraudMissed: bands.approve.positives + (1 - reviewerRecall) * bands.review.positives,
    recall: ratio(fraudCaught, positives),
    falseHolds: bands.hold.negatives,
    falseHoldRate: ratio(bands.hold.negatives, negatives),
    reviewPrecision: ratio(bands.review.positives, bands.review.count),
    holdPrecision: ratio(bands.hold.positives, bands.hold.count),
  };
}

function costBreakdown(bands: BandSet, costs: ResolvedCosts): PolicyOutcome['cost'] {
  const missedFraud =
    costs.missedFraud *
    (bands.approve.positives + (1 - costs.reviewerRecall) * bands.review.positives);
  const review = costs.reviewCase * bands.review.count;
  const falseHold = costs.falseHold * bands.hold.negatives;
  const total = missedFraud + review + falseHold;
  const volume = bands.approve.count + bands.review.count + bands.hold.count;
  return { missedFraud, review, falseHold, total, perCase: total / volume };
}

function reweightClean(points: readonly CleanPoint[], baseRate: number): CleanPoint[] | null {
  if (!(baseRate > 0 && baseRate < 1)) return null;
  let positives = 0;
  let negatives = 0;
  for (const point of points) {
    if (point.positive) positives += point.weight;
    else negatives += point.weight;
  }
  if (!(positives > 0) || !(negatives > 0)) return null;
  const total = positives + negatives;
  const positiveFactor = (baseRate * total) / positives;
  const negativeFactor = ((1 - baseRate) * total) / negatives;
  return points.map((point) => ({
    ...point,
    weight: point.weight * (point.positive ? positiveFactor : negativeFactor),
  }));
}

function policyPoints(points: readonly BinaryPoint[], options: PolicyOptions): CleanPoint[] | null {
  const clean = cleanPoints(points);
  if (clean.length === 0) return null;
  return options.baseRate === undefined ? clean : reweightClean(clean, options.baseRate);
}

/**
 * Re-weights points so that positives make up `baseRate` of the total weight (the total weight is
 * kept): positives get w * baseRate / samplePositiveShare and negatives w * (1 - baseRate) /
 * sampleNegativeShare. Precision, AP and flagged shares computed on the result describe the
 * population at that base rate; tpr, fpr and AUC are unchanged. Returns [] when `baseRate` is not
 * strictly between 0 and 1 or the points contain only one class.
 */
export function reweightPoints(points: readonly BinaryPoint[], baseRate: number): BinaryPoint[] {
  const weighted = reweightClean(cleanPoints(points), baseRate);
  return weighted
    ? weighted.map(({ score, positive, weight }) => ({ score, positive, weight }))
    : [];
}

/**
 * Applies a band policy (hold if score >= holdFrom, else review if score >= reviewFrom, else
 * approve) and prices it: missedFraud * (approved fraud + reviewed fraud * (1 - reviewerRecall))
 * + reviewCase * reviewed cases + falseHold * held legitimate cases. Costs that are negative or not
 * finite count as 0. `baseRate` re-weights to that fraud share first. Null for empty input or when
 * the re-weighting is impossible (one class only, or a base rate outside 0..1).
 */
export function evaluatePolicy(
  points: readonly BinaryPoint[],
  policy: BandPolicy,
  costs: PolicyCosts,
  options: PolicyOptions = {},
): PolicyOutcome | null {
  const clean = policyPoints(points, options);
  if (!clean) return null;
  const resolved = resolveCosts(costs);
  const bands: BandSet = { approve: emptyBand(), review: emptyBand(), hold: emptyBand() };
  for (const point of clean) {
    const band =
      point.score >= policy.holdFrom
        ? bands.hold
        : point.score >= policy.reviewFrom
          ? bands.review
          : bands.approve;
    if (point.positive) addToBand(band, point.weight, 0);
    else addToBand(band, 0, point.weight);
  }
  return { ...describeBands(bands, resolved.reviewerRecall), cost: costBreakdown(bands, resolved) };
}

export interface CostCurveOptions extends PolicyOptions {
  /** What a flagged case gets: 'review' (default) or 'hold'. */
  action?: 'review' | 'hold';
}

export interface CostCurvePoint {
  threshold: number;
  /** Share of the volume that is flagged. */
  flaggedShare: number;
  fraudCaught: number;
  fraudMissed: number;
  /** Legitimate cases that were flagged. */
  falseAlarms: number;
  cost: number;
  costPerCase: number;
}

export interface CostCurve {
  points: CostCurvePoint[];
  /** The cheapest point; ties go to the lowest threshold. */
  best: CostCurvePoint;
}

/**
 * Cost of a single threshold (flag when score >= threshold) at `steps + 1` evenly spaced thresholds
 * 0, 1/steps, ..., 1 (steps defaults to 100 and is clamped to 1..1000). Flagged cases are reviewed
 * (default) or held, see `options.action`. Null for empty input.
 */
export function costCurve(
  points: readonly BinaryPoint[],
  costs: PolicyCosts,
  steps = 100,
  options: CostCurveOptions = {},
): CostCurve | null {
  const clean = policyPoints(points, options);
  if (!clean) return null;
  const count = Number.isFinite(steps) ? Math.min(1000, Math.max(1, Math.floor(steps))) : 100;
  const action = options.action ?? 'review';
  const curve: CostCurvePoint[] = [];
  for (let k = 0; k <= count; k++) {
    const threshold = k / count;
    const policy: BandPolicy =
      action === 'hold'
        ? { reviewFrom: threshold, holdFrom: threshold }
        : { reviewFrom: threshold, holdFrom: Infinity };
    const outcome = evaluatePolicy(clean, policy, costs);
    if (!outcome) return null;
    const flagged = action === 'hold' ? outcome.bands.hold : outcome.bands.review;
    curve.push({
      threshold,
      flaggedShare: flagged.count / outcome.total,
      fraudCaught: outcome.fraudCaught,
      fraudMissed: outcome.fraudMissed,
      falseAlarms: flagged.negatives,
      cost: outcome.cost.total,
      costPerCase: outcome.cost.perCase,
    });
  }
  let best = curve[0] as CostCurvePoint;
  for (const point of curve) {
    if (point.cost < best.cost - 1e-9 * Math.max(1, Math.abs(best.cost))) best = point;
  }
  return { points: curve, best };
}

export interface OptimizeBandsOptions extends PolicyOptions {
  /**
   * Candidate cut-offs: a number is a step count (default 100) giving 0, 1/steps, ..., 1 plus one
   * more value just above 1 that switches a band off; an array is used as given (sorted, de-duplicated).
   */
  grid?: number | readonly number[];
  /** Minimum `holdFrom - reviewFrom`. Default 0 (a review band may be empty). */
  minGap?: number;
}

export interface OptimizedBands {
  policy: BandPolicy;
  outcome: PolicyOutcome;
  /** Number of (reviewFrom, holdFrom) pairs priced. */
  evaluated: number;
}

function gridValues(grid: OptimizeBandsOptions['grid']): number[] {
  if (Array.isArray(grid)) {
    return [...new Set((grid as readonly number[]).filter((value) => Number.isFinite(value)))].sort(
      (a, b) => a - b,
    );
  }
  const requested = typeof grid === 'number' && Number.isFinite(grid) ? Math.floor(grid) : 100;
  const steps = Math.min(1000, Math.max(1, requested));
  return Array.from({ length: steps + 2 }, (_, k) => k / steps);
}

/**
 * Exhaustive grid search for the cheapest band policy. Ties are broken towards the safer policy:
 * the lowest `reviewFrom`, then the highest `holdFrom`; a pair only displaces the best one when it
 * is cheaper by more than a 1e-9 relative tolerance. The cut-off grid always includes a value above 1
 * (unless an explicit grid is given), so "no review" and "no hold" are reachable. Null for empty
 * input, an empty grid, or when no pair satisfies `minGap`.
 */
export function optimizeBands(
  points: readonly BinaryPoint[],
  costs: PolicyCosts,
  options: OptimizeBandsOptions = {},
): OptimizedBands | null {
  const clean = policyPoints(points, options);
  const grid = gridValues(options.grid);
  if (!clean || grid.length === 0) return null;
  const resolved = resolveCosts(costs);
  const minGap = Number.isFinite(options.minGap) ? (options.minGap as number) : 0;

  // bucket k holds the points with exactly k grid values at or below their score
  const positiveBuckets = new Array<number>(grid.length + 1).fill(0);
  const negativeBuckets = new Array<number>(grid.length + 1).fill(0);
  for (const point of clean) {
    let low = 0;
    let high = grid.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if ((grid[mid] as number) <= point.score) low = mid + 1;
      else high = mid;
    }
    const buckets = point.positive ? positiveBuckets : negativeBuckets;
    buckets[low] = (buckets[low] as number) + point.weight;
  }
  const prefix = (buckets: readonly number[]): number[] => {
    const running: number[] = [];
    let total = 0;
    for (const value of buckets) {
      total += value;
      running.push(total);
    }
    return running;
  };
  const positiveUpTo = prefix(positiveBuckets);
  const negativeUpTo = prefix(negativeBuckets);
  const totalNegative = negativeUpTo[grid.length] as number;
  const missRate = 1 - resolved.reviewerRecall;

  let best: { i: number; j: number; cost: number } | null = null;
  let evaluated = 0;
  for (let i = 0; i < grid.length; i++) {
    const approvedPositive = positiveUpTo[i] as number;
    for (let j = grid.length - 1; j >= i; j--) {
      if ((grid[j] as number) - (grid[i] as number) < minGap - 1e-12) continue;
      const reviewedPositive = (positiveUpTo[j] as number) - approvedPositive;
      const reviewedNegative = (negativeUpTo[j] as number) - (negativeUpTo[i] as number);
      const heldNegative = totalNegative - (negativeUpTo[j] as number);
      const cost =
        resolved.missedFraud * (approvedPositive + missRate * reviewedPositive) +
        resolved.reviewCase * (reviewedPositive + reviewedNegative) +
        resolved.falseHold * heldNegative;
      evaluated++;
      if (best === null || cost < best.cost - 1e-9 * Math.max(1, Math.abs(best.cost)))
        best = { i, j, cost };
    }
  }
  if (best === null) return null;
  const policy: BandPolicy = {
    reviewFrom: grid[best.i] as number,
    holdFrom: grid[best.j] as number,
  };
  const outcome = evaluatePolicy(clean, policy, costs);
  return outcome ? { policy, outcome, evaluated } : null;
}

export interface CapacityOptions {
  /** Hold at or above this score (default: no hold band). */
  holdFrom?: number;
  /** Share of reviewed fraud the reviewer catches, 0..1. Default 1. */
  reviewerRecall?: number;
}

export interface CapacityOutcome extends BandOutcome {
  /** The requested review share, clamped to 0..1. */
  reviewShare: number;
  /** Hold cut-off used; null when there is no hold band. */
  holdFrom: number | null;
  /** Lowest score that is reviewed (wholly or partly); null when nothing is reviewed. */
  reviewFrom: number | null;
}

/**
 * Fixed review capacity: cases at or above `holdFrom` are held, the best-scoring `reviewShare`
 * (0..1, clamped) of the total weighted volume below that is reviewed, and the rest is approved.
 * A tie group that straddles the capacity limit is split proportionally, so band counts can be
 * fractional. `recall` is the share of all fraud caught. Null for empty input.
 */
export function capacityPolicy(
  points: readonly BinaryPoint[],
  reviewShare: number,
  options: CapacityOptions = {},
): CapacityOutcome | null {
  const clean = cleanPoints(points);
  if (clean.length === 0 || Number.isNaN(reviewShare)) return null;
  const index = groupByScore(clean);
  const total = index.totalPos + index.totalNeg;
  const share = clamp01(reviewShare);
  const quota = share * total;
  const slack = 1e-9 * total;
  const holdFrom =
    options.holdFrom !== undefined && Number.isFinite(options.holdFrom)
      ? options.holdFrom
      : Infinity;
  const recall =
    options.reviewerRecall === undefined || !Number.isFinite(options.reviewerRecall)
      ? 1
      : clamp01(options.reviewerRecall);
  const bands: BandSet = { approve: emptyBand(), review: emptyBand(), hold: emptyBand() };
  let reviewed = 0;
  let reviewFrom: number | null = null;
  let exhausted = false;
  for (const group of index.groups) {
    if (group.score >= holdFrom) {
      addToBand(bands.hold, group.pos, group.neg);
      continue;
    }
    const weight = group.pos + group.neg;
    if (!exhausted && reviewed + weight <= quota + slack) {
      addToBand(bands.review, group.pos, group.neg);
      reviewed += weight;
      reviewFrom = group.score;
      continue;
    }
    const fraction = exhausted ? 0 : Math.max(0, Math.min(1, (quota - reviewed) / weight));
    if (fraction > 0) {
      addToBand(bands.review, group.pos * fraction, group.neg * fraction);
      reviewFrom = group.score;
    }
    addToBand(bands.approve, group.pos * (1 - fraction), group.neg * (1 - fraction));
    exhausted = true;
  }
  return {
    ...describeBands(bands, recall),
    reviewShare: share,
    holdFrom: Number.isFinite(holdFrom) ? holdFrom : null,
    reviewFrom,
  };
}

export interface PrevalenceInput {
  tpr: number | null;
  fpr: number | null;
}

export interface PrevalenceScenario {
  baseRate: number;
  volume: number;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  /** Precision at this base rate: tp / (tp + fp). Null when nothing is flagged. */
  ppv: number | null;
  npv: number | null;
  /** Flagged share of the volume. */
  flaggedShare: number;
  /** False alarms per caught fraud (fp / tp); null when nothing is caught. */
  falseAlarmsPerCatch: number | null;
  alertsPerTenThousand: number;
}

/**
 * What a detector with a given true-positive and false-positive rate does at another base rate:
 * tp = volume * baseRate * tpr, fp = volume * (1 - baseRate) * fpr, and so on. Precision depends on
 * the base rate, tpr and fpr do not. Null when `baseRate` is not strictly between 0 and 1, `volume` is
 * not a positive number, or an input rate is missing or outside 0..1.
 */
export function reweightToPrevalence(
  rates: PrevalenceInput,
  baseRate: number,
  volume = 1_000_000,
): PrevalenceScenario | null {
  const { tpr, fpr } = rates;
  if (tpr === null || fpr === null || !(tpr >= 0 && tpr <= 1) || !(fpr >= 0 && fpr <= 1))
    return null;
  if (!(baseRate > 0 && baseRate < 1) || !(Number.isFinite(volume) && volume > 0)) return null;
  const tp = volume * baseRate * tpr;
  const fn = volume * baseRate * (1 - tpr);
  const fp = volume * (1 - baseRate) * fpr;
  const tn = volume * (1 - baseRate) * (1 - fpr);
  const flaggedShare = (tp + fp) / volume;
  return {
    baseRate,
    volume,
    tp,
    fp,
    fn,
    tn,
    ppv: ratio(tp, tp + fp),
    npv: ratio(tn, tn + fn),
    flaggedShare,
    falseAlarmsPerCatch: ratio(fp, tp),
    alertsPerTenThousand: flaggedShare * 10_000,
  };
}
