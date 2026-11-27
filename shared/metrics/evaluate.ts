import type { DatasetRecord, DatasetValue } from '../dataset';
import { normalizedScore, type Answer, type Usage } from '../decision/parse';
import type { Question } from '../decision/schema';
import type { LabErrorCode } from '../errors';
import {
  targetLabel,
  type BinaryTarget,
  type EvalTask,
  type MulticlassTarget,
  type MultilabelTarget,
  type OrdinalTarget,
} from '../eval';
import {
  auc,
  averagePrecision,
  bestThresholdBy,
  gainsCurve,
  lift,
  prCurve,
  precisionAtReviewRate,
  recallAtReviewRate,
  rocCurve,
  thresholdSweep,
  type BestThreshold,
  type BinaryPoint,
  type GainsPoint,
  type PrPoint,
  type RocPoint,
  type ThresholdMetrics,
} from './binary';
import {
  brierScore,
  ece,
  logLoss,
  mce,
  reliabilityBins,
  type ReliabilityBin,
  type ReliabilityOptions,
} from './calibration';
import {
  multiclassConfidencePoints,
  multiclassReport,
  ordinalReport,
  type MulticlassPair,
  type MulticlassReport,
  type OrdinalPair,
  type OrdinalReport,
} from './multiclass';
import { multilabelReport, type MultilabelReport, type MultilabelRow } from './multilabel';
import { reweightPoints } from './policy';
import {
  costFromUsage,
  latencyStats,
  tokenTotals,
  type LatencyStats,
  type TokenPrices,
  type TokenTotals,
} from './runtime';
import {
  disparity,
  sliceReport,
  type SliceDisparity,
  type SliceRow,
  type SliceStats,
} from './slices';
import { pearson, spearman, sum } from './stats';

/** One dataset record sent to the model: its answers, keyed by question name, and the call's bookkeeping. */
export interface EvalRow {
  id: string;
  record: DatasetRecord;
  /** Null when the call failed. Such rows count as failed and are left out of every metric. */
  answers: Record<string, Answer> | null;
  error?: { code: LabErrorCode; message: string };
  latencyMs?: number | null;
  usage?: Usage | null;
}

type Scalar = string | number | boolean;
type Cell = DatasetValue | undefined;

const isList = (value: Cell): value is readonly Scalar[] => Array.isArray(value);

/** True for anything but null, undefined, a blank string and an empty list. */
const hasValue = (value: Cell): value is Scalar | readonly Scalar[] =>
  value !== undefined &&
  value !== null &&
  !(typeof value === 'string' && value.trim() === '') &&
  !(isList(value) && value.length === 0);

const NUMBER_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

