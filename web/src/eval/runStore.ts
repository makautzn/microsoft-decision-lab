import { useSyncExternalStore } from 'react';
import {
  parseSavedRun,
  runFileName,
  serializeSavedRun,
  type ParseRunResult,
  type SavedRun,
} from '@shared/index';

/**
 * Finished batch runs, kept in memory for the life of the page. Evaluate adds a run when one finishes;
 * Policy, Robustness and the A/B comparison read the selected run. Nothing is written to browser storage,
 * because an uploaded dataset may be real customer data. Saving a run to a file is an explicit action.
 */

/** The oldest run is dropped once there are more than this. A run can hold 20,000 rows. */
export const MAX_STORED_RUNS = 8;

export interface RunStoreState {
  /** Newest first. */
  runs: readonly SavedRun[];
  /** The run other tabs work on. Null only when there are no runs. */
  selectedId: string | null;
}

const EMPTY: RunStoreState = { runs: [], selectedId: null };

let state: RunStoreState = EMPTY;
const listeners = new Set<() => void>();

function update(next: RunStoreState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function getRunStore(): RunStoreState {
  return state;
}

export function subscribeRunStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useRunStore(): RunStoreState {
  return useSyncExternalStore(subscribeRunStore, getRunStore, getRunStore);
}

/** The selected run, or null. */
export function selectedRunOf(current: RunStoreState): SavedRun | null {
  return current.runs.find((run) => run.id === current.selectedId) ?? null;
}

export function useSelectedRun(): SavedRun | null {
  return selectedRunOf(useRunStore());
}

/** Adds a run, selects it, and replaces a stored run with the same id. */
export function addRun(run: SavedRun): void {
  const others = state.runs.filter((stored) => stored.id !== run.id);
  update({ runs: [run, ...others].slice(0, MAX_STORED_RUNS), selectedId: run.id });
}

export function selectRun(id: string): void {
  if (state.selectedId !== id && state.runs.some((run) => run.id === id))
    update({ ...state, selectedId: id });
}

/** Removes a run. If it was selected, the newest remaining run is selected. */
export function removeRun(id: string): void {
  const runs = state.runs.filter((run) => run.id !== id);
  if (runs.length === state.runs.length) return;
  update({ runs, selectedId: state.selectedId === id ? (runs[0]?.id ?? null) : state.selectedId });
}

export function clearRuns(): void {
  update(EMPTY);
}

/** Reads a run file and adds it. A run whose id is already stored replaces that run. */
export function importRun(text: string): ParseRunResult {
  const result = parseSavedRun(text);
  if (result.ok) addRun(result.run);
  return result;
}

/** The text to save and a name for the file, or null when the run is not stored. */
export function exportRun(id: string): { fileName: string; text: string } | null {
  const run = state.runs.find((stored) => stored.id === id);
  return run ? { fileName: runFileName(run), text: serializeSavedRun(run) } : null;
}

/** Back to no runs. Used by tests. */
export function resetRunStore(): void {
  update(EMPTY);
}
