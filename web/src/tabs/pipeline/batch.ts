import type { Price } from '@shared/index';
import { formatInteger, formatUsd, plural } from '../../format';
import { describeProgress, type RunEstimate, type RunProgress } from '../../eval/runEvaluation';
import {
  QUEUE_OUTCOME,
  nearestLevel,
  type ChainStep,
  type LevelTag,
  type OrderStatus,
} from './chain';
import { DEFAULT_PRIORITY_LEVELS, STAGE_DEFINITIONS } from './presets';

/** Small helpers for the sample run and for describing a path through the chain. No React or DOM code. */

export const EMPTY_PROGRESS: RunProgress = {
  total: 0,
  done: 0,
  answered: 0,
  failed: 0,
  recordingMisses: 0,
  notSent: 0,
  inputTokens: 0,
  outputTokens: 0,
  spentUsd: null,
};

/** The counts of several runs added together. The spend is null only when none of them has one. */
export function sumProgress(parts: readonly RunProgress[]): RunProgress {
  const total = { ...EMPTY_PROGRESS };
  for (const part of parts) {
    total.total += part.total;
    total.done += part.done;
    total.answered += part.answered;
    total.failed += part.failed;
    total.recordingMisses += part.recordingMisses;
    total.notSent += part.notSent;
    total.inputTokens += part.inputTokens;
    total.outputTokens += part.outputTokens;
    if (part.spentUsd !== null) total.spentUsd = (total.spentUsd ?? 0) + part.spentUsd;
  }
  return total;
}

/** The progress of the whole run: the stages added together, against every order of every stage that will be asked. */
export function batchProgress(
  stages: readonly { progress: RunProgress }[],
  planned: number,
): RunProgress {
  return { ...sumProgress(stages.map((stage) => stage.progress)), total: planned * stages.length };
}

/** One stage of the run in words: "Waiting", the counts while it runs, or "Done" with its counts. */
export function stageStatusText(stage: {
  state: 'waiting' | 'running' | 'done';
  progress: RunProgress;
}): string {
  if (stage.state === 'waiting') return 'Waiting';
  const counts = describeProgress(stage.progress);
  return stage.state === 'done' ? `Done, ${counts}` : counts;
}

export interface BatchEstimate {
  /** Stages that will be asked. */
  stages: number;
  /** Orders each stage covers. */
  orders: number;
  /** Requests over all stages. */
  requests: number;
  estimatedInputTokens: number;
  /** The input cost at the price; null without a price. */
  estimatedUsd: number | null;
  warnings: string[];
}

/** The estimates of the stage runs as one. The budget is checked against the total, not stage by stage. */
export function combineEstimates(
  estimates: readonly RunEstimate[],
  budgetUsd: number | null = null,
): BatchEstimate {
  const warnings: string[] = [];
  for (const estimate of estimates) {
    for (const warning of estimate.warnings)
      if (!warnings.includes(warning)) warnings.push(warning);
  }
  const priced = estimates.filter((estimate) => estimate.estimatedUsd !== null);
  const estimatedUsd =
    priced.length === 0
      ? null
      : priced.reduce((sum, estimate) => sum + (estimate.estimatedUsd ?? 0), 0);
  if (budgetUsd !== null && estimatedUsd !== null && estimatedUsd > budgetUsd) {
    warnings.push(
      `The estimate of ${formatUsd(estimatedUsd)} is above your budget of ${formatUsd(budgetUsd)}. The run stops once the spend reaches the budget, so some stages may not be asked for every order.`,
    );
  }
  return {
    stages: estimates.length,
    orders: Math.max(0, ...estimates.map((estimate) => estimate.rows)),
    requests: estimates.reduce((sum, estimate) => sum + estimate.requests, 0),
    estimatedInputTokens: estimates.reduce(
      (sum, estimate) => sum + estimate.estimatedInputTokens,
      0,
    ),
    estimatedUsd,
    warnings,
  };
}

/**
 * What the sample run covers and costs, as one sentence. `recordCount` is the whole dataset.
 * With `replayed` the answers come from a recording, so nothing is sent and there is no cost to state.
 */
export function describeBatchEstimate(
  estimate: BatchEstimate,
  recordCount: number,
  price: Price | null,
  replayed = false,
): string {
  const covered =
    estimate.orders < recordCount
      ? `${formatInteger(estimate.orders)} of ${plural(recordCount, 'order')}`
      : plural(estimate.orders, 'order');
  if (replayed) {
    return `This run covers ${covered} and replays ${plural(estimate.stages, 'stage')} for each. Recorded mode uses saved answers, so nothing is sent or charged.`;
  }
  const sent = `${plural(estimate.requests, 'request')}, about ${plural(estimate.estimatedInputTokens, 'input token')}`;
  const head = `This run covers ${covered} and asks ${plural(estimate.stages, 'stage')} about each: ${sent}`;
  if (estimate.estimatedUsd === null || price === null) return `${head}.`;
  return `${head}, which costs about ${formatUsd(estimate.estimatedUsd)} at ${formatUsd(price.inputPerMillionUsd)} per million input tokens.`;
}

type StepWords = Pick<ChainStep, 'kind' | 'verdict' | 'signal' | 'outcome'>;

/** One stage of a path in words: "Route settled as Released", "Prioritize tagged High", "Guard passed on". */
export function stepWords(
  step: StepWords,
  labels: readonly string[] = DEFAULT_PRIORITY_LEVELS,
): string {
  const name = STAGE_DEFINITIONS[step.kind].name;
  switch (step.verdict) {
    case 'settled':
      return `${name} settled as ${step.outcome ?? 'settled'}`;
    case 'passed':
      return step.kind === 'prioritize' && step.signal !== null
        ? `${name} tagged ${nearestLevel(step.signal, labels).label}`
        : `${name} passed on`;
    case 'unresolved':
      return `${name} had no usable answer`;
  }
}

export interface PathLike {
  steps: readonly StepWords[];
  status: OrderStatus;
  tag: LevelTag | null;
}

/** The whole path of an order: each stage asked, then the investigator queue when no stage settled it. */
export function pathText(
  path: PathLike,
  labels: readonly string[] = DEFAULT_PRIORITY_LEVELS,
): string {
  const parts = path.steps.map((step) => stepWords(step, labels));
  if (path.status === 'queue')
    parts.push(path.tag ? `${QUEUE_OUTCOME} (${path.tag.label})` : QUEUE_OUTCOME);
  return parts.length > 0 ? parts.join('; ') : 'No stage was asked';
}