function numberOf(value: Scalar): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const text = value.trim();
  if (!NUMBER_PATTERN.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

const TRUE_WORDS: ReadonlySet<string> = new Set(['true', 't', 'yes', 'y', '1']);
const FALSE_WORDS: ReadonlySet<string> = new Set(['false', 'f', 'no', 'n', '0']);

function booleanOf(value: Scalar): boolean | null {
  if (typeof value === 'boolean') return value;
  const word = String(value).trim().toLowerCase();
  if (TRUE_WORDS.has(word)) return true;
  if (FALSE_WORDS.has(word)) return false;
  const numeric = numberOf(word);
  if (numeric === 1) return true;
  if (numeric === 0) return false;
  return null;
}

function scalarMatches(value: Scalar, positive: Scalar): boolean {
  const numericPositive = typeof positive === 'string' ? numberOf(positive) : null;
  const target: Scalar = numericPositive ?? positive;
  if (typeof target === 'number') {
    const actual = numberOf(value);
    if (actual !== null) return actual === target;
    const flag = booleanOf(value);
    return flag !== null && (target === 1 || target === 0) && flag === (target === 1);
  }
  const wanted = booleanOf(target);
  if (wanted !== null) return booleanOf(value) === wanted;
  return String(value).trim().toLowerCase() === String(target).trim().toLowerCase();
}

/**
 * Whether a label cell means the positive class. Tolerant on purpose, because labels come from CSV and
 * JSON: strings are trimmed and compared case-insensitively; a boolean positive matches true / false,
 * 1 / 0 (also written 1.0 / 0.0), "true" / "false", "yes" / "no", "y" / "n" and "t" / "f"; a numeric
 * positive compares numerically (so 1, 1.0 and "1" agree, and 1 / 0 also match the boolean words). A
 * list matches when any element does. null, undefined and blank strings never match.
 */
export function matchesPositive(value: Cell, positive: string | number | boolean): boolean {
  if (value === null || value === undefined) return false;
  if (isList(value)) return value.some((item) => scalarMatches(item, positive));
  return scalarMatches(value, positive);
}

function stripQuotes(text: string): string {
  return text.trim().replace(/^["']+|["']+$/g, '');
}

function splitLabels(text: string): unknown[] {
  const trimmed = text.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Not JSON (for example a Python-style list): split it like any other text below.
    }
  }
  const inner = trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed;
  return inner.split(/[|,;]/).map(stripQuotes);
}

/**
 * The labels in a multi-label cell: a list, a JSON array string, or text separated by `|`, `,` or `;`.
 * Entries are trimmed, blanks dropped and repeats removed (first occurrence kept). Anything else
 * (null, undefined, a blank string, an object) gives [].
 */
export function parseLabelList(value: Cell): string[] {
  let items: readonly unknown[];
  if (isList(value)) items = value;
  else if (typeof value === 'string') items = splitLabels(value);
  else if (typeof value === 'number' || typeof value === 'boolean') items = [value];
  else items = [];
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item !== 'string' && typeof item !== 'number' && typeof item !== 'boolean') continue;
    const label = String(item).trim();
    if (label === '' || seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
  }
  return labels;
}

const labelText = (value: Scalar | readonly Scalar[]): string =>
  isList(value) ? value.map(String).join('|') : String(value).trim();

/** Maps a label to the question's own spelling of it (case-insensitive); unknown labels are only trimmed. */
function canonicalizer(options: readonly string[]): (label: string) => string {
  const byLowerCase = new Map<string, string>();
  for (const option of options) {
    const key = option.trim().toLowerCase();
    if (!byLowerCase.has(key)) byLowerCase.set(key, option);
  }
  return (label) => byLowerCase.get(label.trim().toLowerCase()) ?? label.trim();
}

function optionValue(values: Record<string, number>, option: string): number | undefined {
  if (Object.hasOwn(values, option)) return values[option];
  const wanted = option.trim().toLowerCase();
  for (const [key, value] of Object.entries(values)) {
    if (key.trim().toLowerCase() === wanted) return value;
  }
  return undefined;
}

interface Skips {
  labelMissing: number;
  labelInvalid: number;
  answerMissing: number;
  scoreUnavailable: number;
}

const newSkips = (): Skips => ({
  labelMissing: 0,
  labelInvalid: 0,
  answerMissing: 0,
  scoreUnavailable: 0,
});

interface BinaryEntry {
  row: EvalRow;
  point: BinaryPoint;
}

function binaryScore(
  target: BinaryTarget,
  question: Question | undefined,
  answer: Answer,
): number | null {
  switch (answer.type) {
    case 'noul':
      return Number.isFinite(answer.probability) ? answer.probability : null;
    case 'choice': {
      if (!target.positiveOption) return null;
      const probability = optionValue(answer.probabilities, target.positiveOption);
      return probability !== undefined && Number.isFinite(probability) ? probability : null;
    }
    case 'score':
      return normalizedScore(
        answer,
        question?.type === 'score' ? question.criteria.length : undefined,
      );
  }
}

