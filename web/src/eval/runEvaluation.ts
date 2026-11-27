import {
  DEFAULT_EVAL_SEED,
  RUN_FILE_KIND,
  RUN_FILE_VERSION,
  checkBudget,
  estimateRequestInputTokens,
  planRows,
  sampleCount,
  truncate,
  type BudgetCheck,
  type DatasetRecord,
  type DecideBody,
  type DecideSuccess,
  type EvalTask,
  type LabErrorCode,
  type PlannedRow,
  type Price,
  type RunConfig,
  type SavedRun,
  type SavedRunRow,
  type Usage,
} from '@shared/index';
import type { LabClient } from '../api/client';
import { formatInteger, formatUsd, plural } from '../format';
import { runPool, type PoolClock, type PoolEnd } from '../lib/pool';
import { spendUsd } from './prices';

/**
 * The batch evaluation engine: plan the rows, call Decision for each one with a cap on concurrency, and
 * assemble a `SavedRun`. It has no React or DOM code. The Evaluate tab drives it, and Robustness, Policy,
 * Pipeline and Hybrid reuse it. Failures never throw: a row that failed is a row with an `error`.
 */

/** This many failures in a row, each of a kind that retrying cannot fix, stop the run. */
export const FATAL_STREAK = 5;
/** Codes that mean the connection or the permissions are wrong, so every later row would fail too. */
export const FATAL_CODES: readonly LabErrorCode[] = [
  'unauthorized',
  'forbidden',
  'not_found',
  'credential_unavailable',
  'not_configured',
  'endpoint_rejected',
  'lab_session_invalid',
];

const MAX_LABEL_LENGTH = 200;
const MAX_SCENARIO_ID_LENGTH = 100;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_CONCURRENCY = 64;

export type StopReason = 'cancelled' | 'budget' | 'fatal_errors';

/** Counts while a run is going, and the final counts when it ends. Failed rows include the two kinds below. */
export interface RunProgress {
  /** Rows the plan covers. */
  total: number;
  /** Rows that finished, answered or failed. A row cancelled while it was running is not counted. */
  done: number;
  answered: number;
  failed: number;
  /** Failed rows that had no recording to replay (recorded mode). */
  recordingMisses: number;
  /** Failed rows for which no request was sent, because the record lacks a field the state needs. */
  notSent: number;
  inputTokens: number;
  outputTokens: number;
  /** Input and output tokens at the price given to `runEvaluation`; null without a price. */
  spentUsd: number | null;
}

export interface RunEvaluationOptions {
  client: Pick<LabClient, 'decide'>;
  task: EvalTask;
  /** The whole dataset. `config.sampleSize` and `config.seed` pick the rows that run. */
  records: readonly DatasetRecord[];
  /** The session's mode. It is saved with the run, because replayed answers say nothing about today's model. */
  mode: SavedRun['mode'];
  config: RunConfig;
  /** What the person calls the run. Also sent to the server as the label of each request. */
  label: string;
  runId?: string;
  /** Marks the requests as belonging to a built-in scenario, for the server's recordings. */
  scenarioId?: string;
  /** The price the person pays. Without it no spend is counted and `budgetUsd` has no effect. */
  price?: Price;
  /** Stops starting rows once the spend reaches this many US dollars. Rows already running finish, so the total can be a little higher. */
  budgetUsd?: number | null;
  signal?: AbortSignal;
  onProgress?: (progress: RunProgress) => void;
  /** Milliseconds since the epoch. Replaced in tests. */
  now?: () => number;
  /** Replaced in tests of the requests-per-minute limit. */
  clock?: PoolClock;
}

export interface EvaluationOutcome {
  /** Holds the rows that finished, in planned order. Rows that never started are not in it. */
  run: SavedRun;
  end: PoolEnd;
  /** Why fewer rows than planned finished; null when the run covered every planned row. */
  stopReason: StopReason | null;
  /** The code of the failures that stopped a run with `fatal_errors`; null for every other ending. */
  stopCode: LabErrorCode | null;
  counts: RunProgress;
  /** The first failure, to show when nothing was answered. */
  firstError: { code: LabErrorCode; message: string } | null;
}

