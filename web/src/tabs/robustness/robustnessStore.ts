/**
 * Where the Robustness tab keeps its state, so leaving the tab does not cancel a run and coming back shows the
 * result: the saved settings, the datasets it has read, and the runs of this session. Module-level, read with
 * `useRobustness`. Results stay in memory only. Nothing here talks to the page except through `subscribe`.
 */
import { useSyncExternalStore } from 'react';
import type { DatasetManifest, DatasetRecord, LabError, Price, SavedRun } from '@shared/index';
import type { LabClient } from '../../api/client';
import { fetchDataset } from '../../eval/ingest';
import type { PoolClock } from '../../lib/pool';
import type { KeyValueStorage } from '../../prefs';
import { announcePlanProgress, describeOutcome, describeStart, runPlan } from './runPlan';
import type { PlanOutcome, PlanProgress } from './runPlan';
import { loadSettings, saveSettings, withOverrides, withoutOverrides } from './settings';
import type { SettingOverrides, StoredSettings } from './settings';
import { planSize } from './variants';
import type { RobustnessPlan, RobustnessTestId } from './variants';

export type DatasetState =
  | { status: 'loading' }
  | { status: 'ready'; manifest: DatasetManifest; records: DatasetRecord[] }
  | { status: 'failed'; error: LabError };

/** One run of one test on one scenario. A new run of the same test replaces it. */
export interface RunEntry {
  scenarioId: string;
  plan: RobustnessPlan;
  /** Tells whether the settings (and the mode) are still the ones this run used. */
  signature: string;
  mode: SavedRun['mode'];
  phase: 'running' | 'finished';
  /** The person asked to stop and the run is finishing the requests already on their way. */
  cancelling: boolean;
  progress: PlanProgress | null;
  outcome: PlanOutcome | null;
  startedAt: number;
  budgetUsd: number | null;
}

/** Said to a screen reader through the announcer; `seq` makes the same text announce again. */
export interface Announcement {
  seq: number;
  text: string;
}

export interface RobustnessState {
  stored: StoredSettings;
  datasets: Record<string, DatasetState>;
  /** By `runKey(scenarioId, testId)`. */
  runs: Record<string, RunEntry>;
  /** The key of the run that is going. Only one runs at a time. */
  active: string | null;
  announcement: Announcement;
}

export const runKey = (scenarioId: string, testId: RobustnessTestId): string =>
  `${scenarioId}:${testId}`;

let storage: KeyValueStorage | undefined | null = null;
let state: RobustnessState | null = null;
let controller: AbortController | null = null;
const datasetRequests = new Map<string, Promise<DatasetState>>();
const listeners = new Set<() => void>();

/** Browser storage, looked up on first use so importing this file touches nothing. */
function currentStorage(): KeyValueStorage | undefined {
  if (storage !== null) return storage;
  try {
    storage = window.localStorage;
  } catch {
    storage = undefined;
  }
  return storage;
}

/** Replaces where settings are kept and starts again from what is stored there. Used by tests. */
export function setRobustnessStorage(next: KeyValueStorage | undefined): void {
  storage = next;
  state = null;
}

function createInitialState(): RobustnessState {
  return {
    stored: loadSettings(currentStorage()),
    datasets: {},
    runs: {},
    active: null,
    announcement: { seq: 0, text: '' },
  };
}

function current(): RobustnessState {
  state ??= createInitialState();
  return state;
}

function update(patch: Partial<RobustnessState>): void {
  state = { ...current(), ...patch };
  for (const listener of listeners) listener();
}

function say(text: string): Announcement {
  return { seq: current().announcement.seq + 1, text };
}

function changeStored(next: StoredSettings): void {
  if (next === current().stored) return;
  saveSettings(currentStorage(), next);
  update({ stored: next });
}

export function getRobustness(): RobustnessState {
  return current();
}

