import {
  RUN_FILE_KIND,
  RUN_FILE_VERSION,
  percentile,
  planRows,
  runFileName,
  tokenTotals,
  truncate,
  type DatasetRecord,
  type EvalTask,
  type LabErrorCode,
  type LlmSuccess,
  type PlannedRow,
  type Price,
  type RunConfig,
  type SavedRun,
  type SavedRunRow,
  type Usage,
} from '@shared/index';
import type { LabClient } from '../../api/client';
import { spendUsd } from '../../eval/prices';
import {
  FATAL_CODES,
  FATAL_STREAK,
  describeStop,
  makeRunId,
  savedConfig,
  type RunProgress,
  type StopReason,
} from '../../eval/runEvaluation';
import { formatInteger, plural } from '../../format';
import { runPool, type PoolClock, type PoolEnd } from '../../lib/pool';
import { buildLlmRequest } from './llmPrompt';
import { classifyRow, readChatReply } from './llmReply';

/**
 * Runs the chat model over the same rows as a Decision run and assembles a `SavedRun`, so every view that
 * reads a run reads this one. It has no React or DOM code. Failures never throw: a row that failed is a row
 * with an `error`, and a reply that cannot be used is a failed row too (see `readChatReply`).
 */

export const DEFAULT_CHAT_LABEL = 'Chat model';

/** Starts the notes of every chat-model run. It survives saving and loading, so a run can be told apart from Decision's. */
export const CHAT_RUN_NOTE =
  'Chat model run. Each score is the confidence the model stated for its own answer, not a calibrated probability.';

export const isChatModelRun = (run: Pick<SavedRun, 'notes'>): boolean =>
  run.notes?.startsWith(CHAT_RUN_NOTE) === true;

/** The file name of a saved chat-model run. It starts differently from a Decision run's, so the two are not mixed up. */
export const chatRunFileName = (run: Pick<SavedRun, 'createdAt' | 'task'>): string =>
  runFileName(run).replace(/^decision-lab-run-/, 'decision-lab-chat-run-');

const MAX_LABEL_LENGTH = 200;
const MAX_MESSAGE_LENGTH = 2000;

export interface LlmHealth {
  /** Rows that finished. */
  rows: number;
  ok: number;
  /** Replies that were not valid JSON for the schema, or had a value outside it. */
  invalid: number;
  /** Replies with no text because the model refused or the service filtered them. */
  refused: number;
  /** Replies that stopped at the output token limit. */
  truncated: number;
  /** Rows that got no reply at all: timeouts, rejections, rows with no request. */
  failed: number;
  /** Calls that reported token usage. */
  usageRows: number;
  inputTokens: number;
  outputTokens: number;
  /** Means over the calls that reported usage; null when none did. */
  inputPerCall: number | null;
  outputPerCall: number | null;
  /** Over the rows that got a reply. */
  latencyP50Ms: number | null;
  latencyP95Ms: number | null;
  /** The tokens at the chat-model price; null without a price or when no call reported usage. */
  spendUsd: number | null;
}

/** Counts a run's rows by how they ended. The same function reads a run that was just made and a run loaded from a file. */
export function summarizeHealth(rows: readonly SavedRunRow[], price?: Price | null): LlmHealth {
  const counts = { ok: 0, invalid: 0, refused: 0, truncated: 0, failed: 0 };
  const latencies: number[] = [];
  for (const row of rows) {
    const outcome = classifyRow(row);
    counts[outcome] += 1;
    if (outcome !== 'failed' && typeof row.latencyMs === 'number') latencies.push(row.latencyMs);
  }
  const totals = tokenTotals(rows.map((row) => row.usage));
  return {
    rows: rows.length,
    ...counts,
    usageRows: totals.rows,
    inputTokens: totals.input,
    outputTokens: totals.output,
    inputPerCall: totals.meanInputPerRow,
    outputPerCall: totals.meanOutputPerRow,
    latencyP50Ms: percentile(latencies, 50),
    latencyP95Ms: percentile(latencies, 95),
    spendUsd:
      price && totals.rows > 0
        ? spendUsd({ inputTokens: totals.input, outputTokens: totals.output }, price)
        : null,
  };
}

/** Share of the replies that could be used; null when no row got a reply. Rows with no reply are left out. */
export function validReplyRate(health: Pick<LlmHealth, 'rows' | 'ok' | 'failed'>): number | null {
  const replies = health.rows - health.failed;
  return replies > 0 ? health.ok / replies : null;
}

/** What 1,000 orders would cost at the average of the calls that reported usage; null without a price or without usage. */
export function costPerThousand(health: Pick<LlmHealth, 'usageRows' | 'spendUsd'>): number | null {
  return health.spendUsd === null || health.usageRows === 0
    ? null
    : (health.spendUsd / health.usageRows) * 1000;
}