/** An id that sorts by time and matches `RUN_ID_PATTERN`, for example `run-20260115-091500-ab12`. */
export function makeRunId(
  at: number | Date = Date.now(),
  random: () => number = Math.random,
): string {
  const time = new Date(at);
  const stamp = (Number.isNaN(time.getTime()) ? new Date() : time)
    .toISOString()
    .replace(/\.\d+Z$/, '')
    .replace(/[-:]/g, '')
    .replace('T', '-');
  const suffix = Math.floor(random() * 36 ** 4)
    .toString(36)
    .padStart(4, '0')
    .slice(-4);
  return `run-${stamp}-${suffix}`;
}

/**
 * The service time of one answer in milliseconds, measured by the lab server, not the browser: the upstream
 * time of a live call, else the time recorded with a replayed answer, else the server's total time.
 */
export function latencyOf(
  answer: Pick<DecideSuccess, 'timing' | 'recordedUpstreamMs'>,
): number | null {
  for (const value of [
    answer.timing.upstreamMs,
    answer.recordedUpstreamMs,
    answer.timing.totalMs,
  ]) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  }
  return null;
}

function cleanUsage(usage: Usage | null | undefined): SavedRunRow['usage'] {
  if (!usage) return null;
  const count = (value: number): number | null =>
    Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  const inputTokens = count(usage.inputTokens);
  const outputTokens = count(usage.outputTokens);
  if (inputTokens === null || outputTokens === null) return null;
  return {
    inputTokens,
    outputTokens,
    totalTokens: count(usage.totalTokens) ?? inputTokens + outputTokens,
  };
}

const isFatal = (code: LabErrorCode): boolean => FATAL_CODES.includes(code);

/**
 * The run settings as they are saved: whole numbers in range, and no sample settings when every record ran.
 * A sample always saves the seed that picked it, even when the settings left the seed to the default.
 */
export function savedConfig(
  config: RunConfig,
  recordCount: number,
  wallMs: number | null,
): RunConfig {
  const wholeDataset = sampleCount(recordCount, config.sampleSize) >= recordCount;
  const rate = config.requestsPerMinute;
  const seed =
    config.seed !== null && Number.isFinite(config.seed)
      ? Math.trunc(config.seed)
      : DEFAULT_EVAL_SEED;
  return {
    concurrency: Math.min(MAX_CONCURRENCY, Math.max(1, Math.floor(config.concurrency) || 1)),
    requestsPerMinute:
      rate !== null && Number.isFinite(rate) && rate > 0 ? Math.max(1, Math.floor(rate)) : null,
    sampleSize: wholeDataset ? null : Math.max(1, Math.floor(config.sampleSize ?? 1)),
    seed: wholeDataset ? null : seed,
    wallMs,
  };
}

/** One sentence on why a run stopped early, for the results page and for the notes saved with the run. */
export function describeStop(
  reason: StopReason,
  detail: { budgetUsd?: number | null; code?: LabErrorCode | null } = {},
): string {
  switch (reason) {
    case 'cancelled':
      return 'You cancelled the run. The rows that had finished are kept.';
    case 'budget':
      return detail.budgetUsd == null
        ? 'The run reached the budget you set. Rows that were already running were allowed to finish.'
        : `The run reached your budget of ${formatUsd(detail.budgetUsd)}. Rows that were already running were allowed to finish.`;
    case 'fatal_errors':
      return `The run stopped after ${FATAL_STREAK} requests in a row failed${detail.code ? ` with "${detail.code}"` : ''}. This usually means the connection or its permissions are wrong, so more requests would fail too. Check the connection, then run again.`;
  }
}

/** The line shown while a run is going, for example "42 of 100 rows, 3 failed, 1,234 input tokens, $0.0001". */
export function describeProgress(progress: RunProgress): string {
  const parts = [
    `${formatInteger(progress.done)} of ${plural(progress.total, 'row')}`,
    `${formatInteger(progress.failed)} failed`,
    plural(progress.inputTokens, 'input token'),
  ];
  if (progress.spentUsd !== null) parts.push(formatUsd(progress.spentUsd));
  return parts.join(', ');
}

