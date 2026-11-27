import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { percent, type DatasetBuild } from './datasets/common';
import { DATASET_BUILDERS } from './datasets/index';
import { serializeJsonl, serializeManifest } from './datasets/json';

export { serializeJsonl, serializeManifest };

const scriptPath = fileURLToPath(import.meta.url);
const DEFAULT_DIR = path.resolve(path.dirname(scriptPath), '..', 'datasets');

export function generateAll(): DatasetBuild[] {
  return DATASET_BUILDERS.map((build) => build());
}

/** Writes `<id>.jsonl` and `<id>.manifest.json` for every dataset. Other files in `dir` are left alone. */
export function writeAll(dir: string = DEFAULT_DIR): DatasetBuild[] {
  const builds = generateAll();
  mkdirSync(dir, { recursive: true });
  for (const { manifest, records } of builds) {
    writeFileSync(path.join(dir, `${manifest.id}.jsonl`), serializeJsonl(records), 'utf8');
    writeFileSync(
      path.join(dir, `${manifest.id}.manifest.json`),
      serializeManifest(manifest),
      'utf8',
    );
  }
  return builds;
}

function summarize(builds: readonly DatasetBuild[]): string[] {
  const rows = builds.map(({ manifest, records }) => {
    const positives = records.filter((record) => record['is_fraud'] === true).length;
    const share = manifest.labelColumns.includes('is_fraud')
      ? percent(positives, records.length)
      : '-';
    return [manifest.id, manifest.track, String(records.length), share];
  });
  const header = ['dataset', 'track', 'rows', 'fraud share'];
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => (row[column] ?? '').length)),
  );
  const format = (row: readonly string[]): string =>
    row
      .map((cell, column) =>
        column >= 2 ? cell.padStart(widths[column] ?? 0) : cell.padEnd(widths[column] ?? 0),
      )
      .join('  ');
  return [format(header), ...rows.map(format)];
}

export function main(dir: string = DEFAULT_DIR): void {
  const builds = writeAll(dir);
  console.log(`Wrote ${builds.length} datasets to ${dir}`);
  for (const line of summarize(builds)) console.log(line);
}

const entry = process.argv[1];
if (
  entry &&
  path.normalize(path.resolve(entry)).toLowerCase() === path.normalize(scriptPath).toLowerCase()
) {
  main();
}
