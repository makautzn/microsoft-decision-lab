import type { DatasetRecord, DatasetValue } from './dataset';
import type { DecisionRequest } from './decision/schema';
import { requestForRecord, type EvalTask } from './eval';
import { createRng } from './rng';
import type { RunConfig } from './run';
import { recordToState } from './template';

/**
 * Planning for a batch evaluation: which records run and what each one sends. Pure functions with no network,
 * browser or Node use. The Evaluate tab sends exactly what `planRows` returns, and `npm run record` calls
 * `planRows` with `defaultRunConfig` to learn which requests the tab sends with its default settings, so
 * answers recorded earlier are found again when the tab runs in Recorded mode.
 */

/** Datasets with more records than this run on a sample by default. */
export const DEFAULT_SAMPLE_SIZE = 100;
/** The seed that picks the default sample. */
export const DEFAULT_EVAL_SEED = 1;
export const DEFAULT_EVAL_CONCURRENCY = 4;

/** The run settings the Evaluate tab starts with for a dataset of `rowCount` records. */
export function defaultRunConfig(rowCount: number): RunConfig {
  return {
    concurrency: DEFAULT_EVAL_CONCURRENCY,
    requestsPerMinute: null,
    sampleSize: rowCount <= DEFAULT_SAMPLE_SIZE ? null : DEFAULT_SAMPLE_SIZE,
    seed: DEFAULT_EVAL_SEED,
    wallMs: null,
  };
}

/** How many records a run covers: the whole dataset, or `sampleSize` when that is smaller. */
export function sampleCount(total: number, sampleSize: number | null): number {
  if (sampleSize === null || !Number.isFinite(sampleSize)) return total;
  return Math.min(total, Math.max(1, Math.floor(sampleSize)));
}

export interface SampleOptions {
  /** How many records to keep. Null, or a number at least the record count, keeps every record. */
  sampleSize: number | null;
  /** Picks the sample; the same seed on the same records always gives the same sample. Null uses `DEFAULT_EVAL_SEED`. */
  seed: number | null;
  /**
   * A label column to keep in proportion: each of its values keeps its share of the sample, and a value
   * that exists keeps at least one record, so rare positives survive. Ignored when the column has more
   * distinct values than the sample has records.
   */
  stratifyBy?: string | undefined;
}

function stratumKey(value: DatasetValue | undefined): string {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value))
    return value
      .map((item) => String(item).trim().toLowerCase())
      .sort()
      .join('|');
  return String(value).trim().toLowerCase();
}

/** Splits `picks` across strata in proportion to their sizes, at least one each, never more than a stratum holds. */
function allocate(sizes: readonly number[], picks: number): number[] {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const quota = sizes.map((size) => (size * picks) / total);
  const counts = sizes.map((size, index) =>
    Math.min(size, Math.max(1, Math.floor(quota[index] ?? 0))),
  );
  let sum = counts.reduce((a, b) => a + b, 0);

  while (sum > picks) {
    let chosen = -1;
    let surplusMax = -Infinity;
    counts.forEach((count, index) => {
      if (count <= 1) return;
      const surplus = count - (quota[index] ?? 0);
      if (surplus > surplusMax) {
        surplusMax = surplus;
        chosen = index;
      }
    });
    if (chosen < 0) break;
    counts[chosen] = (counts[chosen] ?? 0) - 1;
    sum -= 1;
  }

  while (sum < picks) {
    let chosen = -1;
    let gapMax = -Infinity;
    counts.forEach((count, index) => {
      if (count >= (sizes[index] ?? 0)) return;
      const gap = (quota[index] ?? 0) - count;
      if (gap > gapMax) {
        gapMax = gap;
        chosen = index;
      }
    });
    if (chosen < 0) break;
    counts[chosen] = (counts[chosen] ?? 0) + 1;
    sum += 1;
  }
  return counts;
}

