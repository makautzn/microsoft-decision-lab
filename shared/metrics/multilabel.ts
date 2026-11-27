import {
  auc,
  averagePrecision,
  bestThresholdBy,
  confusionAt,
  rates,
  type BinaryPoint,
  type Confusion,
} from './binary';
import { cleanPoints } from './internal';
import { sum } from './stats';

export interface MultilabelRow {
  /** Labels that apply to the case. Labels outside `MultilabelOptions.labels` are ignored. */
  actual: readonly string[];
  /** Probability per label. A label without a finite probability is skipped for that case. */
  probabilities: Record<string, number>;
}

export interface MultilabelOptions {
  labels: readonly string[];
  /** A label is predicted when its probability is at or above this value. Default 0.5. */
  threshold?: number;
}

export interface LabelMetrics {
  label: string;
  /** Cases with a probability for this label. */
  n: number;
  /** Cases where the label applies. */
  support: number;
  prevalence: number | null;
  auc: number | null;
  averagePrecision: number | null;
  /** Precision, recall and F1 at the report threshold; null when undefined (nothing predicted, no positives). */
  precision: number | null;
  recall: number | null;
  f1: number | null;
  /** Threshold with the highest F1 for this label (the higher one on ties); null without both classes. */
  bestF1: { threshold: number; f1: number } | null;
}

export interface MultilabelReport {
  /** Cases supplied. */
  rows: number;
  threshold: number;
  labels: LabelMetrics[];
  /** Unweighted means over the labels where the metric is defined; null when it is defined for none. */
  macroAuc: number | null;
  macroAveragePrecision: number | null;
  macroF1: number | null;
  /** Pooled over every (case, label) decision at the threshold. */
  microPrecision: number | null;
  microRecall: number | null;
  microF1: number | null;
  /** Cases with a probability for every label; subset accuracy and Hamming loss use only these. */
  completeRows: number;
  /** Share of complete cases whose predicted label set equals the actual set exactly; null when none are complete. */
  subsetAccuracy: number | null;
  /** Wrong (case, label) decisions over all (case, label) decisions in complete cases; 0 is perfect. Null when none are complete. */
  hammingLoss: number | null;
}

const DEFAULT_THRESHOLD = 0.5;

function macro(values: readonly (number | null)[]): number | null {
  const defined = values.filter((value): value is number => value !== null);
  return defined.length > 0 ? sum(defined) / defined.length : null;
}

/**
 * Per-label ranking quality and threshold metrics for a multi-label question, plus macro / micro
 * averages, subset accuracy and Hamming loss. Labels are matched exactly. Null when `labels` is
 * empty or there are no rows. Every undefined ratio is null, never NaN.
 */
export function multilabelReport(
  rows: readonly MultilabelRow[],
  options: MultilabelOptions,
): MultilabelReport | null {
  const labels = [...new Set(options.labels)];
  if (labels.length === 0 || rows.length === 0) return null;
  const threshold =
    options.threshold !== undefined && Number.isFinite(options.threshold)
      ? options.threshold
      : DEFAULT_THRESHOLD;
  const actualSets = rows.map((row) => new Set(row.actual));

  const pooled: Confusion = { tp: 0, fp: 0, tn: 0, fn: 0 };
  const perLabel: LabelMetrics[] = labels.map((label) => {
    const points: BinaryPoint[] = [];
    rows.forEach((row, i) => {
      const score = row.probabilities[label];
      if (score === undefined || !Number.isFinite(score)) return;
      points.push({ score, positive: (actualSets[i] as Set<string>).has(label) });
    });
    const confusion = confusionAt(points, threshold);
    pooled.tp += confusion.tp;
    pooled.fp += confusion.fp;
    pooled.tn += confusion.tn;
    pooled.fn += confusion.fn;
    const at = rates(confusion);
    const best = bestThresholdBy(points, 'f1');
    return {
      label,
      n: points.length,
      support: confusion.tp + confusion.fn,
      prevalence: at.prevalence,
      auc: auc(points),
      averagePrecision: averagePrecision(points),
      precision: at.precision,
      recall: at.recall,
      f1: at.f1,
      bestF1: best ? { threshold: best.threshold, f1: best.value } : null,
    };
  });

  let completeRows = 0;
  let subsetHits = 0;
  let wrongDecisions = 0;
  rows.forEach((row, i) => {
    const decided = labels.map((label) => row.probabilities[label]);
    if (!decided.every((probability) => probability !== undefined && Number.isFinite(probability)))
      return;
    completeRows++;
    let wrong = 0;
    labels.forEach((label, j) => {
      const predicted = (decided[j] as number) >= threshold;
      if (predicted !== (actualSets[i] as Set<string>).has(label)) wrong++;
    });
    wrongDecisions += wrong;
    if (wrong === 0) subsetHits++;
  });

  const micro = rates(pooled);
  return {
    rows: rows.length,
    threshold,
    labels: perLabel,
    macroAuc: macro(perLabel.map((entry) => entry.auc)),
    macroAveragePrecision: macro(perLabel.map((entry) => entry.averagePrecision)),
    macroF1: macro(perLabel.map((entry) => entry.f1)),
    microPrecision: micro.precision,
    microRecall: micro.recall,
    microF1: micro.f1,
    completeRows,
    subsetAccuracy: completeRows > 0 ? subsetHits / completeRows : null,
    hammingLoss: completeRows > 0 ? wrongDecisions / (completeRows * labels.length) : null,
  };
}

