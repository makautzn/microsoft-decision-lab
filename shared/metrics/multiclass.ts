import type { BinaryPoint } from './binary';
import { spearman, sum } from './stats';

export interface MulticlassPair {
  actual: string;
  predicted: string;
  /** Probability per option as returned by the model, when available. */
  probabilities?: Record<string, number>;
}

export interface MulticlassOptions {
  /** Class labels in display order. Labels found in the data but not listed are appended, sorted by UTF-16 code unit. */
  labels?: readonly string[];
  /** A predicted label that means "no decision". Those cases are left out of the matrix and count as misses for recall. */
  abstain?: string;
}

export interface ConfusionMatrix {
  labels: string[];
  /** `matrix[i][j]`: answered cases whose actual label is `labels[i]` and predicted label is `labels[j]`. */
  matrix: number[][];
  /** Cases per actual label that were abstained on. */
  abstained: number[];
  /** Cases per actual label, abstentions included (the support). */
  rowTotals: number[];
  /** Answered cases per predicted label. */
  columnTotals: number[];
  total: number;
}

export interface ClassMetrics {
  label: string;
  /** Cases whose actual label is this one (abstentions included). */
  support: number;
  /** Answered cases predicted as this label. */
  predicted: number;
  /** Cases predicted and actual. */
  tp: number;
  /** tp / predicted; null when nothing was predicted as this label. */
  precision: number | null;
  /** tp / support; null when the label never occurs. */
  recall: number | null;
  /** 2 tp / (predicted + support), the harmonic mean of precision and recall; null when both counts are 0. */
  f1: number | null;
}

export interface MulticlassReport {
  /** All cases, abstentions included. */
  total: number;
  answered: number;
  abstained: number;
  /** answered / total. */
  coverage: number;
  correct: number;
  /** correct / total: an abstention is a miss. */
  accuracy: number;
  /** correct / answered; null when every case was abstained on. */
  accuracyAnswered: number | null;
  confusion: ConfusionMatrix;
  classes: ClassMetrics[];
  /** Unweighted mean of the per-class F1 over labels that occur or were predicted. */
  macroF1: number | null;
  /** 2 correct / (answered + total); equals `accuracy` when nothing is abstained. */
  microF1: number;
  /** Per-class F1 weighted by support. */
  weightedF1: number | null;
  /** Share of answered cases (with probabilities) whose actual label is among the two most probable; ties rank against the label. Null without probabilities. */
  top2Accuracy: number | null;
  /** Mean of the highest probability over answered cases with probabilities; null without any. */
  meanTopProbability: number | null;
}

function bump(counts: number[], index: number): void {
  counts[index] = (counts[index] ?? 0) + 1;
}

const finiteProbabilities = (probabilities: Record<string, number>): number[] =>
  Object.values(probabilities).filter((value) => Number.isFinite(value));

function topOf(values: readonly number[]): number {
  let top = -Infinity;
  for (const value of values) if (value > top) top = value;
  return top;
}

/**
 * Accuracy, confusion matrix and per-class precision, recall and F1 for a single-label question.
 * Labels are matched exactly (case-sensitive). `labels` fixes the order and adds classes that never
 * occur; the abstain label is not a class unless some case's actual label is that value.
 * Null for an empty list. Precision, recall and F1 are null (never NaN) when their denominator is 0.
 */
