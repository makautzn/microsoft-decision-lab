import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { canonicalRequestJson, type DecisionRequest } from '@shared/index';
import type { Logger } from './logger';

export interface RecordingMeta {
  scenarioId?: string;
  label?: string;
}

/** One line of a recordings file. Request bodies are never stored: only a hash of the request. */
export interface RecordingEntry {
  v: 1;
  key: string;
  recordedAt: string;
  upstreamMs: number | null;
  responseModel: string | null;
  raw: unknown;
  meta?: RecordingMeta;
}

/** Hash of the canonical request: independent of the deployment name and of the question key variant. */
export function requestKey(request: DecisionRequest): string {
  return crypto.createHash('sha256').update(canonicalRequestJson(request)).digest('hex');
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads one line of a recordings file; null when the line is not a valid recording. */
export function parseEntry(line: string): RecordingEntry | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(value) || value.v !== 1) return null;
  const { key, recordedAt, raw, upstreamMs, responseModel, meta } = value;
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) return null;
  if (typeof recordedAt !== 'string' || raw === undefined || raw === null) return null;

  const entry: RecordingEntry = {
    v: 1,
    key,
    recordedAt,
    upstreamMs: typeof upstreamMs === 'number' && Number.isFinite(upstreamMs) ? upstreamMs : null,
    responseModel: typeof responseModel === 'string' ? responseModel : null,
    raw,
  };
  if (isRecord(meta)) {
    const cleaned: RecordingMeta = {};
    if (typeof meta.scenarioId === 'string') cleaned.scenarioId = meta.scenarioId;
    if (typeof meta.label === 'string') cleaned.label = meta.label;
    if (Object.keys(cleaned).length > 0) entry.meta = cleaned;
  }
  return entry;
}

function fileStamp(file: string): string {
  try {
    const stat = fs.statSync(file);
    return `${stat.mtimeMs}:${stat.size}`;
  } catch {
    return 'missing';
  }
}

function endsWithoutNewline(file: string): boolean {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, 'r');
    const { size } = fs.fstatSync(fd);
    if (size === 0) return false;
    const last = Buffer.alloc(1);
    fs.readSync(fd, last, 0, 1, size - 1);
    return last[0] !== 0x0a;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/**
 * Read-only samples (`samples/*.jsonl`) plus user recordings (`user/recordings.jsonl`, appended to).
 * Lookups prefer user recordings; within a file the later line wins. Files are re-read whenever their
 * timestamp or size changes, so output from `npm run record` shows up without a restart.
 */
export class RecordingStore {
  private readonly samplesDir: string;
  private readonly userFile: string;
  private readonly logger: Logger | undefined;
  private samples = new Map<string, RecordingEntry>();
  private user = new Map<string, RecordingEntry>();
  private signature = '';
  private loadWarnings: string[] = [];

  constructor(recordingsDir: string, logger?: Logger) {
    this.samplesDir = path.join(recordingsDir, 'samples');
    this.userFile = path.join(recordingsDir, 'user', 'recordings.jsonl');
    this.logger = logger;
    this.refresh();
  }

  requestKey(request: DecisionRequest): string {
    return requestKey(request);
  }

  /** Lines that were skipped because they are not valid recordings (file and line number only). */
  get warnings(): readonly string[] {
    this.refresh();
    return this.loadWarnings;
  }

  lookup(key: string): RecordingEntry | null {
    this.refresh();
    return this.user.get(key) ?? this.samples.get(key) ?? null;
  }

  /** Appends to the user file unless the effective recording for this key already holds the same answer. */
  record(entry: RecordingEntry): boolean {
    this.refresh();
    const existing = this.user.get(entry.key) ?? this.samples.get(entry.key);
    if (existing && isDeepStrictEqual(existing.raw, entry.raw)) return false;

    fs.mkdirSync(path.dirname(this.userFile), { recursive: true });
    const prefix = endsWithoutNewline(this.userFile) ? '\n' : '';
    fs.appendFileSync(this.userFile, `${prefix}${JSON.stringify(entry)}\n`, 'utf8');
    this.user.set(entry.key, entry);
    this.signature = this.computeSignature(this.sampleFiles());
    return true;
  }

  counts(): { user: number; samples: number } {
    this.refresh();
    return { user: this.user.size, samples: this.samples.size };
  }

  clearUser(): void {
    fs.rmSync(this.userFile, { force: true });
    this.reload();
  }

  reload(): void {
    this.signature = '';
    this.refresh();
  }

  private sampleFiles(): string[] {
    try {
      return fs
        .readdirSync(this.samplesDir)
        .filter((name) => name.toLowerCase().endsWith('.jsonl'))
        .sort();
    } catch {
      return [];
    }
  }

  private computeSignature(sampleFiles: readonly string[]): string {
    const parts = sampleFiles.map(
      (name) => `${name}:${fileStamp(path.join(this.samplesDir, name))}`,
    );
    parts.push(`user:${fileStamp(this.userFile)}`);
    return parts.join('|');
  }

  private refresh(): void {
    const files = this.sampleFiles();
    const signature = this.computeSignature(files);
    if (signature === this.signature) return;

    const warnings: string[] = [];
    const samples = new Map<string, RecordingEntry>();
    for (const name of files)
      this.readFile(path.join(this.samplesDir, name), `samples/${name}`, samples, warnings);
    const user = new Map<string, RecordingEntry>();
    this.readFile(this.userFile, 'user/recordings.jsonl', user, warnings);

    this.samples = samples;
    this.user = user;
    this.loadWarnings = warnings;
    this.signature = signature;
    if (warnings.length > 0) {
      this.logger?.warn(
        `Recordings: skipped ${warnings.length} line(s) that are not valid recordings, first at ${warnings[0]}`,
      );
    }
  }

  private readFile(
    file: string,
    label: string,
    into: Map<string, RecordingEntry>,
    warnings: string[],
  ): void {
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      return;
    }
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    text.split(/\r?\n/).forEach((line, index) => {
      if (line.trim() === '') return;
      const entry = parseEntry(line);
      if (entry) into.set(entry.key, entry);
      else warnings.push(`${label}:${index + 1}`);
    });
  }
}
