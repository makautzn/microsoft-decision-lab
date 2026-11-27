import type { DecisionRequest } from '@shared/index';
import type { RecordingEntry } from '../../server/recordings';
import type { RecordJob } from './jobs';

export interface SendSuccess {
  ok: true;
  /** The service's answer, exactly as it came back. */
  raw: unknown;
  upstreamMs: number | null;
  responseModel: string | null;
  /** Things worth a look in an answer that is still recorded (an unexpected option, a missing question). */
  warnings: string[];
}

export interface SendFailure {
  ok: false;
  /** A lab error code such as `unauthorized` or `rate_limited`. */
  code: string;
  message: string;
}

export type SendOutcome = SendSuccess | SendFailure;

export interface CaptureFailure {
  job: RecordJob;
  code: string;
  message: string;
}

export interface CaptureWarning {
  job: RecordJob;
  messages: string[];
}

export interface CaptureProgress {
  done: number;
  total: number;
  recorded: number;
  failed: number;
}

export interface CaptureInput {
  jobs: readonly RecordJob[];
  /** Sends one request. Must not throw; report a failure as `{ ok: false }`. */
  send: (request: DecisionRequest, signal: AbortSignal) => Promise<SendOutcome>;
  concurrency: number;
  now?: () => Date;
  signal?: AbortSignal | undefined;
  onProgress?: ((progress: CaptureProgress) => void) | undefined;
  /** Stops after this many failures in a row that trying again cannot fix, such as a wrong key. */
  fatalStreak?: number;
}

export interface CaptureResult {
  /** New recordings, by request key. */
  entries: Map<string, RecordingEntry>;
  /** In plan order. */
  failures: CaptureFailure[];
  warnings: CaptureWarning[];
  /** How many requests were sent and answered or failed (a cancelled request does not count). */
  attempted: number;
  stop: 'cancelled' | 'fatal' | null;
}

/** Failures that repeat for every request until something outside the run is fixed. */
export const FATAL_CODES: ReadonlySet<string> = new Set([
  'unauthorized',
  'forbidden',
  'not_found',
  'credential_unavailable',
  'not_configured',
  'endpoint_rejected',
]);

export const DEFAULT_FATAL_STREAK = 5;

/** Sends every job through a small pool and collects the answers. Never throws for a failed request. */
export async function capture(input: CaptureInput): Promise<CaptureResult> {
  const { jobs } = input;
  const now = input.now ?? (() => new Date());
  const fatalStreak = input.fatalStreak ?? DEFAULT_FATAL_STREAK;
  const entries = new Map<string, RecordingEntry>();
  const failed: { index: number; failure: CaptureFailure }[] = [];
  const warned: { index: number; warning: CaptureWarning }[] = [];
  const controller = new AbortController();
  const outer = input.signal;
  const forwardAbort = (): void => controller.abort();
  if (outer?.aborted) controller.abort();
  else outer?.addEventListener('abort', forwardAbort, { once: true });

  let stop: CaptureResult['stop'] = null;
  let next = 0;
  let done = 0;
  let streak = 0;

  const worker = async (): Promise<void> => {
    for (;;) {
      if (controller.signal.aborted) return;
      const index = next;
      next += 1;
      const job = jobs[index];
      if (!job) return;

      const outcome = await input.send(job.request, controller.signal);
      if (outcome.ok) {
        streak = 0;
        entries.set(job.key, {
          v: 1,
          key: job.key,
          recordedAt: now().toISOString(),
          upstreamMs: outcome.upstreamMs,
          responseModel: outcome.responseModel,
          raw: outcome.raw,
          meta: { scenarioId: job.scenarioId, label: job.label },
        });
        if (outcome.warnings.length > 0)
          warned.push({ index, warning: { job, messages: outcome.warnings } });
      } else if (outcome.code === 'cancelled') {
        return;
      } else {
        failed.push({ index, failure: { job, code: outcome.code, message: outcome.message } });
        streak = FATAL_CODES.has(outcome.code) ? streak + 1 : 0;
        if (streak >= fatalStreak && stop === null) {
          stop = 'fatal';
          controller.abort();
        }
      }
      done += 1;
      input.onProgress?.({
        done,
        total: jobs.length,
        recorded: entries.size,
        failed: failed.length,
      });
    }
  };

  const workers = Math.min(Math.max(1, Math.floor(input.concurrency)), jobs.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  outer?.removeEventListener('abort', forwardAbort);
  if (stop === null && outer?.aborted) stop = 'cancelled';

  const byIndex = <T extends { index: number }>(a: T, b: T): number => a.index - b.index;
  return {
    entries,
    failures: failed.sort(byIndex).map((item) => item.failure),
    warnings: warned.sort(byIndex).map((item) => item.warning),
    attempted: done,
    stop,
  };
}

export interface MergeInput {
  /** What the scenario's file holds now. */
  existing: readonly RecordingEntry[];
  /** The scenario's requests, in the order the file lists them. */
  jobs: readonly RecordJob[];
  recorded: ReadonlyMap<string, RecordingEntry>;
  /** Drops recordings that no request asks for any more. */
  prune: boolean;
}

export interface MergeResult {
  entries: RecordingEntry[];
  /** Recordings in the file that no request in this run asks for. */
  unrequested: number;
}

/**
 * The new content of one scenario's file, in the order of its requests so that diffs stay small. A fresh
 * answer replaces an old one for the same request. Answers no request asks for are kept after those (a
 * limited run must not erase a full one) unless `prune`.
 */
export function mergeEntries(input: MergeInput): MergeResult {
  const old = new Map(input.existing.map((entry) => [entry.key, entry]));
  const wanted = new Set(input.jobs.map((job) => job.key));
  const entries: RecordingEntry[] = [];
  for (const job of input.jobs) {
    const entry = input.recorded.get(job.key) ?? old.get(job.key);
    if (entry) entries.push(entry);
  }
  const leftovers = input.existing.filter((entry) => !wanted.has(entry.key));
  if (!input.prune) entries.push(...leftovers);
  return { entries, unrequested: leftovers.length };
}