export function subscribeRobustness(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useRobustness(): RobustnessState {
  return useSyncExternalStore(subscribeRobustness, getRobustness, getRobustness);
}

/** Stops any run, forgets everything and re-reads the settings. Used by tests. */
export function resetRobustnessStore(): void {
  controller?.abort();
  controller = null;
  datasetRequests.clear();
  state = null;
  for (const listener of listeners) listener();
}

// ---------------------------------------------------------------------------------------------------
// Settings

export function selectScenario(scenarioId: string): void {
  const stored = current().stored;
  if (stored.scenarioId === scenarioId) return;
  changeStored({ ...stored, scenarioId });
}

export function selectTest(testId: RobustnessTestId): void {
  const stored = current().stored;
  if (stored.testId === testId) return;
  changeStored({ ...stored, testId });
}

export function setBudget(budget: string): void {
  const stored = current().stored;
  if (stored.budget === budget) return;
  changeStored({ ...stored, budget });
}

/** Keeps the changes a person made to one test's settings for one scenario. */
export function setOverrides<T extends RobustnessTestId>(
  scenarioId: string,
  testId: T,
  patch: SettingOverrides<T>,
): void {
  changeStored(withOverrides(current().stored, scenarioId, testId, patch));
}

/** Forgets those changes, which brings back the defaults. */
export function resetOverrides(scenarioId: string, testId: RobustnessTestId): void {
  changeStored(withoutOverrides(current().stored, scenarioId, testId));
}

// ---------------------------------------------------------------------------------------------------
// Datasets

/** Reads a dataset once, and again after a failure. Callers at the same moment share one request. */
export function ensureDataset(
  client: Pick<LabClient, 'dataset'>,
  datasetId: string,
): Promise<DatasetState> {
  const known = current().datasets[datasetId];
  if (known?.status === 'ready') return Promise.resolve(known);
  const pending = datasetRequests.get(datasetId);
  if (pending) return pending;
  update({ datasets: { ...current().datasets, [datasetId]: { status: 'loading' } } });
  const request = fetchDataset(client, datasetId).then((result): DatasetState => {
    const next: DatasetState = result.ok
      ? { status: 'ready', manifest: result.value.manifest, records: result.value.records }
      : { status: 'failed', error: result.error };
    if (datasetRequests.get(datasetId) === request) {
      datasetRequests.delete(datasetId);
      update({ datasets: { ...current().datasets, [datasetId]: next } });
    }
    return next;
  });
  datasetRequests.set(datasetId, request);
  return request;
}

// ---------------------------------------------------------------------------------------------------
// Running

export interface StartRunOptions {
  client: Pick<LabClient, 'decide'>;
  scenarioId: string;
  plan: RobustnessPlan;
  signature: string;
  mode: SavedRun['mode'];
  concurrency: number;
  price: Price | null;
  budgetUsd: number | null;
  now?: () => number;
  clock?: PoolClock;
}

function patchRun(key: string, patch: Partial<RunEntry>, announce?: string | null): void {
  const run = current().runs[key];
  if (!run) return;
  update({
    runs: { ...current().runs, [key]: { ...run, ...patch } },
    ...(announce ? { announcement: say(announce) } : {}),
  });
}

/** What a run that broke unexpectedly looks like: nothing was kept and the person is told once. */
function brokenOutcome(plan: RobustnessPlan): PlanOutcome {
  return {
    arms: plan.arms.map((arm) => ({
      armId: arm.id,
      label: arm.label,
      planned: arm.records.length,
      run: null,
      counts: null,
    })),
    stopReason: 'fatal_errors',
    stopCode: 'internal',
    stopMessage: 'The run stopped unexpectedly. Nothing was kept. Run it again.',
    spentUsd: null,
    firstError: null,
  };
}

/**
 * Starts the plan unless another run is going. The run keeps going when the person leaves the tab. Resolves with
 * the outcome, or with null when nothing started.
 */
export async function startRun(options: StartRunOptions): Promise<PlanOutcome | null> {
  if (current().active !== null) return null;
  const { plan, scenarioId } = options;
  const key = runKey(scenarioId, plan.testId);
  const abort = new AbortController();
  controller = abort;
  const size = planSize(plan);
  const entry: RunEntry = {
    scenarioId,
    plan,
    signature: options.signature,
    mode: options.mode,
    phase: 'running',
    cancelling: false,
    progress: null,
    outcome: null,
    startedAt: (options.now ?? Date.now)(),
    budgetUsd: options.budgetUsd,
  };
  update({
    runs: { ...current().runs, [key]: entry },
    active: key,
    announcement: say(describeStart(size.requests, size.variants)),
  });

  let quarter = 0;
  let outcome: PlanOutcome;
  try {
    outcome = await runPlan({
      client: options.client,
      plan,
      mode: options.mode,
      scenarioId,
      concurrency: options.concurrency,
      price: options.price,
      budgetUsd: options.budgetUsd,
      signal: abort.signal,
      ...(options.now ? { now: options.now } : {}),
      ...(options.clock ? { clock: options.clock } : {}),
      onProgress: (progress) => {
        const note = announcePlanProgress(quarter, progress);
        quarter = note.quarter;
        patchRun(key, { progress }, note.text);
      },
    });
  } catch {
    outcome = brokenOutcome(plan);
  }
  if (controller === abort) controller = null;
  patchRun(
    key,
    { phase: 'finished', cancelling: false, progress: null, outcome },
    describeOutcome(outcome),
  );
  if (current().active === key) update({ active: null });
  return outcome;
}

/** Stops the run that is going. Requests already on their way are let go, and what finished is kept. */
export function cancelRun(): void {
  const key = current().active;
  if (key === null || !controller) return;
  patchRun(key, { cancelling: true });
  controller.abort();
}