function collectBinary(
  target: BinaryTarget,
  task: EvalTask,
  rows: readonly EvalRow[],
): { entries: BinaryEntry[]; skips: Skips } {
  const question = task.questions[target.question];
  const entries: BinaryEntry[] = [];
  const skips = newSkips();
  for (const row of rows) {
    if (!row.answers) continue;
    const label = row.record[target.labelColumn];
    if (!hasValue(label)) {
      skips.labelMissing++;
      continue;
    }
    const answer = row.answers[target.question];
    if (!answer) {
      skips.answerMissing++;
      continue;
    }
    const score = binaryScore(target, question, answer);
    if (score === null) {
      skips.scoreUnavailable++;
      continue;
    }
    entries.push({ row, point: { score, positive: matchesPositive(label, target.positive) } });
  }
  return { entries, skips };
}

/**
 * The scored cases of a binary target, in row order: `score` is the noul probability, the probability
 * of `positiveOption` for a choice question, or the score rescaled to 0..1 for a score question, and
 * `positive` is whether the label column matches `target.positive` (see `matchesPositive`). Rows
 * that failed, have no label, lack the answer or have an answer without a usable score are left out.
 */
export function targetPoints(
  target: BinaryTarget,
  task: EvalTask,
  rows: readonly EvalRow[],
): BinaryPoint[] {
  return collectBinary(target, task, rows).entries.map((entry) => entry.point);
}

/** The model's score next to the baseline column's score for the same case. */
export interface PairedScores {
  model: BinaryPoint;
  baseline: BinaryPoint;
}

function pairWithBaseline(
  column: string,
  entries: readonly BinaryEntry[],
): { pairs: PairedScores[]; missing: number } {
  const pairs: PairedScores[] = [];
  let missing = 0;
  for (const { row, point } of entries) {
    const cell = row.record[column];
    const value = hasValue(cell) && !isList(cell) ? numberOf(cell) : null;
    if (value === null) {
      missing++;
      continue;
    }
    pairs.push({ model: point, baseline: { score: value, positive: point.positive } });
  }
  return { pairs, missing };
}

function firstBinary(task: EvalTask): { target: BinaryTarget; index: number } | null {
  for (const [index, target] of task.targets.entries()) {
    if (target.kind === 'binary') return { target, index };
  }
  return null;
}

/**
 * Pairs of model and baseline points on the rows both can score, for comparing the two (for example
 * with `pairedBootstrapDifference`). Uses `target`, or the task's first binary target. Empty without
 * a baseline column or a binary target; rows whose baseline cell is not a number are left out.
 */
export function baselinePairs(
  task: EvalTask,
  rows: readonly EvalRow[],
  target?: BinaryTarget,
): PairedScores[] {
  const column = task.baselineColumn;
  const chosen = target ?? firstBinary(task)?.target;
  if (!column || !chosen) return [];
  return pairWithBaseline(column, collectBinary(chosen, task, rows).entries).pairs;
}

function collectMulticlass(target: MulticlassTarget, task: EvalTask, rows: readonly EvalRow[]) {
  const question = task.questions[target.question];
  const options = question?.type === 'choice' ? Object.keys(question.criteria) : [];
  const canonical = canonicalizer(options);
  const pairs: MulticlassPair[] = [];
  const skips = newSkips();
  for (const row of rows) {
    if (!row.answers) continue;
    const label = row.record[target.labelColumn];
    if (!hasValue(label)) {
      skips.labelMissing++;
      continue;
    }
    const answer = row.answers[target.question];
    if (answer?.type !== 'choice') {
      skips.answerMissing++;
      continue;
    }
    pairs.push({
      actual: canonical(labelText(label)),
      predicted: canonical(answer.choice),
      probabilities: answer.probabilities,
    });
  }
  const abstain = target.abstain === undefined ? undefined : canonical(target.abstain);
  return { pairs, options, abstain, skips };
}