function failedRow(planned: PlannedRow, code: LabErrorCode, message: string): SavedRunRow {
  return {
    id: planned.id,
    record: planned.record as SavedRunRow['record'],
    answers: null,
    error: { code, message: truncate(message, MAX_MESSAGE_LENGTH) },
    latencyMs: null,
    usage: null,
  };
}

/**
 * Runs the task over a sample of the records. Every request comes from `planRows`, so a run with the default
 * settings sends exactly what `npm run record` recorded. The run stops starting rows on cancel, when the
 * budget is spent, or after `FATAL_STREAK` connection or permission failures in a row; rows already running
 * finish. In recorded mode a row without a recording fails with `recording_miss` and the run carries on.
 */
export async function runEvaluation(options: RunEvaluationOptions): Promise<EvaluationOutcome> {
  const { client, task, records, mode, price, signal } = options;
  const clock = options.now ?? Date.now;
  const startedAt = clock();
  const label = options.label.trim().slice(0, MAX_LABEL_LENGTH) || 'Evaluation';
  const budgetUsd = options.budgetUsd ?? null;
  const config = savedConfig(options.config, records.length, null);
  const plan = planRows(task, records, options.config);

  const meta: NonNullable<DecideBody['meta']> = options.scenarioId
    ? { label, scenarioId: options.scenarioId.slice(0, MAX_SCENARIO_ID_LENGTH) }
    : { label };

  const progress: RunProgress = {
    total: plan.length,
    done: 0,
    answered: 0,
    failed: 0,
    recordingMisses: 0,
    notSent: 0,
    inputTokens: 0,
    outputTokens: 0,
    spentUsd: price ? 0 : null,
  };
  let fatalStreak = 0;
  // Set while the pool runs. An object keeps the compiler from assuming these still hold their first values.
  const guard: { fatalCode: LabErrorCode | null; stopCause: 'budget' | 'fatal_errors' | null } = {
    fatalCode: null,
    stopCause: null,
  };
  let firstError: EvaluationOutcome['firstError'] = null;

  const report = (): void => {
    try {
      options.onProgress?.({ ...progress });
    } catch {
      // A broken listener must not break the run.
    }
  };

  const finish = (row: SavedRunRow): SavedRunRow => {
    progress.done += 1;
    if (row.error) {
      progress.failed += 1;
      firstError ??= { code: row.error.code, message: row.error.message };
    } else {
      progress.answered += 1;
      progress.inputTokens += row.usage?.inputTokens ?? 0;
      progress.outputTokens += row.usage?.outputTokens ?? 0;
      if (price) progress.spentUsd = spendUsd(progress, price);
    }
    report();
    return row;
  };

  const shouldStop = (): boolean => {
    if (guard.stopCause) return true;
    if (fatalStreak >= FATAL_STREAK) guard.stopCause = 'fatal_errors';
    else if (price && budgetUsd !== null && spendUsd(progress, price) >= budgetUsd)
      guard.stopCause = 'budget';
    return guard.stopCause !== null;
  };

  const runRow = async (planned: PlannedRow): Promise<SavedRunRow | null> => {
    if (!planned.request) {
      progress.notSent += 1;
      return finish(
        failedRow(
          planned,
          'invalid_request',
          planned.problem ?? 'No request could be built for this record.',
        ),
      );
    }
    let code: LabErrorCode;
    let message: string;
    try {
      const result = await client.decide({ ...planned.request, meta }, { signal });
      if (result.ok) {
        fatalStreak = 0;
        const answer = result.value;
        return finish({
          id: planned.id,
          record: planned.record as SavedRunRow['record'],
          answers: answer.result.answers,
          latencyMs: latencyOf(answer),
          usage: cleanUsage(answer.result.usage),
        });
      }
      ({ code, message } = result.error);
    } catch (cause) {
      code = 'internal';
      message = cause instanceof Error ? cause.message : 'The request failed unexpectedly.';
    }
    // A row that was in flight when the person cancelled says nothing about the model.
    if (code === 'cancelled' && signal?.aborted) return null;
    if (code === 'recording_miss' && mode === 'recorded') progress.recordingMisses += 1;
    if (isFatal(code)) {
      fatalStreak += 1;
      guard.fatalCode = code;
    } else {
      fatalStreak = 0;
    }
    return finish(failedRow(planned, code, message));
  };

  report();
  const pooled = await runPool(plan, (planned) => runRow(planned), {
    concurrency: config.concurrency,
    ...(config.requestsPerMinute === null ? {} : { requestsPerMinute: config.requestsPerMinute }),
    ...(signal ? { signal } : {}),
    shouldStop,
    ...(options.clock ? { clock: options.clock } : {}),
  });

  const rows = pooled.results.filter((row): row is SavedRunRow => row != null);
  const unfinished = plan.length > rows.length;
  const stopReason: StopReason | null = !unfinished
    ? null
    : (guard.stopCause ?? (signal?.aborted ? 'cancelled' : null));

  const wallMs = Math.max(0, clock() - startedAt);
  const notes = stopReason
    ? `Stopped after ${formatInteger(rows.length)} of ${plural(plan.length, 'planned row')}. ${describeStop(stopReason, { budgetUsd, code: guard.fatalCode })}`
    : undefined;
  const run: SavedRun = {
    kind: RUN_FILE_KIND,
    version: RUN_FILE_VERSION,
    id: options.runId ?? makeRunId(startedAt),
    label,
    createdAt: new Date(startedAt).toISOString(),
    mode,
    task,
    rows,
    config: { ...config, wallMs },
    ...(notes ? { notes: truncate(notes, MAX_MESSAGE_LENGTH) } : {}),
  };
  return {
    run,
    end: pooled.end,
    stopReason,
    stopCode: stopReason === 'fatal_errors' ? guard.fatalCode : null,
    counts: { ...progress },
    firstError,
  };
}

