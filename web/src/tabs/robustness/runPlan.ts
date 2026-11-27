/**
 * Runs the arms of a robustness plan one after another on the shared evaluation engine. There is one
 * AbortController, one budget spent across every arm, and one stop message: when the connection is wrong
 * the run ends with a single sentence rather than a failed row for every order. No React, no DOM.
 */
import { createRng, defaultRunConfig, hashSeed } from '@shared/index';
import type { LabErrorCode, Price, SavedRun } from '@shared/index';
import type { LabClient } from '../../api/client';
import { describeStop, estimateRun, makeRunId, runEvaluation } from '../../eval/runEvaluation';
import type { RunProgress, StopReason } from '../../eval/runEvaluation';
import { concurrencyCeiling } from '../../eval/runSettings';
import { progressQuarter } from '../../eval/runStatus';
import { formatInteger, formatUsd, plural } from '../../format';
import type { PoolClock } from '../../lib/pool';
import { planSize } from './variants';
import type { RobustnessPlan } from './variants';

/** Requests in flight at once: the lab default, never above what the server allows. */
export function planConcurrency(serverMaxConcurrency: number): number {
  return Math.max(
    1,
    Math.min(defaultRunConfig(0).concurrency, concurrencyCeiling(serverMaxConcurrency)),
  );
}

export interface PlanEstimate {
  orders: number;
  variants: number;
  requests: number;
  /** The input cost of every request; null without a price. Decision returns no output tokens. */
  costUsd: number | null;
  /** True when the estimate is above the budget, so the run will stop before it has covered every request. */
  overBudget: boolean;
}

/** What a plan would send and roughly cost, before it starts. */
export function estimatePlan(
  plan: RobustnessPlan,
  price: Price | null,
  budgetUsd: number | null = null,
): PlanEstimate {
  const size = planSize(plan);
  let costUsd: number | null = null;
  if (price) {
    costUsd = 0;
    for (const arm of plan.arms) {
      const estimate = estimateRun({
        task: arm.task,
        records: arm.records,
        config: { sampleSize: null, seed: null },
        price,
      });
      costUsd += estimate.estimatedUsd ?? 0;
    }
  }
  return {
    ...size,
    costUsd,
    overBudget: costUsd !== null && budgetUsd !== null && costUsd > budgetUsd,
  };
}

/** Progress over the whole plan. Counts add up across the arms that have started. */
export interface PlanProgress {
  /** The arm that is running, from 0. */
  armIndex: number;
  armCount: number;
  armLabel: string;
  /** Requests in the whole plan, and how many have finished. */
  total: number;
  done: number;
  answered: number;
  failed: number;
  recordingMisses: number;
  inputTokens: number;
  outputTokens: number;
  spentUsd: number | null;
}

/** "Wording 1 (2 of 4): 42 of 160 requests, 3 failed, $0.0001". */
export function describePlanProgress(progress: PlanProgress): string {
  const parts = [`${formatInteger(progress.done)} of ${plural(progress.total, 'request')}`];
  if (progress.failed > 0) parts.push(`${formatInteger(progress.failed)} failed`);
  if (progress.spentUsd !== null) parts.push(formatUsd(progress.spentUsd));
  return `${progress.armLabel} (${formatInteger(progress.armIndex + 1)} of ${formatInteger(progress.armCount)}): ${parts.join(', ')}`;
}

export interface ProgressNote {
  /** Hand this back as `previous` with the next update. */
  quarter: number;
  /** What to announce now; null when nothing new has happened. */
  text: string | null;
}

/** What to announce when a run starts. */
export function describeStart(requests: number, variants: number): string {
  return `Run started: ${plural(requests, 'request')} in ${plural(variants, 'variant')}.`;
}

/** An announcement at the start and each time another quarter is done, so a screen reader is not flooded. */
export function announcePlanProgress(
  previous: number | null,
  progress: PlanProgress,
): ProgressNote {
  const quarter = progressQuarter(progress);
  if (previous === null) return { quarter, text: describeStart(progress.total, progress.armCount) };
  if (quarter <= previous) return { quarter: previous, text: null };
  return { quarter, text: `${quarter * 25}% done. ${describePlanProgress(progress)}.` };
}

/** What happened to one arm. `run` is null when the arm never started. */
export interface ArmOutcome {
  armId: string;
  label: string;
  /** Requests the arm was meant to send. */
  planned: number;
  run: SavedRun | null;
  counts: RunProgress | null;
}

export interface PlanOutcome {
  arms: ArmOutcome[];
  /** Why the run ended before every request was sent; null when it covered the whole plan. */
  stopReason: StopReason | null;
  stopCode: LabErrorCode | null;
  /** One sentence for a stopped run; null for a finished one. */
  stopMessage: string | null;
  spentUsd: number | null;
  /** The first request that failed, to show when nothing was answered. */
  firstError: { code: LabErrorCode; message: string } | null;
}

export interface RunPlanOptions {
  client: Pick<LabClient, 'decide'>;
  plan: RobustnessPlan;
  mode: SavedRun['mode'];
  scenarioId: string;
  concurrency: number;
  /** Needed for a budget and for the spend shown while the run goes. */
  price?: Price | null | undefined;
  /** Dollars to spend in total across every arm; ignored without a price. */
  budgetUsd?: number | null | undefined;
  signal?: AbortSignal | undefined;
  onProgress?: ((progress: PlanProgress) => void) | undefined;
  now?: (() => number) | undefined;
  clock?: PoolClock | undefined;
}

interface Totals {
  done: number;
  answered: number;
  failed: number;
  recordingMisses: number;
  inputTokens: number;
  outputTokens: number;
  spentUsd: number;
}

