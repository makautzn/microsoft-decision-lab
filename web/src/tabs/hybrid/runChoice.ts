import { planRows, type DatasetRecord, type EvalTask, type SavedRun } from '@shared/index';
import { isChatModelRun } from './llmRun';

/**
 * Which saved runs can stand in for a run the tab would otherwise make. A run fits when it asked the same
 * questions of the same data and has every order that is being compared.
 */

export type RunKind = 'decision' | 'chat';

export const kindOfRun = (run: Pick<SavedRun, 'notes'>): RunKind =>
  isChatModelRun(run) ? 'chat' : 'decision';

const byKey = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** JSON with sorted keys, so equal content gives equal text whatever order the keys came in. */
export function stableJson(value: unknown): string {
  if (value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => byKey(a, b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** The parts of a task that decide what a model is asked. Targets and slices only change how answers are scored. */
export function taskFingerprint(task: EvalTask): string {
  const { datasetId, stateMode, stateTemplate, stateFields, questions, idColumn } = task;
  return stableJson({ datasetId, stateMode, stateTemplate, stateFields, questions, idColumn });
}

export interface WantedOrder {
  id: string;
  /** The order's data as stable text, which tells an order from another one with the same id. */
  key: string;
}

/** The orders being compared, in the order they are asked. */
export function wantedOrders(task: EvalTask, chosen: readonly DatasetRecord[]): WantedOrder[] {
  return planRows(task, chosen, { sampleSize: null, seed: null }).map((row) => ({
    id: row.id,
    key: stableJson(row.record),
  }));
}

/**
 * The run with only the wanted orders, in the run's own order. A saved run can hold more orders than are being
 * compared, and the head-to-head must score both runs on the same ones. An order a run repeats counts once.
 */
export function restrictToRows(run: SavedRun, wanted: readonly WantedOrder[]): SavedRun {
  const keys = new Map(wanted.map((order) => [order.id, order.key]));
  const seen = new Set<string>();
  const rows = run.rows.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return keys.get(row.id) === stableJson(row.record);
  });
  return rows.length === run.rows.length ? run : { ...run, rows };
}

export interface RunOption {
  run: SavedRun;
  /** Chosen orders the run has a row for, matched by id and by the order's data. */
  covered: number;
  /** The orders being compared. */
  total: number;
}

export const isUsable = (option: Pick<RunOption, 'covered' | 'total'>): boolean =>
  option.total > 0 && option.covered === option.total;

/** The saved runs of one kind that ran this task, with how many of the chosen orders each one has. */
export function runOptions(
  runs: readonly SavedRun[],
  kind: RunKind,
  task: EvalTask,
  chosen: readonly DatasetRecord[],
): RunOption[] {
  const fingerprint = taskFingerprint(task);
  const wanted = wantedOrders(task, chosen);
  return runs
    .filter((run) => kindOfRun(run) === kind && taskFingerprint(run.task) === fingerprint)
    .map((run) => {
      const records = new Map<string, string>();
      for (const row of run.rows)
        if (!records.has(row.id)) records.set(row.id, stableJson(row.record));
      return {
        run,
        covered: wanted.filter((order) => records.get(order.id) === order.key).length,
        total: wanted.length,
      };
    });
}
