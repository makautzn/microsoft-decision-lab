import {
  DEFAULT_EVAL_SEED,
  DEFAULT_SAMPLE_SIZE,
  planRows,
  type DatasetRecord,
  type EvalTask,
} from '@shared/index';

/**
 * Which orders both models answer. They are the first orders of the plan that `npm run record` replays, so
 * Decision's requests are the recorded ones and Recorded mode can answer the Decision side.
 */

export const DEFAULT_ROW_COUNT = 40;
export const MIN_ROW_COUNT = 10;
export const MAX_ROW_COUNT = 200;

/** A whole number from the minimum to the maximum; anything that is not a number gives the default. */
export function clampRowCount(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_ROW_COUNT;
  return Math.min(MAX_ROW_COUNT, Math.max(MIN_ROW_COUNT, Math.round(value)));
}

export type RowCountReading = { ok: true; value: number } | { ok: false; problem: string };

const ROW_COUNT_PROBLEM = `Enter a whole number from ${MIN_ROW_COUNT} to ${MAX_ROW_COUNT}.`;

/** Reads typed text. Only a whole number in range is accepted; nothing is rounded for the person. */
export function readRowCount(text: string): RowCountReading {
  const trimmed = text.trim();
  if (!/^\d{1,6}$/.test(trimmed)) return { ok: false, problem: ROW_COUNT_PROBLEM };
  const value = Number(trimmed);
  return value >= MIN_ROW_COUNT && value <= MAX_ROW_COUNT
    ? { ok: true, value }
    : { ok: false, problem: ROW_COUNT_PROBLEM };
}

export interface ChosenRows {
  records: DatasetRecord[];
  /** Orders that are in the recorded plan. */
  recorded: number;
  /** Orders past the recorded plan. Recorded mode has no Decision answer for them. */
  beyondRecorded: number;
  /** Orders the dataset has. */
  available: number;
}

/**
 * The first `count` orders of the default plan, in dataset order. A count above the plan adds the dataset's
 * remaining orders, also in dataset order, and a count above the dataset is cut to the dataset.
 */
export function chooseRows(
  task: EvalTask,
  records: readonly DatasetRecord[],
  count: number,
): ChosenRows {
  const plan = planRows(task, records, {
    sampleSize: DEFAULT_SAMPLE_SIZE,
    seed: DEFAULT_EVAL_SEED,
  });
  const wanted = Math.min(
    records.length,
    Math.max(0, Number.isFinite(count) ? Math.floor(count) : DEFAULT_ROW_COUNT),
  );
  const chosen = plan.slice(0, wanted).map((row) => row.record);
  const recorded = chosen.length;
  if (chosen.length < wanted) {
    const planned = new Set<DatasetRecord>(plan.map((row) => row.record));
    for (const record of records) {
      if (chosen.length >= wanted) break;
      if (!planned.has(record)) chosen.push(record);
    }
  }
  return {
    records: chosen,
    recorded,
    beyondRecorded: chosen.length - recorded,
    available: records.length,
  };
}
