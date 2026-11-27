import { useSyncExternalStore } from 'react';
import type { Answer, LabError, LabErrorCode, LabMode, Usage } from '@shared/index';
import type { LabClient } from '../../api/client';
import { fetchDataset, type LoadedDataset } from '../../eval/ingest';
import type { EvaluationOutcome, RunProgress, StopReason } from '../../eval/runEvaluation';
import type { SettingsText } from '../../eval/runSettings';
import {
  defaultChain,
  type ChainConfig,
  type ChainOutcome,
  type OrderStatus,
  type ReplayRow,
  type Verdict,
} from './chain';
import {
  MAX_TEXT_LENGTH,
  browserStorage,
  emptyStored,
  loadPipeline,
  savePipeline,
  type PipelineStored,
} from './persistence';
import type { PipelinePreset, StageKind } from './presets';
import type { LlmPriceText, SummarySample } from './summaryProjection';

/**
 * The Pipeline tab keeps its state here, outside React, so a run that finishes while another tab is open is
 * waiting when the person comes back. Only the chains, the run settings and the chat model prices reach
 * browser storage; answers, orders and results last until the page is closed.
 */

/* ------------------------------------------------------------------ one order */

/** What one stage did with the order. */
export interface StageRun {
  kind: StageKind;
  /** The answer to the stage's question; null when the call failed. */
  answer: Answer | null;
  /** The number the stage's rule reads, or null without a usable answer. */
  signal: number | null;
  verdict: Verdict;
  /** The rule's outcome, when this stage settled the order. */
  outcome: string | null;
  latencyMs: number | null;
  usage: Usage | null;
  source: 'live' | 'recorded' | null;
  error: LabError | null;
}

export type SummaryUnavailable = 'no_chat' | 'recorded';

/** The optional investigator summary of one order. */
export type SummaryState =
  | { status: 'off' }
  /** The order was settled before the queue, or a stage failed, so there is nothing to summarise. */
  | { status: 'not_needed' }
  | { status: 'unavailable'; reason: SummaryUnavailable }
  | { status: 'running' }
  | { status: 'cancelled' }
  | { status: 'done'; text: string; ms: number | null; usage: Usage | null; model: string }
  | { status: 'failed'; error: LabError };

export interface SingleRun {
  id: string;
  orderId: string;
  presetId: string;
  mode: LabMode;
  signature: string;
  /** The chain as it was when the run started, so the rows keep their rule wording when the chain is edited. */
  chain: ChainConfig;
  status: 'running' | 'finished' | 'cancelled';
  /** The stage being asked now. */
  asking: StageKind | null;
  /** The stages that were asked, in order. */
  asked: StageRun[];
  /** Set when the stages are done: where the order ended up. */
  outcome: ChainOutcome | null;
  summary: SummaryState;
}

/** A finished run, in the short list under the result. */
export interface HistoryEntry {
  id: string;
  orderId: string;
  presetId: string;
  signature: string;
  /** Each stage asked and what it did, then the queue: "Route passed on; Guard settled as Released after check". */
  path: string;
  status: OrderStatus;
  outcome: string | null;
  totalMs: number | null;
}

export const MAX_HISTORY = 5;

/* ------------------------------------------------------------------ dataset */

export type DatasetState =
  | { status: 'idle' }
  | { status: 'loading'; datasetId: string }
  | { status: 'ready'; datasetId: string; dataset: LoadedDataset }
  | { status: 'failed'; datasetId: string; error: LabError };

/* ------------------------------------------------------------------ sample */

export interface BatchStageStatus {
  kind: StageKind;
  state: 'waiting' | 'running' | 'done';
  progress: RunProgress;
}

export interface BatchResult {
  presetId: string;
  mode: LabMode;
  /** Orders in the sample. Each asked stage covers all of them unless the run stopped early. */
  planned: number;
  /** The saved answers of the stages, joined by order. Orders that were never asked are absent. */
  rows: ReplayRow[];
  /** The stages that were asked, in the order asked. */
  asked: StageKind[];
  stop: { reason: StopReason; code: LabErrorCode | null } | null;
  budgetUsd: number | null;
  firstError: EvaluationOutcome['firstError'];
  /** The counts of all asked stages added together. */
  counts: RunProgress;
}

export interface BatchState {
  status: 'idle' | 'running' | 'finished';
  stages: BatchStageStatus[];
  /** Orders in the sample, known once the run starts. */
  planned: number;
  result: BatchResult | null;
}

export type SummariesStatus = 'idle' | 'running' | 'finished';

/** The few summaries written for "Summarise a few", and what they measured. */
export interface SummariesState {
  status: SummariesStatus;
  /** How many summaries were asked for. */
  total: number;
  samples: SummarySample[];
  results: { id: string; text: string }[];
  error: LabError | null;
}