function collectOrdinal(target: OrdinalTarget, task: EvalTask, rows: readonly EvalRow[]) {
  const question = task.questions[target.question];
  const levels = question?.type === 'score' ? [...question.criteria] : [];
  const levelByName = new Map<string, number>();
  levels.forEach((name, index) => {
    const key = name.trim().toLowerCase();
    if (!levelByName.has(key)) levelByName.set(key, index);
  });
  const pairs: OrdinalPair[] = [];
  const skips = newSkips();
  for (const row of rows) {
    if (!row.answers) continue;
    const label = row.record[target.labelColumn];
    if (!hasValue(label)) {
      skips.labelMissing++;
      continue;
    }
    const actual = isList(label)
      ? null
      : (numberOf(label) ?? levelByName.get(String(label).trim().toLowerCase()) ?? null);
    if (actual === null) {
      skips.labelInvalid++;
      continue;
    }
    const answer = row.answers[target.question];
    if (answer?.type !== 'score') {
      skips.answerMissing++;
      continue;
    }
    if (!Number.isFinite(answer.score)) {
      skips.scoreUnavailable++;
      continue;
    }
    pairs.push({ actual, predicted: answer.score });
  }
  return { pairs, levels, skips };
}

function collectMultilabel(target: MultilabelTarget, rows: readonly EvalRow[]) {
  const labels = target.labels.map((entry) => entry.label);
  const canonical = canonicalizer(labels);
  const data: MultilabelRow[] = [];
  const skips = newSkips();
  for (const row of rows) {
    if (!row.answers) continue;
    const cell = row.record[target.labelColumn];
    // An empty list or blank cell means "no label applies"; only an absent value is missing.
    if (cell === undefined || cell === null) {
      skips.labelMissing++;
      continue;
    }
    const probabilities: Record<string, number> = {};
    let answered = false;
    for (const entry of target.labels) {
      const answer = row.answers[entry.question];
      if (answer?.type === 'noul' && Number.isFinite(answer.probability)) {
        probabilities[entry.label] = answer.probability;
        answered = true;
      }
    }
    if (!answered) {
      skips.answerMissing++;
      continue;
    }
    data.push({ actual: parseLabelList(cell).map(canonical), probabilities });
  }
  return { labels, rows: data, skips };
}

export interface ReviewRatePoint {
  /** Share of all cases reviewed, taken from the highest scores down. */
  rate: number;
  /** Share of positives found among them. */
  recall: number | null;
  /** Share of the reviewed cases that are positive. */
  precision: number | null;
  /** Precision divided by the overall positive share. */
  lift: number | null;
}

export interface BaseRateSummary {
  baseRate: number;
  /** Average precision as if positives made up `baseRate` of the cases. */
  averagePrecision: number | null;
  /** Rates at the report threshold on the re-weighted cases: precision and flagged share describe production, tpr and fpr are unchanged. */
  atThreshold: ThresholdMetrics | null;
  pr: PrPoint[];
}

interface TargetBase {
  /** Display name of the target. */
  label: string;
  labelColumn: string;
  /** Rows that contributed to the metrics. */
  n: number;
}

export interface BinaryTargetSummary extends TargetBase {
  kind: 'binary';
  question: string;
  /** Question type behind the score: noul and choice give probabilities, score gives a rescaled level (calibration is then left out). */
  source: Question['type'];
  positive: string | number | boolean;
  positiveOption: string | null;
  positives: number;
  negatives: number;
  prevalence: number | null;
  auc: number | null;
  averagePrecision: number | null;
  /** The threshold behind `atThreshold`. */
  threshold: number;
  atThreshold: ThresholdMetrics | null;
  /** Threshold with the best F1 and the rates there (`bestF1.metrics`). */
  bestF1: BestThreshold | null;
  roc: RocPoint[];
  pr: PrPoint[];
  gains: GainsPoint[];
  atReviewRate: ReviewRatePoint[];
  reliability: ReliabilityBin[];
  ece: number | null;
  mce: number | null;
  brier: number | null;
  logLoss: number | null;
  /** Present when `SummaryOptions.baseRate` is set and both classes occur. */
  atBaseRate: BaseRateSummary | null;
}

export interface MulticlassTargetSummary extends TargetBase {
  kind: 'multiclass';
  question: string;
  abstain: string | null;
  report: MulticlassReport | null;
  /** Reliability of the top-label confidence against correctness (see `multiclassConfidencePoints`). */
  reliability: ReliabilityBin[];
  ece: number | null;
  mce: number | null;
}

