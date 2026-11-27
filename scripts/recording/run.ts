import path from 'node:path';
import {
  capture,
  mergeEntries,
  type CaptureFailure,
  type CaptureInput,
  type CaptureProgress,
  type CaptureWarning,
} from './capture';
import {
  fileNameFor,
  readEntries,
  readSampleFolder,
  writeEntries,
  type WriteStatus,
} from './files';
import type { RecordJob } from './jobs';

export interface RecordRunInput {
  /** The folder the recordings that ship with the lab live in: `recordings/samples`. */
  samplesDir: string;
  jobs: readonly RecordJob[];
  send: CaptureInput['send'];
  concurrency: number;
  /** Sends requests that already have a recording and replaces that recording with the new answer. */
  force: boolean;
  /** Drops recordings no request asks for any more from the files of the scenarios in this run. */
  prune: boolean;
  signal?: AbortSignal | undefined;
  now?: (() => Date) | undefined;
  onProgress?: ((progress: CaptureProgress) => void) | undefined;
  fatalStreak?: number | undefined;
}

export interface FileReport {
  scenarioId: string;
  file: string;
  status: WriteStatus;
  /** Requests of the scenario in this run. */
  requested: number;
  /** Answers captured in this run. */
  recorded: number;
  /** Recordings the file holds after the run. */
  total: number;
}

export interface RecordRunResult {
  requested: number;
  /** Requests that already had a recording and were not sent again. */
  alreadyRecorded: number;
  /** New answers captured in this run. */
  recorded: number;
  failures: CaptureFailure[];
  warnings: CaptureWarning[];
  /** Requests with no recording after the run. */
  missing: number;
  stop: 'cancelled' | 'fatal' | null;
  files: FileReport[];
}

/** The requests a run would send: everything, or only what has no recording yet. */
export function pendingJobs(
  jobs: readonly RecordJob[],
  samplesDir: string,
  force: boolean,
): { todo: RecordJob[]; alreadyRecorded: number } {
  if (force) return { todo: [...jobs], alreadyRecorded: 0 };
  const have = readSampleFolder(samplesDir);
  const todo = jobs.filter((job) => !have.has(job.key));
  return { todo, alreadyRecorded: jobs.length - todo.length };
}

/**
 * Captures the answers that are missing and writes one file per scenario into `samplesDir`. A run that is
 * stopped or fails halfway keeps what it captured, so running again continues where it left off.
 */
export async function runRecording(input: RecordRunInput): Promise<RecordRunResult> {
  const { todo, alreadyRecorded } = pendingJobs(input.jobs, input.samplesDir, input.force);
  const captured = await capture({
    jobs: todo,
    send: input.send,
    concurrency: input.concurrency,
    signal: input.signal,
    now: input.now,
    onProgress: input.onProgress,
    fatalStreak: input.fatalStreak,
  });

  const groups = new Map<string, RecordJob[]>();
  for (const job of input.jobs) {
    const group = groups.get(job.scenarioId);
    if (group) group.push(job);
    else groups.set(job.scenarioId, [job]);
  }

  const files: FileReport[] = [];
  for (const [scenarioId, jobs] of groups) {
    const file = path.join(input.samplesDir, fileNameFor(scenarioId));
    const { entries } = mergeEntries({
      existing: readEntries(file).entries,
      jobs,
      recorded: captured.entries,
      prune: input.prune,
    });
    const status = writeEntries(file, entries, input.prune);
    files.push({
      scenarioId,
      file,
      status,
      requested: jobs.length,
      recorded: jobs.filter((job) => captured.entries.has(job.key)).length,
      total: entries.length,
    });
  }

  const after = readSampleFolder(input.samplesDir);
  return {
    requested: input.jobs.length,
    alreadyRecorded,
    recorded: captured.entries.size,
    failures: captured.failures,
    warnings: captured.warnings,
    missing: input.jobs.filter((job) => !after.has(job.key)).length,
    stop: captured.stop,
    files,
  };
}