export interface BandOptions {
  /** Scores below this are rejected. */
  rejectBelow: number;
  /** Scores at or above this are selected; scores in between need review. Must be >= `rejectBelow`. */
  selectFrom: number;
}

export interface BandShare {
  /** Number of cases. */
  count: number;
  /** Total weight (equals `count` without weights). */
  weight: number;
  /** Weight share of all cases. */
  share: number;
  /** Weight of the positive cases (equals their count without weights). */
  positives: number;
  /** positives / weight; null for an empty band. */
  positiveRate: number | null;
}

export interface BandStats {
  reject: BandShare;
  needsReview: BandShare;
  select: BandShare;
  /** Share of cases that were decided (rejected or selected) rather than sent to review. */
  decidedShare: number;
  /** Among decided cases: selected positives plus rejected negatives, over all decided; null when nothing was decided. */
  decidedAccuracy: number | null;
  /** Share of the selected that are positive (the positive rate of the select band). */
  selectPrecision: number | null;
  /** Share of the rejected that are negative. */
  rejectNpv: number | null;
}

/**
 * The reject / needs_review / select pattern: scores below `rejectBelow` are rejected, scores from
 * `selectFrom` up are selected and the middle goes to a person. Reports each band's share and
 * how often the decided cases are right. Null for empty input, a non-finite threshold or
 * `rejectBelow > selectFrom`.
 */
export function bandStats(points: readonly BinaryPoint[], options: BandOptions): BandStats | null {
  const { rejectBelow, selectFrom } = options;
  if (!Number.isFinite(rejectBelow) || !Number.isFinite(selectFrom) || rejectBelow > selectFrom)
    return null;
  const clean = cleanPoints(points);
  if (clean.length === 0) return null;
  const bands = {
    reject: { count: 0, weight: 0, positives: 0 },
    needsReview: { count: 0, weight: 0, positives: 0 },
    select: { count: 0, weight: 0, positives: 0 },
  };
  let total = 0;
  for (const point of clean) {
    const band =
      point.score >= selectFrom
        ? bands.select
        : point.score < rejectBelow
          ? bands.reject
          : bands.needsReview;
    band.count++;
    band.weight += point.weight;
    if (point.positive) band.positives += point.weight;
    total += point.weight;
  }
  const finish = (band: { count: number; weight: number; positives: number }): BandShare => ({
    ...band,
    share: band.weight / total,
    positiveRate: band.weight > 0 ? band.positives / band.weight : null,
  });
  const reject = finish(bands.reject);
  const select = finish(bands.select);
  const decidedWeight = reject.weight + select.weight;
  return {
    reject,
    needsReview: finish(bands.needsReview),
    select,
    decidedShare: decidedWeight / total,
    decidedAccuracy:
      decidedWeight > 0
        ? (select.positives + (reject.weight - reject.positives)) / decidedWeight
        : null,
    selectPrecision: select.positiveRate,
    rejectNpv: reject.positiveRate === null ? null : 1 - reject.positiveRate,
  };
}