export interface RunEstimate {
  /** Records the run covers. */
  rows: number;
  /** Rows with a request to send; the others lack a field the state needs. */
  requests: number;
  estimatedInputTokens: number;
  /** Null without a price. Decision returns no output tokens, so this is the input cost. */
  estimatedUsd: number | null;
  /** How the estimate compares with the budget; null without a budget or a price. */
  budget: BudgetCheck | null;
  warnings: string[];
}

export interface EstimateInput {
  task: EvalTask;
  records: readonly DatasetRecord[];
  config: Pick<RunConfig, 'sampleSize' | 'seed'>;
  price?: Price | null;
  budgetUsd?: number | null;
}

/** What a run would send and roughly cost, before it starts. Input tokens are counted as four characters each. */
export function estimateRun(input: EstimateInput): RunEstimate {
  const plan = planRows(input.task, input.records, input.config);
  const requests = plan.flatMap((row) => (row.request ? [row.request] : []));
  const estimatedInputTokens = requests.reduce(
    (sum, request) => sum + estimateRequestInputTokens(request).inputTokens,
    0,
  );
  const warnings: string[] = [];

  const blocked = plan.find((row) => !row.request);
  if (blocked) {
    const count = plan.length - requests.length;
    warnings.push(`${plural(count, 'record')} cannot be sent. ${blocked.problem ?? ''}`.trim());
  }
  if (plan.length === 0) warnings.push('There are no records to run.');

  let estimatedUsd: number | null = null;
  let budget: BudgetCheck | null = null;
  const price = input.price ?? null;
  if (price && requests.length > 0) {
    const perCall = { inputTokens: estimatedInputTokens / requests.length, outputTokens: 0 };
    const check = checkBudget({
      plannedCalls: requests.length,
      perCall,
      price,
      budgetUsd: input.budgetUsd ?? null,
    });
    estimatedUsd = check.estimatedUsd;
    if (check.budgetUsd !== null) {
      budget = check;
      if (!check.withinBudget) {
        const reach =
          check.maxCalls === null
            ? ''
            : ` The run will stop after about ${plural(check.maxCalls, 'row')}.`;
        warnings.push(
          `The estimate of ${formatUsd(check.estimatedUsd)} is above your budget of ${formatUsd(check.budgetUsd)}.${reach}`,
        );
      }
    }
  } else if (price) {
    estimatedUsd = 0;
  }
  return {
    rows: plan.length,
    requests: requests.length,
    estimatedInputTokens,
    estimatedUsd,
    budget,
    warnings,
  };
}
