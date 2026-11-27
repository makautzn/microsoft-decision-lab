import {
  optimizeBands,
  recallAtReviewRate,
  reweightPoints,
  type BinaryPoint,
  type BinaryTarget,
  type EvalRow,
  type EvalTask,
  type OptimizedBands,
  type PolicyCosts,
} from '@shared/index';
import { countOf, type Noun } from '../../eval/results/text';
import { clampBaseRate } from './fields';
import { bandsText } from './policyModel';
import { baselineScores } from './scored';
import { costGap, formatCost, percentWords, pointsWords } from './text';

/** The review share used when the bands and the capacity both leave nothing for a person to review. */
export const FALLBACK_COMPARE_SHARE = 0.05;

/** What the comparison reports a gap of under this many points as the same. */
const SAME_RECALL = 0.005;

export interface CurrentScoreData {
  /** Orders that have both the model's score and your current score. */
  paired: number;
  /** True when your current score was outside 0 to 1 and was stretched onto that range. */
  rescaled: boolean;
  /** Both sets re-weighted to the production fraud share. Empty when the paired orders hold only one class. */
  model: BinaryPoint[];
  current: BinaryPoint[];
  modelCheapest: OptimizedBands | null;
  currentCheapest: OptimizedBands | null;
}

/** The model and your current score on the orders that have both, each priced with its own cheapest bands. */
export function currentScoreData(
  task: EvalTask,
  rows: readonly EvalRow[],
  target: BinaryTarget,
  baseRate: number,
  costs: PolicyCosts,
): CurrentScoreData | null {
  if (!task.baselineColumn) return null;
  const { pairs, rescaled } = baselineScores(task, rows, target);
  if (pairs.length === 0) return null;
  const rate = clampBaseRate(baseRate);
  const model = reweightPoints(
    pairs.map((pair) => pair.model),
    rate,
  );
  const current = reweightPoints(
    pairs.map((pair) => pair.baseline),
    rate,
  );
  return {
    paired: pairs.length,
    rescaled,
    model,
    current,
    modelCheapest: optimizeBands(model, costs),
    currentCheapest: optimizeBands(current, costs),
  };
}

export type ShareBasis = 'bands' | 'capacity' | 'fallback';

/** The review share both scores are compared at: what the bands send to a person, else the capacity, else a small default. */
export function compareShare(
  bandsShare: number,
  capacityShare: number | null,
): { share: number; basis: ShareBasis } {
  if (bandsShare > 0) return { share: Math.min(1, bandsShare), basis: 'bands' };
  if (capacityShare !== null && capacityShare > 0)
    return { share: Math.min(1, capacityShare), basis: 'capacity' };
  return { share: FALLBACK_COMPARE_SHARE, basis: 'fallback' };
}

export interface ShareComparison {
  share: number;
  basis: ShareBasis;
  /** Share of fraud found when the riskiest `share` of orders is reviewed. */
  modelRecall: number | null;
  currentRecall: number | null;
}

export function compareAtShare(
  data: CurrentScoreData,
  chosen: { share: number; basis: ShareBasis },
): ShareComparison {
  return {
    ...chosen,
    modelRecall: recallAtReviewRate(data.model, chosen.share),
    currentRecall: recallAtReviewRate(data.current, chosen.share),
  };
}

export interface CurrentScoreWords {
  /** How the shared review share was chosen. */
  basis: string;
  recall: string | null;
  cost: string | null;
  notes: string[];
}

const BASIS_TEXT: Record<ShareBasis, string> = {
  bands: 'the share your bands send to a person',
  capacity: 'the share your review capacity covers',
  fallback: 'a default, because your bands send nothing to a person',
};

/** The comparison in plain sentences, shared by the page and the copied summary. */
export function currentScoreWords(
  data: CurrentScoreData,
  comparison: ShareComparison,
  noun: Noun,
): CurrentScoreWords {
  const notes = [
    `Compared on the ${countOf(data.paired, noun)} that have both scores.`,
    'Higher values of your current score are read as higher risk.',
  ];
  if (data.rescaled) {
    notes.push(
      'Your current score was outside 0 to 1, so it was stretched onto that range to place thresholds. That does not change which orders rank highest.',
    );
  }
  notes.push('This is on synthetic records and says nothing about your data.');

  let recall: string | null = null;
  const { modelRecall, currentRecall } = comparison;
  if (modelRecall !== null && currentRecall !== null) {
    const gap = modelRecall - currentRecall;
    const lead = `The model catches ${percentWords(modelRecall)} of fraud and your current score catches ${percentWords(currentRecall)}`;
    recall =
      Math.abs(gap) < SAME_RECALL
        ? `${lead}: about the same.`
        : `${lead}: ${pointsWords(gap)} ${gap > 0 ? 'more' : 'less'} with the model.`;
  }

  let cost: string | null = null;
  const model = data.modelCheapest;
  const current = data.currentCheapest;
  if (model && current) {
    const modelCost = model.outcome.cost.perCase * 1000;
    const currentCost = current.outcome.cost.perCase * 1000;
    const gap = costGap(modelCost, currentCost);
    const lead = `With the cheapest bands for each score, expected cost is ${formatCost(modelCost)} per 1,000 ${noun.many} for the model (${bandsText(model.policy)}) and ${formatCost(currentCost)} for your current score (${bandsText(current.policy)})`;
    cost =
      gap.kind === 'same'
        ? `${lead}: about the same.`
        : `${lead}: ${formatCost(gap.amount)} ${gap.kind} with the model.`;
  }

  return {
    basis: `Review share: ${percentWords(comparison.share, 1)} of ${noun.many}, ${BASIS_TEXT[comparison.basis]}.`,
    recall,
    cost,
    notes,
  };
}