export function multiclassReport(
  pairs: readonly MulticlassPair[],
  options: MulticlassOptions = {},
): MulticlassReport | null {
  if (pairs.length === 0) return null;
  const abstain = options.abstain;
  const isAbstain = (label: string): boolean => abstain !== undefined && label === abstain;
  const actualLabels = new Set(pairs.map((pair) => pair.actual));

  const labels: string[] = [];
  const known = new Set<string>();
  const add = (label: string): void => {
    if (known.has(label)) return;
    known.add(label);
    labels.push(label);
  };
  for (const label of options.labels ?? [])
    if (!isAbstain(label) || actualLabels.has(label)) add(label);
  const extras = new Set<string>();
  for (const pair of pairs) {
    if (!known.has(pair.actual)) extras.add(pair.actual);
    if (!isAbstain(pair.predicted) && !known.has(pair.predicted)) extras.add(pair.predicted);
  }
  for (const label of [...extras].sort()) add(label);

  const position = new Map(labels.map((label, i) => [label, i] as const));
  const size = labels.length;
  const matrix = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const abstained = new Array<number>(size).fill(0);
  let answered = 0;
  let correct = 0;
  let withProbabilities = 0;
  let top2Hits = 0;
  const tops: number[] = [];

  for (const pair of pairs) {
    const row = position.get(pair.actual) as number;
    if (isAbstain(pair.predicted)) {
      bump(abstained, row);
      continue;
    }
    const column = position.get(pair.predicted) as number;
    bump(matrix[row] as number[], column);
    answered++;
    if (row === column) correct++;
    if (!pair.probabilities) continue;
    const values = finiteProbabilities(pair.probabilities);
    if (values.length === 0) continue;
    withProbabilities++;
    tops.push(topOf(values));
    const own = pair.probabilities[pair.actual];
    if (own === undefined || !Number.isFinite(own)) continue;
    const ahead = Object.entries(pair.probabilities).filter(
      ([label, probability]) =>
        label !== pair.actual && Number.isFinite(probability) && probability >= own,
    ).length;
    if (ahead + 1 <= 2) top2Hits++;
  }

  const total = pairs.length;
  const rowTotals = matrix.map((row, i) => sum(row) + (abstained[i] as number));
  const columnTotals = labels.map((_, column) => sum(matrix.map((row) => row[column] as number)));
  const classes: ClassMetrics[] = labels.map((label, i) => {
    const tp = (matrix[i] as number[])[i] as number;
    const support = rowTotals[i] as number;
    const predicted = columnTotals[i] as number;
    return {
      label,
      support,
      predicted,
      tp,
      precision: predicted > 0 ? tp / predicted : null,
      recall: support > 0 ? tp / support : null,
      f1: predicted + support > 0 ? (2 * tp) / (predicted + support) : null,
    };
  });

  const scored = classes.filter((entry) => entry.f1 !== null);
  const supportTotal = sum(classes.map((entry) => entry.support));
  return {
    total,
    answered,
    abstained: total - answered,
    coverage: answered / total,
    correct,
    accuracy: correct / total,
    accuracyAnswered: answered > 0 ? correct / answered : null,
    confusion: { labels, matrix, abstained, rowTotals, columnTotals, total },
    classes,
    macroF1:
      scored.length > 0 ? sum(scored.map((entry) => entry.f1 as number)) / scored.length : null,
    microF1: (2 * correct) / (answered + total),
    weightedF1:
      supportTotal > 0
        ? sum(classes.map((entry) => (entry.f1 ?? 0) * entry.support)) / supportTotal
        : null,
    top2Accuracy: withProbabilities > 0 ? top2Hits / withProbabilities : null,
    meanTopProbability: tops.length > 0 ? sum(tops) / tops.length : null,
  };
}

/**
 * Calibration inputs for a multiclass question: one point per answered case with probabilities,
 * `score` = the probability of the predicted label (the highest one when that label is missing from
 * `probabilities`), `positive` = the prediction was correct. Feed it to `reliabilityBins`, `ece` or
 * `brierScore`. Abstained cases and cases without probabilities are left out.
 */
export function multiclassConfidencePoints(
  pairs: readonly MulticlassPair[],
  options: { abstain?: string } = {},
): BinaryPoint[] {
  const points: BinaryPoint[] = [];
  for (const pair of pairs) {
    if (options.abstain !== undefined && pair.predicted === options.abstain) continue;
    if (!pair.probabilities) continue;
    let score = pair.probabilities[pair.predicted];
    if (score === undefined || !Number.isFinite(score)) {
      const values = finiteProbabilities(pair.probabilities);
      if (values.length === 0) continue;
      score = topOf(values);
    }
    points.push({ score, positive: pair.predicted === pair.actual });
  }
  return points;
}

export interface OrdinalPair {
  /** True level index (0-based). */
  actual: number;
  /** Predicted level, typically the probability-weighted level index (fractional). */
  predicted: number;
}