/** Positions of the sampled records, ascending. */
function sampleIndices(records: readonly DatasetRecord[], options: SampleOptions): number[] {
  const total = records.length;
  const count = sampleCount(total, options.sampleSize);
  const everything = Array.from({ length: total }, (_unused, index) => index);
  if (count >= total) return everything;

  const rng = createRng(options.seed ?? DEFAULT_EVAL_SEED);
  const strata = new Map<string, number[]>();
  const column = options.stratifyBy;
  if (column) {
    records.forEach((record, index) => {
      const key = stratumKey(record[column]);
      const members = strata.get(key);
      if (members) members.push(index);
      else strata.set(key, [index]);
    });
  }

  const picked: number[] = [];
  if (strata.size > 1 && strata.size <= count) {
    const groups = [...strata.values()];
    const counts = allocate(
      groups.map((group) => group.length),
      count,
    );
    groups.forEach((group, groupIndex) => {
      for (const index of rng.shuffle(group).slice(0, counts[groupIndex] ?? 0)) picked.push(index);
    });
  } else {
    for (const index of rng.shuffle(everything).slice(0, count)) picked.push(index);
  }
  return picked.sort((a, b) => a - b);
}

/** A deterministic sample, in the order the records have in the dataset. */
export function sampleRecords<T extends DatasetRecord>(
  records: readonly T[],
  options: SampleOptions,
): T[] {
  return sampleIndices(records, options).flatMap((index) => {
    const record = records[index];
    return record === undefined ? [] : [record];
  });
}

/** The state to send for one record. `missing` lists the fields the task uses that the record does not have. */
export function stateForRecord(
  task: Pick<EvalTask, 'stateMode' | 'stateTemplate' | 'stateFields'>,
  record: DatasetRecord,
): { state: DecisionRequest['state']; missing: string[] } {
  return recordToState(task, record);
}

export interface PlannedRow {
  /** The record's value in the task's id column, or `row-<position>` without one. Unique within a plan. */
  id: string;
  record: DatasetRecord;
  /** What to send; null when the plan could not build it. */
  request: DecisionRequest | null;
  /** Why `request` is null, in words for the person running the evaluation. */
  problem?: string;
}

const MAX_ROW_ID_LENGTH = 200;

function rowId(
  task: Pick<EvalTask, 'idColumn'>,
  record: DatasetRecord,
  position: number,
  used: Set<string>,
): string {
  const value = task.idColumn ? record[task.idColumn] : undefined;
  const text =
    value === undefined || value === null
      ? ''
      : Array.isArray(value)
        ? value.join(', ')
        : String(value);
  const base = (text.trim() || `row-${position + 1}`).slice(0, MAX_ROW_ID_LENGTH - 10);
  let id = base;
  for (let attempt = 2; used.has(id); attempt += 1) id = `${base}#${attempt}`;
  used.add(id);
  return id;
}

/**
 * Picks the records to run and builds the request for each. The sample keeps the shares of the primary
 * target's label column. Records come back in dataset order. A record the plan cannot build a request for
 * (a template field the record lacks, or a state that renders empty) has `request: null` and a `problem`.
 */
export function planRows(
  task: EvalTask,
  records: readonly DatasetRecord[],
  config: Pick<RunConfig, 'sampleSize' | 'seed'>,
): PlannedRow[] {
  const stratifyBy = task.targets[0]?.labelColumn;
  const used = new Set<string>();
  return sampleIndices(records, {
    sampleSize: config.sampleSize,
    seed: config.seed,
    stratifyBy,
  }).flatMap((position): PlannedRow[] => {
    const record = records[position];
    if (record === undefined) return [];
    const id = rowId(task, record, position, used);
    const { state, missing } = stateForRecord(task, record);
    if (missing.length > 0) {
      const columns = missing.map((name) => `"${name}"`).join(', ');
      const noun = missing.length === 1 ? 'column' : 'columns';
      return [
        {
          id,
          record,
          request: null,
          problem: `The record has no ${noun} ${columns}, so no request was sent.`,
        },
      ];
    }
    if (typeof state === 'string' && state.trim() === '') {
      return [
        {
          id,
          record,
          request: null,
          problem: 'The state came out empty for this record, so no request was sent.',
        },
      ];
    }
    return [{ id, record, request: requestForRecord(task, state) }];
  });
}