export interface LlmRunOptions {
  client: Pick<LabClient, 'llm'>;
  task: EvalTask;
  /** The records to run. `config.sampleSize` and `config.seed` pick among them; the Hybrid tab runs all of them. */
  records: readonly DatasetRecord[];
  config: RunConfig;
  /** What the person calls the run. Sent to the server as the request's label. Never put the deployment in it. */
  label: string;
  systemPrompt: string;
  /** Left to the server's default when missing or null. */
  maxOutputTokens?: number | null;
  runId?: string;
  /** The chat model's price. Without it no spend is counted and `budgetUsd` has no effect. */
  price?: Price;
  /** Stops starting rows once the spend reaches this many US dollars. Rows already running finish. */
  budgetUsd?: number | null;
  signal?: AbortSignal;
  onProgress?: (progress: RunProgress) => void;
  /** Milliseconds since the epoch. Replaced in tests. */
  now?: () => number;
  /** Replaced in tests of the requests-per-minute limit. */
  clock?: PoolClock;
}

export interface LlmOutcome {
  /** Holds the rows that finished, in planned order. Rows that never started are not in it. */
  run: SavedRun;
  end: PoolEnd;
  /** Why fewer rows than planned finished; null when the run covered every planned row. */
  stopReason: StopReason | null;
  /** The code of the failures that stopped a run with `fatal_errors`; null for every other ending. */
  stopCode: LabErrorCode | null;
  counts: RunProgress;
  health: LlmHealth;
  /** The first failure, to show when nothing was answered. */
  firstError: { code: LabErrorCode; message: string } | null;
}

function cleanUsage(usage: Usage | null | undefined): SavedRunRow['usage'] {
  if (!usage) return null;
  const count = (value: number): number | null =>
    Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  const inputTokens = count(usage.inputTokens);
  const outputTokens = count(usage.outputTokens);
  if (inputTokens === null || outputTokens === null) return null;
  const totalTokens = count(usage.totalTokens);
  return { inputTokens, outputTokens, totalTokens: totalTokens ?? inputTokens + outputTokens };
}

/** The server's own call time when it has one, else the time the whole request took. */
function latencyOf(timing: LlmSuccess['timing']): number | null {
  for (const value of [timing.upstreamMs, timing.totalMs]) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  }
  return null;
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

export async function runLlmEvaluation(options: LlmRunOptions): Promise<LlmOutcome> {
  const { client, task, records, price, signal } = options;
  const clock = options.now ?? Date.now;
  const startedAt = clock();
  const label = options.label.trim().slice(0, MAX_LABEL_LENGTH) || DEFAULT_CHAT_LABEL;
  const budgetUsd = options.budgetUsd ?? null;
  const config = savedConfig(options.config, records.length, null);
  const plan = planRows(task, records, options.config);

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
  let firstError: LlmOutcome['firstError'] = null;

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
    }
    // A reply that could not be used was still paid for, so its tokens count towards the spend.
    if (row.usage) {
      progress.inputTokens += row.usage.inputTokens;
      progress.outputTokens += row.usage.outputTokens;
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
    const request = buildLlmRequest(task, planned.request.state, {
      systemPrompt: options.systemPrompt,
      maxOutputTokens: options.maxOutputTokens ?? null,
      label,
    });
    let code: LabErrorCode;
    let message: string;
    try {
      const result = await client.llm(request, { signal });
      if (result.ok) {
        fatalStreak = 0;
        const reply = result.value;
        const base = {
          id: planned.id,
          record: planned.record as SavedRunRow['record'],
          latencyMs: latencyOf(reply.timing),
          usage: cleanUsage(reply.usage),
        };
        const reading = readChatReply(reply, task.questions);
        if (reading.ok) return finish({ ...base, answers: reading.answers });
        return finish({
          ...base,
          answers: null,
          error: {
            code: 'invalid_response',
            message: truncate(reading.message, MAX_MESSAGE_LENGTH),
          },
        });
      }
      ({ code, message } = result.error);
    } catch (cause) {
      code = 'internal';
      message = cause instanceof Error ? cause.message : 'The request failed unexpectedly.';
    }
    // A row that was in flight when the person cancelled says nothing about the model.
    if (code === 'cancelled' && signal?.aborted) return null;
    if (FATAL_CODES.includes(code)) {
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
    ? `${CHAT_RUN_NOTE} Stopped after ${formatInteger(rows.length)} of ${plural(plan.length, 'planned row')}. ${describeStop(stopReason, { budgetUsd, code: guard.fatalCode })}`
    : CHAT_RUN_NOTE;
  const run: SavedRun = {
    kind: RUN_FILE_KIND,
    version: RUN_FILE_VERSION,
    id: options.runId ?? makeRunId(startedAt),
    label,
    createdAt: new Date(startedAt).toISOString(),
    mode: 'live',
    task,
    rows,
    config: { ...config, wallMs },
    notes: truncate(notes, MAX_MESSAGE_LENGTH),
  };
  return {
    run,
    end: pooled.end,
    stopReason,
    stopCode: stopReason === 'fatal_errors' ? guard.fatalCode : null,
    counts: { ...progress },
    health: summarizeHealth(rows, price),
    firstError,
  };
}
