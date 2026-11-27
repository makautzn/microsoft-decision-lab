import {
  baselinePairs,
  targetPoints,
  type BinaryPoint,
  type BinaryTarget,
  type DatasetValue,
  type EvalRow,
  type EvalTarget,
  type EvalTask,
  type PairedScores,
} from '@shared/index';
import { SMALL_SAMPLE_ROWS } from './defaults';

export function isBinaryTarget(target: EvalTarget): target is BinaryTarget {
  return target.kind === 'binary';
}

/** The yes or no questions of a task, in task order. Only these can be turned into approve, review and hold. */
export function binaryTargetsOf(task: EvalTask): BinaryTarget[] {
  return task.targets.filter(isBinaryTarget);
}

export type DataStatus = 'ready' | 'no-rows' | 'one-class';

export interface PointCounts {
  scored: number;
  positives: number;
  negatives: number;
  /** Fraud share of the scored orders; null when nothing is scored. */
  prevalence: number | null;
  /** `ready` needs both fraud and legitimate orders. */
  status: DataStatus;
  /** Fewer scored orders than the page trusts without a warning. */
  smallSample: boolean;
}

export function countPoints(points: readonly BinaryPoint[]): PointCounts {
  let positives = 0;
  let negatives = 0;
  for (const point of points) {
    if (point.positive) positives++;
    else negatives++;
  }
  const scored = positives + negatives;
  return {
    scored,
    positives,
    negatives,
    prevalence: scored > 0 ? positives / scored : null,
    status: scored === 0 ? 'no-rows' : positives === 0 || negatives === 0 ? 'one-class' : 'ready',
    smallSample: scored < SMALL_SAMPLE_ROWS,
  };
}

export interface ScoredRow {
  row: EvalRow;
  point: BinaryPoint;
}

/** The rows that have a score and a label for the target, each with its point. Same rows and order as `targetPoints`. */
export function scoredRows(
  target: BinaryTarget,
  task: EvalTask,
  rows: readonly EvalRow[],
): ScoredRow[] {
  const scored: ScoredRow[] = [];
  for (const row of rows) {
    const point = targetPoints(target, task, [row])[0];
    if (point) scored.push({ row, point });
  }
  return scored;
}

export const MISSING_SLICE = '(missing)';

/** The name of a slice value, written the way the Evaluate tab writes it. */
export function sliceLabelOf(value: DatasetValue | undefined): string {
  if (value === null || value === undefined) return MISSING_SLICE;
  const text = Array.isArray(value) ? value.map(String).join(' | ') : String(value).trim();
  return text === '' ? MISSING_SLICE : text;
}

/** The slice columns of a task, each once. */
export function sliceColumnsOf(task: EvalTask): string[] {
  return [...new Set(task.sliceColumns)];
}

export interface RescaledPairs {
  pairs: PairedScores[];
  /** True when the baseline scores were outside 0 to 1 and were stretched onto that range. */
  rescaled: boolean;
}

/** Puts the baseline scores on 0 to 1: left as they are when they already fit, otherwise the lowest becomes 0 and the highest 1. */
export function rescaleBaseline(pairs: readonly PairedScores[]): RescaledPairs {
  let low = Infinity;
  let high = -Infinity;
  for (const pair of pairs) {
    low = Math.min(low, pair.baseline.score);
    high = Math.max(high, pair.baseline.score);
  }
  if (pairs.length === 0 || (low >= 0 && high <= 1)) return { pairs: [...pairs], rescaled: false };
  const span = high - low;
  return {
    pairs: pairs.map((pair) => ({
      model: pair.model,
      baseline: { ...pair.baseline, score: span > 0 ? (pair.baseline.score - low) / span : 0 },
    })),
    rescaled: true,
  };
}

/** The orders that have both the model's score and the baseline score, with the baseline on 0 to 1. */
export function baselineScores(
  task: EvalTask,
  rows: readonly EvalRow[],
  target: BinaryTarget,
): RescaledPairs {
  return rescaleBaseline(baselinePairs(task, rows, target));
}
