import { summarizeRun, type SavedRun, type TokenPrices } from '@shared/index';
import { buildBinaryView } from './binaryView';
import { buildMulticlassView, buildMultilabelView, buildOrdinalView } from './classView';
import { buildOperationsView } from './operationsView';
import { buildSlicesView } from './sliceView';
import { buildRunSummaryView } from './summaryView';
import { entityNoun } from './text';
import type { OperationsView, RunSummaryView, SlicesView, TargetView } from './types';

export const DEFAULT_THRESHOLD = 0.5;
export const DEFAULT_MIN_SLICE_COUNT = 20;
export const DEFAULT_CURVE_POINTS = 200;
export const DEFAULT_RELIABILITY_BINS = 10;
export const DEFAULT_REVIEW_RATES: readonly number[] = [0.01, 0.02, 0.05, 0.1, 0.2];

export interface ResultsOptions {
  /** Rows are flagged when their probability is at least this. Clamped to 0..1; default 0.5. */
  threshold?: number;
  /** Price per million tokens, for the cost estimate. Without it no cost is shown. */
  prices?: TokenPrices;
  /** Slices with fewer rows are hidden. Default 20. */
  minSliceCount?: number;
  curvePoints?: number;
  reliabilityBins?: number;
  /** Review capacities, as shares of all rows, for the review-capacity table. */
  reviewRates?: readonly number[];
}

export interface ResultsView {
  summary: RunSummaryView;
  /** One entry per target of the task, in order. Empty when no row was answered. */
  targets: readonly TargetView[];
  /** Null when the task has no slice columns or nothing was answered. */
  slices: SlicesView | null;
  /** Null when there is nothing to say about speed or cost. */
  operations: OperationsView | null;
  /** The threshold the numbers describe, after clamping. */
  threshold: number;
  /** One sentence for a screen reader after the threshold moves; null without a yes/no target to score. */
  announcement: string | null;
}

/** A usable threshold: not a number becomes the default, and the rest is held to 0..1. */
export function clampThreshold(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_THRESHOLD;
  return Math.min(1, Math.max(0, value));
}

/** A threshold from a slider: held to 0..1 and rounded to a whole percent, so a step never shows as 0.30000000000000004. */
export function snapThreshold(value: number): number {
  return Math.round(clampThreshold(value) * 100) / 100;
}

const wholeNumberOr = (value: number | undefined, fallback: number): number =>
  value !== undefined && Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;

/**
 * Everything the results components draw for one saved run. Pure: the same run and options always give the
 * same view, and nothing here reads the network, the store or the clock.
 */
export function buildResultsView(run: SavedRun, options: ResultsOptions = {}): ResultsView {
  const threshold = clampThreshold(options.threshold ?? DEFAULT_THRESHOLD);
  const minSliceCount = wholeNumberOr(options.minSliceCount, DEFAULT_MIN_SLICE_COUNT);
  const curvePoints = wholeNumberOr(options.curvePoints, DEFAULT_CURVE_POINTS);
  const reliabilityBins = wholeNumberOr(options.reliabilityBins, DEFAULT_RELIABILITY_BINS);
  const { task, rows } = run;
  const noun = entityNoun(task.datasetId);

  const summary = summarizeRun(task, rows, {
    threshold,
    minSliceCount,
    curvePoints,
    reliabilityBins,
    reviewRates: options.reviewRates ?? DEFAULT_REVIEW_RATES,
    ...(options.prices === undefined ? {} : { prices: options.prices }),
  });
  const summaryView = buildRunSummaryView(run, summary);

  const targets: TargetView[] = [];
  if (summaryView.state === 'ready') {
    let primaryTaken = false;
    for (const [index, entry] of summary.targets.entries()) {
      const spec = task.targets[index];
      if (spec === undefined) continue;
      if (entry.kind === 'binary') {
        if (spec.kind !== 'binary') continue;
        targets.push(
          buildBinaryView({
            summary: entry,
            target: spec,
            index,
            task,
            rows,
            primary: !primaryTaken,
            baseline: summary.baseline,
            noun,
            curvePoints,
          }),
        );
        primaryTaken = true;
      } else if (entry.kind === 'multiclass') {
        targets.push(buildMulticlassView(entry, index, noun));
      } else if (entry.kind === 'ordinal') {
        targets.push(buildOrdinalView(entry, index, noun));
      } else {
        targets.push(buildMultilabelView(entry, index, noun));
      }
    }
  }

  const slices =
    summaryView.state === 'ready'
      ? buildSlicesView({ task, rows, summary, minSliceCount, noun })
      : null;
  const hasSpeedOrCost = summary.latency !== null || summary.tokens.rows > 0;
  const operations =
    summaryView.state === 'ready' || hasSpeedOrCost
      ? buildOperationsView({ summary, mode: run.mode, hasPrice: options.prices !== undefined })
      : null;
  const firstBinary = targets.find((target) => target.kind === 'binary');

  return {
    summary: summaryView,
    targets,
    slices,
    operations,
    threshold,
    announcement: firstBinary?.announcement ?? null,
  };
}