export interface OrdinalTargetSummary extends TargetBase {
  kind: 'ordinal';
  question: string;
  /** Level names in order, from the question's criteria. */
  levels: string[];
  report: OrdinalReport | null;
}

export interface MultilabelTargetSummary extends TargetBase {
  kind: 'multilabel';
  /** One question per label, in the order of `report.labels`. */
  questions: string[];
  report: MultilabelReport | null;
}

export type TargetSummary =
  BinaryTargetSummary | MulticlassTargetSummary | OrdinalTargetSummary | MultilabelTargetSummary;

export interface SliceColumnSummary {
  column: string;
  threshold: number;
  /** Largest slices first. */
  slices: SliceStats[];
  /** Slices left out of `slices` to keep the export small (the smallest). */
  omittedSlices: number;
  /** Computed over every slice, including the omitted ones. */
  disparity: SliceDisparity;
}

export interface ScoreQuality {
  auc: number | null;
  averagePrecision: number | null;
  atReviewRate: ReviewRatePoint[];
}

export interface BaselineSummary {
  column: string;
  /** Rows scored by both the model and the baseline column. */
  n: number;
  model: ScoreQuality;
  baseline: ScoreQuality;
  /** Rank and linear correlation of the two scores. */
  spearman: number | null;
  pearson: number | null;
}

export interface RunCounts {
  total: number;
  answered: number;
  /** Rows without answers. */
  failed: number;
  /** Failed rows by error code, keys sorted; "unknown" when the row carries no error. */
  errorsByCode: Record<string, number>;
}

export interface CostSummary {
  prices: TokenPrices;
  /** Calls that reported usage and were priced. */
  rows: number;
  total: number;
  perRow: number | null;
}

export type CoverageCode =
  'label_missing' | 'label_invalid' | 'answer_missing' | 'score_unavailable' | 'baseline_missing';

/** Answered rows a target could not use, and why. Only reasons that occurred are listed. */
export interface CoverageNote {
  /** Index into `targets`. */
  target: number;
  code: CoverageCode;
  rows: number;
}

/** Everything an Evaluate view or an export needs from one run. Plain JSON: no Maps, Sets, undefined or non-finite numbers. */
export interface RunSummary {
  /** Shape version, for exports that are imported later. */
  version: 1;
  datasetId: string;
  counts: RunCounts;
  /** One entry per task target, in order. */
  targets: TargetSummary[];
  /** The first binary target by each slice column. */
  slices: SliceColumnSummary[];
  /** The first binary target against `task.baselineColumn`, on the rows both score. */
  baseline: BaselineSummary | null;
  /** Latency of answered rows that report one, in milliseconds. */
  latency: LatencyStats | null;
  /** Tokens over every row that reports usage. */
  tokens: TokenTotals;
  /** Null without prices or without any priced usage. */
  cost: CostSummary | null;
  coverage: CoverageNote[];
}

export interface SummaryOptions {
  /** Cases with a score at or above this are flagged in the threshold metrics and slices. Default 0.5. */
  threshold?: number;
  /** Slices with fewer rows are marked `small` and left out of the disparity figures. Default 20. */
  minSliceCount?: number;
  /** Most slices kept per column, largest first. Default 50. */
  maxSlicesPerColumn?: number;
  /** Most vertices kept on each ROC, PR and gains curve. Default 200. */
  curvePoints?: number;
  /** Default 10. */
  reliabilityBins?: number;
  reliabilityStrategy?: 'uniform' | 'quantile';
  /** Review budgets as shares of all cases in (0, 1]. Default 1%, 2%, 5%, 10% and 20%. */
  reviewRates?: readonly number[];
  /** Positive rate in production, strictly between 0 and 1: adds `atBaseRate` to the binary targets. */
  baseRate?: number;
  /** Adds `cost`. */
  prices?: TokenPrices;
}