export interface OrdinalOptions {
  /** Number of levels; rounded predictions are clamped into 0..levelCount-1 and the confusion covers all of them. */
  levelCount?: number;
}

export interface OrdinalConfusion {
  /** Consecutive integer levels covered by the matrix. */
  levels: number[];
  /** `matrix[i][j]`: cases whose rounded actual level is `levels[i]` and rounded predicted level is `levels[j]`. */
  matrix: number[][];
  total: number;
}

export interface OrdinalReport {
  /** Pairs used (pairs with a non-finite value are dropped). */
  n: number;
  /** Mean of |predicted - actual| on the unrounded values. */
  mae: number;
  /** Square root of the mean squared error on the unrounded values. */
  rmse: number;
  /** Mean of predicted - actual: positive means the model leans to higher levels. */
  bias: number;
  /** Share where the rounded predicted level equals the actual level. */
  exactAccuracy: number;
  /** Share where the rounded predicted level is within one level of the actual. */
  within1Accuracy: number;
  /** Rank correlation of actual and predicted (average ranks for ties); null for fewer than 2 pairs or a constant side. */
  spearman: number | null;
  /** Null when the rounded levels span more than {@link MAX_ORDINAL_CONFUSION_LEVELS} (a mis-set label column). */
  confusion: OrdinalConfusion | null;
}

export const MAX_ORDINAL_CONFUSION_LEVELS = 50;

function extent(values: readonly number[]): { low: number; high: number } {
  let low = Infinity;
  let high = -Infinity;
  for (const value of values) {
    if (value < low) low = value;
    if (value > high) high = value;
  }
  return { low, high };
}

/**
 * Error and agreement metrics for an ordered scale. Levels are rounded half up (Math.round) for the
 * exact, within-1 and confusion figures; MAE, RMSE, bias and Spearman use the unrounded values.
 * Null when no pair has two finite values.
 */
export function ordinalReport(
  pairs: readonly OrdinalPair[],
  options: OrdinalOptions = {},
): OrdinalReport | null {
  const valid = pairs.filter(
    (pair) => Number.isFinite(pair.actual) && Number.isFinite(pair.predicted),
  );
  if (valid.length === 0) return null;
  const n = valid.length;
  const errors = valid.map((pair) => pair.predicted - pair.actual);
  const levelCount = options.levelCount;
  const topLevel =
    levelCount !== undefined && Number.isFinite(levelCount) && levelCount >= 1
      ? Math.floor(levelCount) - 1
      : null;

  const actualLevels = valid.map((pair) => Math.round(pair.actual) + 0);
  const predictedLevels = valid.map((pair) => {
    const level = Math.round(pair.predicted) + 0;
    return topLevel === null ? level : Math.min(topLevel, Math.max(0, level));
  });

  const spread = extent([...actualLevels, ...predictedLevels]);
  const low = topLevel === null ? spread.low : Math.min(spread.low, 0);
  const high = topLevel === null ? spread.high : Math.max(spread.high, topLevel);
  let confusion: OrdinalConfusion | null = null;
  if (high - low + 1 <= MAX_ORDINAL_CONFUSION_LEVELS) {
    const levels = Array.from({ length: high - low + 1 }, (_, i) => low + i);
    const matrix = levels.map(() => new Array<number>(levels.length).fill(0));
    actualLevels.forEach((actual, i) =>
      bump(matrix[actual - low] as number[], (predictedLevels[i] as number) - low),
    );
    confusion = { levels, matrix, total: n };
  }

  const exact = actualLevels.filter((actual, i) => actual === predictedLevels[i]).length;
  const within1 = actualLevels.filter(
    (actual, i) => Math.abs(actual - (predictedLevels[i] as number)) <= 1,
  ).length;
  return {
    n,
    mae: sum(errors.map(Math.abs)) / n,
    rmse: Math.sqrt(sum(errors.map((error) => error * error)) / n),
    bias: sum(errors) / n,
    exactAccuracy: exact / n,
    within1Accuracy: within1 / n,
    spearman: spearman(
      valid.map((pair) => pair.actual),
      valid.map((pair) => pair.predicted),
    ),
    confusion,
  };
}
