import type { DatasetRecord, LabError, LabMode, Price, RunConfig } from '@shared/index';
import type { LabClient } from '../../api/client';
import { runEvaluation } from '../../eval/runEvaluation';
import { plannedRowCount } from '../../eval/runSettings';
import { EMPTY_PROGRESS, sumProgress } from './batch';
import {
  enabledStages,
  joinStageRuns,
  type ChainConfig,
  type ScreeningReading,
  type StageRunInput,
} from './chain';
import {
  IDLE_BATCH,
  IDLE_SUMMARIES,
  getPipeline,
  onPipelineReset,
  patchPipeline,
  type BatchResult,
  type BatchStageStatus,
} from './pipelineStore';
import type { StagePlan, StageTask } from './plan';
import { STAGE_DEFINITIONS, type PipelinePreset } from './presets';
import { buildSummaryRequest } from './summaryPrompt';
import type { SummarySample } from './summaryProjection';

/**
 * "Run on a sample": every stage is asked for every order of the sample, one stage after the other, with the
 * same evaluation engine as the Evaluate tab and the same orders for each stage. The saved answers are then
 * joined by order, so the chain can be replayed with other thresholds or another stage order without new calls.
 */

export interface BatchArgs {
  client: Pick<LabClient, 'decide'>;
  mode: LabMode;
  preset: PipelinePreset;
  plan: StagePlan;
  chain: ChainConfig;
  records: readonly DatasetRecord[];
  config: RunConfig;
  budgetUsd: number | null;
  /** The price of a Decision call. Without it nothing is costed and the budget has no effect. */
  price: Price | null;
}

let batchController: AbortController | null = null;
let summaryController: AbortController | null = null;

onPipelineReset(() => {
  batchController?.abort();
  batchController = null;
  summaryController?.abort();
  summaryController = null;
});

export const isBatchRunning = (): boolean => getPipeline().batch.status === 'running';

/** The stages in the order they are asked: the enabled ones in chain order first, so an early stop keeps the ones that matter. */
export function askOrder(chain: ChainConfig, plan: StagePlan): StageTask[] {
  const enabled = enabledStages(chain).flatMap(({ kind }) =>
    plan.tasks.filter((entry) => entry.stage === kind),
  );
  return [...enabled, ...plan.tasks.filter((entry) => !enabled.includes(entry))];
}

export function cancelBatch(): void {
  batchController?.abort();
}

/** Takes the result off the page. A run in progress is kept. */
export function clearBatch(): void {
  if (isBatchRunning()) return;
  patchPipeline({ batch: IDLE_BATCH, summaries: IDLE_SUMMARIES });
}