const DEFAULT_THRESHOLD = 0.5;
const DEFAULT_CURVE_POINTS = 200;
const DEFAULT_MAX_SLICES = 50;
const DEFAULT_REVIEW_RATES: readonly number[] = [0.01, 0.02, 0.05, 0.1, 0.2];
const MISSING_SLICE = '(missing)';

interface Resolved {
  threshold: number;
  minSliceCount: number | undefined;
  maxSlicesPerColumn: number;
  curvePoints: number;
  reliability: ReliabilityOptions;
  reviewRates: number[];
  baseRate: number | undefined;
  prices: TokenPrices | undefined;
}

const wholeNumberOr = (value: number | undefined, fallback: number): number =>
  value !== undefined && Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;

function resolveOptions(options: SummaryOptions): Resolved {
  const rates = (options.reviewRates ?? DEFAULT_REVIEW_RATES).filter(
    (rate) => Number.isFinite(rate) && rate > 0 && rate <= 1,
  );
  return {
    threshold:
      options.threshold !== undefined && Number.isFinite(options.threshold)
        ? options.threshold
        : DEFAULT_THRESHOLD,
    minSliceCount: options.minSliceCount,
    maxSlicesPerColumn: wholeNumberOr(options.maxSlicesPerColumn, DEFAULT_MAX_SLICES),
    curvePoints: wholeNumberOr(options.curvePoints, DEFAULT_CURVE_POINTS),
    reliability: { bins: options.reliabilityBins, strategy: options.reliabilityStrategy },
    reviewRates: [...new Set(rates)].sort((a, b) => a - b),
    baseRate: options.baseRate,
    prices: options.prices,
  };
}

const metricsAt = (points: readonly BinaryPoint[], threshold: number): ThresholdMetrics | null =>
  thresholdSweep(points, [threshold])[0] ?? null;

function reviewRatePoints(
  points: readonly BinaryPoint[],
  reviewRates: readonly number[],
): ReviewRatePoint[] {
  if (points.length === 0) return [];
  return reviewRates.map((rate) => ({
    rate,
    recall: recallAtReviewRate(points, rate),
    precision: precisionAtReviewRate(points, rate),
    lift: lift(points, rate),
  }));
}

function summarizeBaseRate(
  points: readonly BinaryPoint[],
  baseRate: number | undefined,
  options: Resolved,
): BaseRateSummary | null {
  if (baseRate === undefined) return null;
  const weighted = reweightPoints(points, baseRate);
  if (weighted.length === 0) return null;
  return {
    baseRate,
    averagePrecision: averagePrecision(weighted),
    atThreshold: metricsAt(weighted, options.threshold),
    pr: prCurve(weighted, { maxPoints: options.curvePoints }),
  };
}

function summarizeBinary(
  target: BinaryTarget,
  task: EvalTask,
  points: readonly BinaryPoint[],
  options: Resolved,
): BinaryTargetSummary {
  const source = task.questions[target.question]?.type ?? 'noul';
  const calibrated = source !== 'score';
  const positives = points.filter((point) => point.positive).length;
  const curve = { maxPoints: options.curvePoints };
  return {
    kind: 'binary',
    label: targetLabel(target),
    labelColumn: target.labelColumn,
    n: points.length,
    question: target.question,
    source,
    positive: target.positive,
    positiveOption: target.positiveOption ?? null,
    positives,
    negatives: points.length - positives,
    prevalence: points.length > 0 ? positives / points.length : null,
    auc: auc(points),
    averagePrecision: averagePrecision(points),
    threshold: options.threshold,
    atThreshold: metricsAt(points, options.threshold),
    bestF1: bestThresholdBy(points, 'f1'),
    roc: rocCurve(points, curve),
    pr: prCurve(points, curve),
    gains: gainsCurve(points, curve),
    atReviewRate: reviewRatePoints(points, options.reviewRates),
    reliability: calibrated ? reliabilityBins(points, options.reliability) : [],
    ece: calibrated ? ece(points, options.reliability) : null,
    mce: calibrated ? mce(points, options.reliability) : null,
    brier: calibrated ? brierScore(points) : null,
    logLoss: calibrated ? logLoss(points) : null,
    atBaseRate: summarizeBaseRate(points, options.baseRate, options),
  };
}

