import { useMemo } from 'react';
import {
  evaluatePolicy,
  optimizeBands,
  targetLabel,
  type BandPolicy,
  type BinaryPoint,
  type BinaryTarget,
  type OptimizedBands,
  type PolicyCosts,
  type PolicyOutcome,
  type SavedRun,
} from '@shared/index';
import type { Noun } from '../../eval/results/text';
import {
  compareAtShare,
  compareShare,
  currentScoreData,
  currentScoreWords,
  type CurrentScoreData,
  type CurrentScoreWords,
} from './baseline';
import {
  bandNotice,
  capacityApplication,
  capacityView,
  costContext,
  costReference,
  outcomeView,
  productionPoints,
  toPolicyCosts,
  workloadOf,
  type BandNotice,
  type CapacityApplication,
  type CapacityInput,
  type CapacityView,
  type CostContext,
  type CostFields,
  type OutcomeView,
  type Workload,
} from './policyModel';
import { usePolicyStore } from './policyStore';
import type { PointCounts, ScoredRow } from './scored';
import { sliceTable, type SliceTable } from './sliceBands';
import { buildSummary, type CapacitySummary } from './summary';

export interface PolicyModelInput {
  run: SavedRun;
  target: BinaryTarget;
  /** The rows that have a score and a label for the target, as scored in the run. */
  scored: readonly ScoredRow[];
  /** The points of `scored`, in the same order. */
  points: readonly BinaryPoint[];
  counts: PointCounts;
  noun: Noun;
  /** The fraud share the dataset suggests; null when it has none. */
  suggestedRate: number | null;
  /** The slice column the table breaks down by; null when the task has none. */
  sliceColumn: string | null;
}

/** Everything the page shows, worked out from the run and the settings. Each part is null when it cannot be priced. */
export interface PolicyModel {
  fields: CostFields;
  costs: PolicyCosts;
  bands: BandPolicy;
  baseRate: number;
  capacityInput: CapacityInput;
  /** The scored orders re-weighted to the production fraud share. */
  weighted: BinaryPoint[];
  cheapest: OptimizedBands | null;
  current: PolicyOutcome | null;
  outcome: OutcomeView | null;
  notice: BandNotice;
  context: CostContext | null;
  capacity: CapacityView | null;
  application: CapacityApplication | null;
  workload: Workload | null;
  /** The capacity result with what the page needs to put it into words; null when it cannot be worked out. */
  capacitySummary: CapacitySummary | null;
  currentData: CurrentScoreData | null;
  currentScore: CurrentScoreWords | null;
  slices: SliceTable | null;
  /** The plain text for the clipboard, built when asked for. */
  summary: () => string;
}

/**
 * Works out the page from the saved settings in stages, so that dragging one slider only redoes the stages
 * that depend on it: the cheapest bands wait for the costs or the fraud share, not for the thresholds.
 */
export function usePolicyModel(input: PolicyModelInput): PolicyModel {
  const { run, target, scored, points, counts, noun, suggestedRate, sliceColumn } = input;
  const { task, rows } = run;
  const { values } = usePolicyStore();
  const {
    missedFraud,
    reviewCase,
    falseHold,
    reviewerRecall,
    baseRate,
    reviewFrom,
    holdFrom,
    ordersPerDay,
    reviewsPerDay,
  } = values;

  const fields = useMemo<CostFields>(
    () => ({ missedFraud, reviewCase, falseHold, reviewerRecall }),
    [missedFraud, reviewCase, falseHold, reviewerRecall],
  );
  const costs = useMemo(() => toPolicyCosts(fields), [fields]);
  const bands = useMemo<BandPolicy>(() => ({ reviewFrom, holdFrom }), [reviewFrom, holdFrom]);
  const capacityInput = useMemo<CapacityInput>(
    () => ({ ordersPerDay, reviewsPerDay }),
    [ordersPerDay, reviewsPerDay],
  );

  const weighted = useMemo(() => productionPoints(points, baseRate), [points, baseRate]);
  const cheapest = useMemo(() => optimizeBands(weighted, costs), [weighted, costs]);
  const reference = useMemo(() => costReference(weighted, costs), [weighted, costs]);
  const capacity = useMemo(
    () => capacityView(capacityInput, weighted, costs),
    [capacityInput, weighted, costs],
  );

  const current = useMemo(() => evaluatePolicy(weighted, bands, costs), [weighted, bands, costs]);
  const outcome = useMemo(() => (current ? outcomeView(current) : null), [current]);
  const notice = useMemo(
    () => bandNotice(bands, cheapest ? cheapest.policy : null),
    [bands, cheapest],
  );
  const context = useMemo(
    () => (current && reference ? costContext(current, reference, cheapest) : null),
    [current, reference, cheapest],
  );
  const application = useMemo(
    () => (capacity ? capacityApplication(capacity, bands, weighted, costs) : null),
    [capacity, bands, weighted, costs],
  );
  const workload = useMemo(
    () => (current ? workloadOf(current, capacityInput) : null),
    [current, capacityInput],
  );
  const capacitySummary = useMemo<CapacitySummary | null>(
    () =>
      capacity && workload && outcome
        ? {
            input: capacityInput,
            view: capacity,
            workload,
            cheapest,
            bandsCostPerThousand: outcome.costPerThousand,
          }
        : null,
    [capacity, workload, outcome, capacityInput, cheapest],
  );

  const currentData = useMemo(
    () => currentScoreData(task, rows, target, baseRate, costs),
    [task, rows, target, baseRate, costs],
  );
  const currentScore = useMemo(() => {
    if (!currentData || !workload) return null;
    const chosen = compareShare(workload.personShare, capacity ? capacity.share : null);
    return currentScoreWords(currentData, compareAtShare(currentData, chosen), noun);
  }, [currentData, workload, capacity, noun]);

  const slices = useMemo(
    () =>
      sliceColumn === null
        ? null
        : sliceTable({ scored, column: sliceColumn, baseRate, bands, costs }),
    [scored, sliceColumn, baseRate, bands, costs],
  );

  const summary = (): string => {
    if (!outcome || !context) return '';
    return buildSummary({
      runLabel: run.label,
      mode: run.mode,
      question: targetLabel(target),
      noun,
      counts,
      baseRate,
      runShare: counts.prevalence,
      suggestedRate,
      costs: fields,
      bands,
      outcome,
      context,
      capacity: capacitySummary,
      currentScore,
      slices,
    });
  };

  return {
    fields,
    costs,
    bands,
    baseRate,
    capacityInput,
    weighted,
    cheapest,
    current,
    outcome,
    notice,
    context,
    capacity,
    application,
    workload,
    capacitySummary,
    currentData,
    currentScore,
    slices,
    summary,
  };
}
