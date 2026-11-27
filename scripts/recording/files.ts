import fs from 'node:fs';
import path from 'node:path';
import { parseEntry, type RecordingEntry } from '../../server/recordings';

/** Recorded answers live in one file per scenario, so a change to one scenario shows up as one changed file. */
export const fileNameFor = (scenarioId: string): string => `${scenarioId}.jsonl`;

/** Reads a recordings file. Lines that are not valid recordings are skipped and counted. */
export function readEntries(file: string): { entries: RecordingEntry[]; skipped: number } {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return { entries: [], skipped: 0 };
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const entries: RecordingEntry[] = [];
  let skipped = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const entry = parseEntry(line);
    if (entry) entries.push(entry);
    else skipped += 1;
  }
  return { entries, skipped };
}

export type WriteStatus = 'written' | 'unchanged' | 'removed' | 'empty';

const serialize = (entries: readonly RecordingEntry[]): string =>
  entries.map((entry) => `${JSON.stringify(entry)}\n`).join('');

/**
 * Writes through a neighbouring file and renames it, so an interrupted run never leaves a half-written file.
 * A file whose content would not change is left alone. With no entries, no file is made, and an existing one
 * is removed only when `removeWhenEmpty` is set.
 */
export function writeEntries(
  file: string,
  entries: readonly RecordingEntry[],
  removeWhenEmpty = false,
): WriteStatus {
  const exists = fs.existsSync(file);
  if (entries.length === 0) {
    if (!exists || !removeWhenEmpty) return 'empty';
    fs.rmSync(file, { force: true });
    return 'removed';
  }
  const text = serialize(entries);
  if (exists && fs.readFileSync(file, 'utf8') === text) return 'unchanged';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const pending = `${file}.part`;
  fs.writeFileSync(pending, text, 'utf8');
  fs.renameSync(pending, file);
  return 'written';
}

/** Every recording in a samples folder, by request key; the later file wins, as it does when the server reads them. */
export function readSampleFolder(dir: string): Map<string, RecordingEntry> {
  const byKey = new Map<string, RecordingEntry>();
  let names: string[];
  try {
    names = fs
      .readdirSync(dir)
      .filter((name) => name.toLowerCase().endsWith('.jsonl'))
      .sort();
  } catch {
    return byKey;
  }
  for (const name of names) {
    for (const entry of readEntries(path.join(dir, name)).entries) byKey.set(entry.key, entry);
  }
  return byKey;
}