function sliceLabel(value: Cell): string {
  if (value === null || value === undefined) return MISSING_SLICE;
  const text = isList(value) ? value.map(String).join(' | ') : String(value).trim();
  return text === '' ? MISSING_SLICE : text;
}

function summarizeSlices(
  task: EvalTask,
  entries: readonly BinaryEntry[],
  options: Resolved,
): SliceColumnSummary[] {
  return [...new Set(task.sliceColumns)].map((column) => {
    const rows: SliceRow[] = entries.map(({ row, point }) => ({
      slice: sliceLabel(row.record[column]),
      score: point.score,
      positive: point.positive,
    }));
    const slices = sliceReport(rows, {
      threshold: options.threshold,
      minCount: options.minSliceCount,
    });
    return {
      column,
      threshold: options.threshold,
      slices: slices.slice(0, options.maxSlicesPerColumn),
      omittedSlices: Math.max(0, slices.length - options.maxSlicesPerColumn),
      disparity: disparity(slices),
    };
  });
}

function scoreQuality(points: readonly BinaryPoint[], options: Resolved): ScoreQuality {
  return {
    auc: auc(points),
    averagePrecision: averagePrecision(points),
    atReviewRate: reviewRatePoints(points, options.reviewRates),
  };
}

function summarizeBaseline(
  column: string,
  pairs: readonly PairedScores[],
  options: Resolved,
): BaselineSummary | null {
  if (pairs.length === 0) return null;
  const model = pairs.map((pair) => pair.model);
  const baseline = pairs.map((pair) => pair.baseline);
  const modelScores = model.map((point) => point.score);
  const baselineScores = baseline.map((point) => point.score);
  return {
    column,
    n: pairs.length,
    model: scoreQuality(model, options),
    baseline: scoreQuality(baseline, options),
    spearman: spearman(modelScores, baselineScores),
    pearson: pearson(modelScores, baselineScores),
  };
}

function noteSkips(notes: CoverageNote[], target: number, skips: Skips): void {
  const reasons: [CoverageCode, number][] = [
    ['label_missing', skips.labelMissing],
    ['label_invalid', skips.labelInvalid],
    ['answer_missing', skips.answerMissing],
    ['score_unavailable', skips.scoreUnavailable],
  ];
  for (const [code, rows] of reasons) {
    if (rows > 0) notes.push({ target, code, rows });
  }
}

function countRows(rows: readonly EvalRow[]): RunCounts {
  const failures = new Map<string, number>();
  let failed = 0;
  for (const row of rows) {
    if (row.answers) continue;
    failed++;
    const code = row.error?.code ?? 'unknown';
    failures.set(code, (failures.get(code) ?? 0) + 1);
  }
  const errorsByCode: Record<string, number> = {};
  for (const code of [...failures.keys()].sort()) errorsByCode[code] = failures.get(code) as number;
  return { total: rows.length, answered: rows.length - failed, failed, errorsByCode };
}

function summarizeCost(
  rows: readonly EvalRow[],
  prices: TokenPrices | undefined,
): CostSummary | null {
  if (!prices) return null;
  const costs: number[] = [];
  for (const row of rows) {
    const cost = costFromUsage(row.usage, prices);
    if (cost !== null) costs.push(cost);
  }
  if (costs.length === 0) return null;
  const total = sum(costs);
  return {
    prices: { inputPerMillion: prices.inputPerMillion, outputPerMillion: prices.outputPerMillion },
    rows: costs.length,
    total,
    perRow: total / costs.length,
  };
}

/** Deep copy that is safe to store as JSON: -0 becomes 0, non-finite numbers become null and undefined properties disappear. */
function jsonSafe(value: unknown): unknown {
  if (typeof value === 'number') return Number.isFinite(value) ? value + 0 : null;
  if (Array.isArray(value)) return value.map((item) => jsonSafe(item) ?? null);
  if (value !== null && typeof value === 'object') {
    const copy: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const safe = jsonSafe(item);
      if (safe !== undefined) copy[key] = safe;
    }
    return copy;
  }
  return typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint'
    ? undefined
    : value;
}