const emptyTotals = (): Totals => ({
  done: 0,
  answered: 0,
  failed: 0,
  recordingMisses: 0,
  inputTokens: 0,
  outputTokens: 0,
  spentUsd: 0,
});

function add(totals: Totals, counts: RunProgress): Totals {
  return {
    done: totals.done + counts.done,
    answered: totals.answered + counts.answered,
    failed: totals.failed + counts.failed,
    recordingMisses: totals.recordingMisses + counts.recordingMisses,
    inputTokens: totals.inputTokens + counts.inputTokens,
    outputTokens: totals.outputTokens + counts.outputTokens,
    spentUsd: totals.spentUsd + (counts.spentUsd ?? 0),
  };
}

/** The sum of the counts of every arm that started. */
export function totalsOf(outcome: Pick<PlanOutcome, 'arms'>): Totals & { planned: number } {
  let totals = emptyTotals();
  let planned = 0;
  for (const arm of outcome.arms) {
    planned += arm.planned;
    if (arm.counts) totals = add(totals, arm.counts);
  }
  return { ...totals, planned };
}

/**
 * Runs the plan's arms in order. An arm never starts after the run was cancelled, the budget was reached, or
 * five requests in a row failed in a way that retrying cannot fix. The recorded rows of an arm that stopped
 * halfway are kept, and so are the finished arms, so the person can still read the partial result.
 */
export async function runPlan(options: RunPlanOptions): Promise<PlanOutcome> {
  const { plan, client, mode, signal } = options;
  const clock = options.now ?? Date.now;
  const startedAt = clock();
  const price = options.price ?? null;
  const budgetUsd = price && options.budgetUsd !== undefined ? options.budgetUsd : null;
  const concurrency = Math.max(1, Math.floor(options.concurrency));
  const total = plan.arms.reduce((sum, arm) => sum + arm.records.length, 0);
  // The ids come from the seeded generator so a run can be repeated exactly; each arm adds its own number.
  const rng = createRng(hashSeed(`${options.scenarioId}:${plan.testId}:${startedAt}`));
  const baseId = makeRunId(startedAt, () => rng.next());

  const arms: ArmOutcome[] = [];
  let finished = emptyTotals();
  let stopReason: StopReason | null = null;
  let stopCode: LabErrorCode | null = null;
  let firstError: PlanOutcome['firstError'] = null;

  for (const [index, arm] of plan.arms.entries()) {
    const planned = arm.records.length;
    if (stopReason === null && signal?.aborted) stopReason = 'cancelled';
    if (stopReason === null && price && budgetUsd !== null && finished.spentUsd >= budgetUsd)
      stopReason = 'budget';
    if (stopReason !== null) {
      arms.push({ armId: arm.id, label: arm.label, planned, run: null, counts: null });
      continue;
    }

    const outcome = await runEvaluation({
      client,
      task: arm.task,
      records: arm.records,
      mode,
      config: { ...defaultRunConfig(planned), concurrency, sampleSize: null, seed: null },
      label: arm.label,
      runId: `${baseId}-a${index + 1}`,
      scenarioId: options.scenarioId,
      ...(price ? { price } : {}),
      ...(budgetUsd !== null ? { budgetUsd: Math.max(0, budgetUsd - finished.spentUsd) } : {}),
      ...(signal ? { signal } : {}),
      ...(options.now ? { now: options.now } : {}),
      ...(options.clock ? { clock: options.clock } : {}),
      onProgress: (current) => {
        const sum = add(finished, current);
        try {
          options.onProgress?.({
            armIndex: index,
            armCount: plan.arms.length,
            armLabel: arm.label,
            total,
            done: sum.done,
            answered: sum.answered,
            failed: sum.failed,
            recordingMisses: sum.recordingMisses,
            inputTokens: sum.inputTokens,
            outputTokens: sum.outputTokens,
            spentUsd: price ? sum.spentUsd : null,
          });
        } catch {
          // A broken listener must not break the run.
        }
      },
    });

    finished = add(finished, outcome.counts);
    firstError ??= outcome.firstError;
    arms.push({
      armId: arm.id,
      label: arm.label,
      planned,
      run: outcome.run,
      counts: outcome.counts,
    });
    if (outcome.stopReason) {
      stopReason = outcome.stopReason;
      stopCode = outcome.stopCode;
    }
  }

  return {
    arms,
    stopReason,
    stopCode,
    stopMessage: stopReason ? describeStop(stopReason, { budgetUsd, code: stopCode }) : null,
    spentUsd: price ? finished.spentUsd : null,
    firstError,
  };
}

/** The runs of an outcome in the order of the plan's arms; null where an arm never started. */
export function runsOf(outcome: Pick<PlanOutcome, 'arms'>): (SavedRun | null)[] {
  return outcome.arms.map((arm) => arm.run);
}

/** One sentence for when the run ends: why it stopped early, if it did, and how many requests were answered. */
export function describeOutcome(outcome: PlanOutcome): string {
  const totals = totalsOf(outcome);
  const counts = [
    `${formatInteger(totals.answered)} of ${plural(totals.planned, 'request')} answered`,
  ];
  if (totals.recordingMisses > 0)
    counts.push(`${formatInteger(totals.recordingMisses)} not in the recordings`);
  const otherFailures = totals.failed - totals.recordingMisses;
  if (otherFailures > 0) counts.push(`${formatInteger(otherFailures)} failed`);
  return `${outcome.stopMessage ?? 'The run finished.'} ${counts.join(', ')}.`;
}