/* ------------------------------------------------------------------ store */

export interface PipelineState {
  stored: PipelineStored;
  /** The order chosen in "Try one order". Null follows the first order of the list. */
  orderId: string | null;
  single: SingleRun | null;
  history: readonly HistoryEntry[];
  dataset: DatasetState;
  batch: BatchState;
  summaries: SummariesState;
}

export const IDLE_BATCH: BatchState = { status: 'idle', stages: [], planned: 0, result: null };
export const IDLE_SUMMARIES: SummariesState = {
  status: 'idle',
  total: 0,
  samples: [],
  results: [],
  error: null,
};

function createInitialState(): PipelineState {
  return {
    stored: emptyStored(),
    orderId: null,
    single: null,
    history: [],
    dataset: { status: 'idle' },
    batch: IDLE_BATCH,
    summaries: IDLE_SUMMARIES,
  };
}

let state: PipelineState = createInitialState();
let storedLoaded = false;
let datasetRequest: Promise<DatasetState> | null = null;
const listeners = new Set<() => void>();
const resetHooks = new Set<() => void>();

/** The saved choices are read on first use, not on import, so a page without storage still loads. */
export function getPipeline(): PipelineState {
  if (!storedLoaded) {
    storedLoaded = true;
    state = { ...state, stored: loadPipeline(browserStorage()) };
  }
  return state;
}

export function subscribePipeline(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePipeline(): PipelineState {
  return useSyncExternalStore(subscribePipeline, getPipeline, getPipeline);
}

/** For the modules that run things: change part of the state and tell the subscribers. */
export function patchPipeline(change: Partial<PipelineState>): void {
  state = { ...getPipeline(), ...change };
  for (const listener of [...listeners]) listener();
}

/** For the modules that run things: do this when the state is reset, to stop what is running. */
export function onPipelineReset(hook: () => void): void {
  resetHooks.add(hook);
}

/** Back to the start, with nothing read from storage. Used by tests. */
export function resetPipeline(): void {
  for (const hook of resetHooks) hook();
  datasetRequest = null;
  storedLoaded = false;
  state = createInitialState();
  for (const listener of [...listeners]) listener();
}

/* ------------------------------------------------------------------ chains, settings and prices */

export const chainFor = (stored: PipelineStored, preset: PipelinePreset): ChainConfig =>
  stored.chains[preset.id] ?? defaultChain(preset);

function commit(next: PipelineStored): void {
  savePipeline(browserStorage(), next);
  patchPipeline({ stored: next });
}

/** Changes the chain of one preset and keeps it. */
export function editChain(preset: PipelinePreset, edit: (chain: ChainConfig) => ChainConfig): void {
  const { stored } = getPipeline();
  commit({ ...stored, chains: { ...stored.chains, [preset.id]: edit(chainFor(stored, preset)) } });
}

/** Back to the default chain of one preset. */
export function resetChain(preset: PipelinePreset): void {
  const { stored } = getPipeline();
  commit({
    ...stored,
    chains: Object.fromEntries(Object.entries(stored.chains).filter(([id]) => id !== preset.id)),
  });
}

export function setSetting(field: keyof SettingsText, value: string): void {
  const { stored } = getPipeline();
  commit({ ...stored, settings: { ...stored.settings, [field]: value.slice(0, MAX_TEXT_LENGTH) } });
}

export function resetSettings(): void {
  const { stored } = getPipeline();
  commit({ ...stored, settings: {} });
}

export function setLlmPrice(field: keyof LlmPriceText, value: string): void {
  const { stored } = getPipeline();
  commit({ ...stored, prices: { ...stored.prices, [field]: value.slice(0, MAX_TEXT_LENGTH) } });
}

/* ------------------------------------------------------------------ order and dataset */

export function selectOrder(orderId: string | null): void {
  patchPipeline({ orderId });
}

/** Loads the dataset once, and again after a failure. Concurrent callers share one request. */
export function loadPipelineDataset(
  client: Pick<LabClient, 'dataset'>,
  datasetId: string,
): Promise<DatasetState> {
  const current = getPipeline().dataset;
  if (current.status === 'ready' && current.datasetId === datasetId)
    return Promise.resolve(current);
  if (datasetRequest && current.status === 'loading' && current.datasetId === datasetId)
    return datasetRequest;
  patchPipeline({ dataset: { status: 'loading', datasetId } });
  const request = fetchDataset(client, datasetId).then((result): DatasetState => {
    const next: DatasetState = result.ok
      ? { status: 'ready', datasetId, dataset: result.value }
      : { status: 'failed', datasetId, error: result.error };
    if (datasetRequest === request) {
      datasetRequest = null;
      patchPipeline({ dataset: next });
    }
    return next;
  });
  datasetRequest = request;
  return request;
}