/**
 * Summarises one run against its task: counts, one report per target, the first binary target by each
 * slice column and against the baseline column, latency, tokens and cost. Rows without answers count
 * as failed and are excluded everywhere except `counts` and `tokens`; answered rows a target cannot use
 * are listed in `coverage`. Latency covers answered rows only, so a timeout does not skew the
 * percentiles. Nothing is thrown for empty or degenerate input: unavailable figures are null or [].
 * The result is plain JSON, so `JSON.parse(JSON.stringify(summary))` equals the summary.
 */
export function summarizeRun(
  task: EvalTask,
  rows: readonly EvalRow[],
  options: SummaryOptions = {},
): RunSummary {
  const resolved = resolveOptions(options);
  const targets: TargetSummary[] = [];
  const coverage: CoverageNote[] = [];
  let primary: { index: number; entries: BinaryEntry[] } | null = null;

  for (const [index, target] of task.targets.entries()) {
    switch (target.kind) {
      case 'binary': {
        const { entries, skips } = collectBinary(target, task, rows);
        noteSkips(coverage, index, skips);
        primary ??= { index, entries };
        targets.push(
          summarizeBinary(
            target,
            task,
            entries.map((entry) => entry.point),
            resolved,
          ),
        );
        break;
      }
      case 'multiclass': {
        const { pairs, options: labels, abstain, skips } = collectMulticlass(target, task, rows);
        noteSkips(coverage, index, skips);
        const points = multiclassConfidencePoints(pairs, { abstain });
        targets.push({
          kind: 'multiclass',
          label: targetLabel(target),
          labelColumn: target.labelColumn,
          n: pairs.length,
          question: target.question,
          abstain: abstain ?? null,
          report: multiclassReport(pairs, { labels, abstain }),
          reliability: reliabilityBins(points, resolved.reliability),
          ece: ece(points, resolved.reliability),
          mce: mce(points, resolved.reliability),
        });
        break;
      }
      case 'ordinal': {
        const { pairs, levels, skips } = collectOrdinal(target, task, rows);
        noteSkips(coverage, index, skips);
        targets.push({
          kind: 'ordinal',
          label: targetLabel(target),
          labelColumn: target.labelColumn,
          n: pairs.length,
          question: target.question,
          levels,
          report: ordinalReport(pairs, {
            levelCount: levels.length > 0 ? levels.length : undefined,
          }),
        });
        break;
      }
      case 'multilabel': {
        const { labels, rows: data, skips } = collectMultilabel(target, rows);
        noteSkips(coverage, index, skips);
        targets.push({
          kind: 'multilabel',
          label: targetLabel(target),
          labelColumn: target.labelColumn,
          n: data.length,
          questions: target.labels.map((entry) => entry.question),
          report: multilabelReport(data, { labels, threshold: resolved.threshold }),
        });
        break;
      }
    }
  }

  let baseline: BaselineSummary | null = null;
  if (primary && task.baselineColumn) {
    const { pairs, missing } = pairWithBaseline(task.baselineColumn, primary.entries);
    baseline = summarizeBaseline(task.baselineColumn, pairs, resolved);
    if (missing > 0)
      coverage.push({ target: primary.index, code: 'baseline_missing', rows: missing });
  }

  const answered = rows.filter((row) => row.answers);
  const summary: RunSummary = {
    version: 1,
    datasetId: task.datasetId,
    counts: countRows(rows),
    targets,
    slices: primary ? summarizeSlices(task, primary.entries, resolved) : [],
    baseline,
    latency: latencyStats(
      answered.flatMap((row) => (typeof row.latencyMs === 'number' ? [row.latencyMs] : [])),
    ),
    tokens: tokenTotals(rows.map((row) => row.usage)),
    cost: summarizeCost(rows, resolved.prices),
    coverage,
  };
  return jsonSafe(summary) as RunSummary;
}