/** Asks every stage for every order of the sample. Resolves with what the run left, or null when it did not start. */
export async function startBatch(args: BatchArgs): Promise<BatchResult | null> {
  const { client, mode, preset, plan, chain, records, config, budgetUsd, price } = args;
  if (
    isBatchRunning() ||
    plan.problems.length > 0 ||
    plan.tasks.length === 0 ||
    records.length === 0
  )
    return null;

  const own = new AbortController();
  batchController = own;
  const live = (): boolean => batchController === own;

  const ordered = askOrder(chain, plan);
  const planned = plannedRowCount(config, records.length);
  const stages: BatchStageStatus[] = ordered.map((entry) => ({
    kind: entry.stage,
    state: 'waiting',
    progress: { ...EMPTY_PROGRESS },
  }));
  const show = (): void => {
    patchPipeline({
      batch: {
        status: 'running',
        stages: stages.map((stage) => ({ ...stage })),
        planned,
        result: null,
      },
    });
  };
  summaryController?.abort();
  summaryController = null;
  patchPipeline({ summaries: IDLE_SUMMARIES });
  show();

  const runs: StageRunInput[] = [];
  let spent = 0;
  let stop: BatchResult['stop'] = null;
  let firstError: BatchResult['firstError'] = null;

  for (const [index, entry] of ordered.entries()) {
    const stage = stages[index];
    if (!stage) break;
    const remaining = budgetUsd === null ? null : budgetUsd - spent;
    if (price !== null && remaining !== null && remaining <= 0) {
      stop = { reason: 'budget', code: null };
      break;
    }

    stage.state = 'running';
    show();
    const definition = STAGE_DEFINITIONS[entry.stage];
    const outcome = await runEvaluation({
      client,
      task: entry.task,
      records,
      mode,
      config,
      label: `Pipeline ${preset.title}: ${definition.name}`.slice(0, 200),
      scenarioId: definition.scenarioId,
      ...(price ? { price, budgetUsd: remaining } : {}),
      signal: own.signal,
      onProgress: (progress) => {
        if (!live()) return;
        stage.progress = progress;
        show();
      },
    });
    if (!live()) return null;

    stage.state = 'done';
    stage.progress = outcome.counts;
    runs.push({ stage: entry.stage, run: outcome.run });
    spent += outcome.counts.spentUsd ?? 0;
    firstError ??= outcome.firstError;
    if (outcome.stopReason) {
      stop = { reason: outcome.stopReason, code: outcome.stopCode };
      break;
    }
  }

  const result: BatchResult = {
    presetId: preset.id,
    mode,
    planned,
    rows: joinStageRuns(runs),
    asked: runs.map((entry) => entry.stage),
    stop,
    budgetUsd,
    firstError,
    counts: sumProgress(
      stages.filter((stage) => stage.state === 'done').map((stage) => stage.progress),
    ),
  };
  patchPipeline({
    batch: { status: 'finished', stages: stages.map((stage) => ({ ...stage })), planned, result },
  });
  batchController = null;
  return result;
}

/* ------------------------------------------------------------------ summaries */

/** How many orders from the queue "Summarise a few" writes a summary for. */
export const SUMMARY_SAMPLE_SIZE = 5;

export interface SummaryJob {
  id: string;
  bookingText: string;
  readings: ScreeningReading[];
}

export interface SummariseArgs {
  client: Pick<LabClient, 'llm'>;
  jobs: readonly SummaryJob[];
}

export function cancelSummaries(): void {
  summaryController?.abort();
}

export function clearSummaries(): void {
  if (getPipeline().summaries.status !== 'running') patchPipeline({ summaries: IDLE_SUMMARIES });
}

/** Writes the summary for up to five orders of the queue, one after the other, and measures tokens and time. */
export async function summariseQueue({ client, jobs }: SummariseArgs): Promise<void> {
  const chosen = jobs.slice(0, SUMMARY_SAMPLE_SIZE);
  if (getPipeline().summaries.status === 'running' || chosen.length === 0) return;

  const own = new AbortController();
  summaryController = own;
  const samples: SummarySample[] = [];
  const results: { id: string; text: string }[] = [];
  let error: LabError | null = null;
  const show = (status: 'running' | 'finished'): void => {
    patchPipeline({
      summaries: {
        status,
        total: chosen.length,
        samples: [...samples],
        results: [...results],
        error,
      },
    });
  };
  show('running');

  for (const job of chosen) {
    const result = await client.llm(
      buildSummaryRequest({
        bookingText: job.bookingText,
        readings: job.readings,
        orderId: job.id,
      }),
      {
        signal: own.signal,
      },
    );
    if (summaryController !== own) return;
    if (own.signal.aborted || (!result.ok && result.error.code === 'cancelled')) break;
    if (!result.ok) {
      error = result.error;
      break;
    }
    samples.push({
      inputTokens: result.value.usage?.inputTokens ?? null,
      outputTokens: result.value.usage?.outputTokens ?? null,
      ms: result.value.timing.upstreamMs ?? result.value.timing.totalMs,
    });
    results.push({ id: job.id, text: result.value.text });
    show('running');
  }
  summaryController = null;
  show('finished');
}
