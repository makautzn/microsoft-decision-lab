import {
  confusionAt,
  costCurve,
  ece,
  gainsCurve,
  prCurve,
  reliabilityBins,
  type BandPolicy,
  type BinaryPoint,
  type PolicyCosts,
  type ReliabilityBin,
} from '@shared/index';
import { formatInteger } from '../../format';
import type { ChartSeriesInput } from '../../ui/viz/charts';
import type { Noun } from '../../eval/results/text';
import { percentText, percentWords, pointsWords } from './text';

/*
 * The chart kit takes plain x and y series, so the curves from the metrics module are reshaped here.
 * Everything except the calibration view is drawn on the orders re-weighted to the production fraud share.
 */

const MODEL_LABEL = 'Model';
const COST_STEPS = 100;
const GAINS_POINTS = 200;
const PR_POINTS = 300;
const CALIBRATION_BINS = 10;
const EXAMPLE_SCORE = 0.3;
const PER_THOUSAND = 1000;

export interface CostChartData {
  series: ChartSeriesInput[];
  /** The cheapest single review threshold, per 1,000 orders. */
  optimum: { threshold: number; cost: number; label: string };
}

/** Cost per 1,000 orders when everything from one threshold up is reviewed and nothing is held. */
export function costChartData(
  weighted: readonly BinaryPoint[],
  costs: PolicyCosts,
): CostChartData | null {
  const curve = costCurve(weighted, costs, COST_STEPS, { action: 'review' });
  if (!curve) return null;
  return {
    series: [
      {
        id: 'cost',
        label: 'Expected cost per 1,000 orders',
        points: curve.points.map((point) => ({
          x: point.threshold,
          y: point.costPerCase * PER_THOUSAND,
        })),
        tone: 'brand',
      },
    ],
    optimum: {
      threshold: curve.best.threshold,
      cost: curve.best.costPerCase * PER_THOUSAND,
      label: `Cheapest: ${percentText(curve.best.threshold, 0)}`,
    },
  };
}

/** The vertical line for the review threshold in use. Nothing when that threshold is off or outside the chart. */
export function currentReviewMarker(
  reviewFrom: number,
): { threshold: number; label: string } | undefined {
  if (!(reviewFrom >= 0 && reviewFrom <= 1)) return undefined;
  return { threshold: reviewFrom, label: `Review from ${percentText(reviewFrom, 1)}` };
}

/** Share of fraud found against share of orders reviewed, riskiest first. Empty when there is no fraud. */
export function gainsSeries(weighted: readonly BinaryPoint[]): ChartSeriesInput[] {
  const curve = gainsCurve(weighted, { maxPoints: GAINS_POINTS });
  if (curve.length === 0) return [];
  return [
    {
      id: 'model',
      label: MODEL_LABEL,
      points: curve.map((point) => ({ x: point.reviewed, y: point.found })),
      tone: 'brand',
    },
  ];
}

/** The vertical line for the share of orders the team can review. Nothing when capacity is unknown. */
export function capacityMarker(share: number | null): { share: number; label: string } | undefined {
  if (share === null || !Number.isFinite(share) || share < 0 || share > 1) return undefined;
  return { share, label: `Review capacity: ${percentText(share, 1)}` };
}

/** Precision against recall. Empty when only one class is present. */
export function prSeries(weighted: readonly BinaryPoint[]): ChartSeriesInput[] {
  const curve = prCurve(weighted, { maxPoints: PR_POINTS });
  if (curve.length === 0) return [];
  return [
    {
      id: 'model',
      label: MODEL_LABEL,
      points: curve.map((point) => ({ x: point.recall, y: point.precision })),
      tone: 'brand',
    },
  ];
}

/** Where the current bands sit on the precision-recall curve, counting every order sent to a person as flagged. */
export function operatingPoint(
  weighted: readonly BinaryPoint[],
  bands: BandPolicy,
): { recall: number; precision: number; label: string } | undefined {
  const threshold = Math.min(bands.reviewFrom, bands.holdFrom);
  if (!(threshold <= 1)) return undefined;
  const { tp, fp, fn } = confusionAt(weighted, threshold);
  if (!(tp + fp > 0) || !(tp + fn > 0)) return undefined;
  return {
    recall: tp / (tp + fn),
    precision: tp / (tp + fp),
    label: `Your bands: from ${percentText(threshold, 0)}`,
  };
}

export interface CalibrationView {
  series: ChartSeriesInput[];
  bins: { predicted: number; count: number }[];
  /** "When the model says about 32 percent, about 28 percent of those 120 orders were fraud in this run." */
  example: string | null;
  /** The expected calibration error in words. */
  error: string | null;
}

function nearestBin(bins: readonly ReliabilityBin[], score: number): ReliabilityBin | null {
  let nearest: ReliabilityBin | null = null;
  for (const bin of bins) {
    if (nearest === null || Math.abs(bin.meanScore - score) < Math.abs(nearest.meanScore - score))
      nearest = bin;
  }
  return nearest;
}

/** One bin in words; a bin with a single order says what happened to it rather than quoting a share of one. */
function calibrationExample(bin: ReliabilityBin, noun: Noun): string {
  const says = `When the model says about ${percentWords(bin.meanScore, 0)}`;
  if (bin.count === 1) {
    return `${says}, the 1 ${noun.one} scored near that ${bin.observedRate >= 0.5 ? 'was' : 'was not'} fraud in this run.`;
  }
  return `${says}, about ${percentWords(bin.observedRate, 0)} of those ${formatInteger(bin.count)} ${noun.many} were fraud in this run.`;
}

/** Calibration on the orders as scored in the run: the model's stated probability against how often it was right. */
export function calibrationView(
  points: readonly BinaryPoint[],
  noun: Noun,
): CalibrationView | null {
  const bins = reliabilityBins(points, { bins: CALIBRATION_BINS });
  if (bins.length === 0) return null;
  const near = nearestBin(bins, EXAMPLE_SCORE);
  const error = ece(points, { bins: CALIBRATION_BINS });
  return {
    series: [
      {
        id: 'model',
        label: MODEL_LABEL,
        points: bins.map((bin) => ({ x: bin.meanScore, y: bin.observedRate })),
        tone: 'brand',
      },
    ],
    bins: bins.map((bin) => ({ predicted: bin.meanScore, count: bin.count })),
    example: near ? calibrationExample(near, noun) : null,
    error:
      error === null
        ? null
        : `Expected calibration error is ${pointsWords(error)}: on average, the probability the model states is that far from the share of ${noun.many} that were fraud.`,
  };
}

const SHARE_GAP = 1.5;

/** Why this view does not move with the fraud share, and what that means when the run is richer or poorer in fraud than production. */
export function calibrationShareNote(runShare: number | null, productionShare: number): string {
  const base =
    'This chart uses the orders as scored in this run, so it does not change with the fraud share you set above.';
  if (runShare === null || !(runShare > 0) || !(productionShare > 0)) return base;
  const figures = `This run is ${percentWords(runShare, 1)} fraud and your production share is ${percentWords(productionShare, 1)}`;
  if (runShare > productionShare * SHARE_GAP) {
    return `${base} ${figures}, so in production the same score would usually mean a lower chance of fraud.`;
  }
  if (runShare < productionShare / SHARE_GAP) {
    return `${base} ${figures}, so in production the same score would usually mean a higher chance of fraud.`;
  }
  return base;
}
