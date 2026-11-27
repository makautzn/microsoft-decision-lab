import { baselinePairs, prCurve } from '@shared/index';
import type {
  BinaryTarget,
  BinaryTargetSummary,
  EvalRow,
  EvalTask,
  ThresholdMetrics,
} from '@shared/index';
import type { ChartSeriesInput } from '../../ui/viz/charts';
import { formatThreshold } from './text';
import type { MatrixView, PrChartView, ReliabilityChartView, RocChartView } from './types';

/*
 * The chart kit takes plain x/y series and never imports the metrics module, so the curves the summary
 * produces are reshaped here: precision-recall is recall (x) against precision (y), ROC is false positive
 * rate against true positive rate, reliability is mean predicted probability against observed frequency.
 */

export const MODEL_SERIES = 'model';
export const BASELINE_SERIES = 'baseline';
const MODEL_NAME = 'Model';

/** "50% threshold", the name of the marked point. */
const operatingLabel = (threshold: number): string => `${formatThreshold(threshold)} threshold`;

export function modelPrSeries(target: BinaryTargetSummary): ChartSeriesInput {
  return {
    id: MODEL_SERIES,
    label: MODEL_NAME,
    points: target.pr.map((point) => ({ x: point.recall, y: point.precision })),
    tone: 'brand',
  };
}

/**
 * The baseline column's own precision-recall curve on the rows the model also scores, as a dashed
 * neutral line. Null when the task has no baseline column or no row can be paired.
 */
export function baselinePrSeries(
  task: EvalTask,
  rows: readonly EvalRow[],
  target: BinaryTarget,
  maxPoints: number,
): ChartSeriesInput | null {
  const column = task.baselineColumn;
  if (!column) return null;
  const pairs = baselinePairs(task, rows, target);
  const curve = prCurve(
    pairs.map((pair) => pair.baseline),
    { maxPoints },
  );
  if (curve.length === 0) return null;
  return {
    id: BASELINE_SERIES,
    label: `Baseline (${column})`,
    points: curve.map((point) => ({ x: point.recall, y: point.precision })),
    tone: 'neutral',
    line: 'dashed',
  };
}

/** Null when the target has no precision-recall curve, which happens when only one class occurs. */
export function prChartView(
  target: BinaryTargetSummary,
  baseline: ChartSeriesInput | null,
): PrChartView | null {
  if (target.pr.length === 0) return null;
  const at = target.atThreshold;
  const operating =
    at && at.recall !== null && at.precision !== null
      ? { recall: at.recall, precision: at.precision, label: operatingLabel(target.threshold) }
      : null;
  return {
    title: `Precision against recall for ${target.label}`,
    series: baseline ? [modelPrSeries(target), baseline] : [modelPrSeries(target)],
    prevalence: target.prevalence,
    operating,
  };
}

export function rocChartView(target: BinaryTargetSummary): RocChartView | null {
  if (target.roc.length === 0) return null;
  const at = target.atThreshold;
  const operating =
    at && at.fpr !== null && at.tpr !== null
      ? { fpr: at.fpr, tpr: at.tpr, label: operatingLabel(target.threshold) }
      : null;
  return {
    title: `True positive rate against false positive rate for ${target.label}`,
    series: [
      {
        id: MODEL_SERIES,
        label: MODEL_NAME,
        points: target.roc.map((point) => ({ x: point.fpr, y: point.tpr })),
        tone: 'brand',
      },
    ],
    operating,
  };
}

/** Null when there are no bins: no probabilities, or no rows. */
export function reliabilityChartView(
  target: Pick<BinaryTargetSummary, 'label' | 'reliability'>,
  subject: string = target.label,
): ReliabilityChartView | null {
  if (target.reliability.length === 0) return null;
  return {
    title: `Observed frequency against predicted probability for ${subject}`,
    series: [
      {
        id: MODEL_SERIES,
        label: MODEL_NAME,
        points: target.reliability.map((bin) => ({ x: bin.meanScore, y: bin.observedRate })),
        tone: 'brand',
      },
    ],
    bins: target.reliability.map((bin) => ({ predicted: bin.meanScore, count: bin.count })),
  };
}

/** Counts laid out as the matrix component wants them: rows are the actual class, columns the flagged one. */
export function thresholdMatrix(metrics: ThresholdMetrics, title: string): MatrixView {
  return {
    title,
    labels: ['Negative', 'Positive'],
    counts: [
      [metrics.tn, metrics.fp],
      [metrics.fn, metrics.tp],
    ],
    positiveIndex: 1,
  };
}
