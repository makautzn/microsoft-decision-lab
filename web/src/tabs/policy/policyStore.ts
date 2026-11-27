import { useSyncExternalStore } from 'react';
import type { BandPolicy } from '@shared/index';
import { DEFAULT_BANDS, DEFAULT_BASE_RATE, DEFAULT_CAPACITY, ILLUSTRATIVE_COSTS } from './defaults';
import { clampBaseRate, formatField, parseField, type FieldName, type FieldResult } from './fields';

/**
 * The settings of the Policy tab, kept outside React so that leaving the tab and coming back keeps
 * the costs, the base rate, the bands and the capacity. Nothing is written to browser storage.
 */
export type PolicyValues = Record<FieldName, number>;
export type PolicyTexts = Record<FieldName, string>;

export interface PolicyState {
  /** What the calculation uses: the last valid number for each field. */
  values: PolicyValues;
  /** What is in each input, valid or not. */
  texts: PolicyTexts;
  /** Which run and target the bands and base rate were last set for; null before the first visit. */
  scope: string | null;
  /** The chosen binary target for each run, as an index into the run's binary targets. */
  targets: ReadonlyMap<string, number>;
  /** Suggested fraud share by dataset id; null means the dataset has none. Missing means not fetched yet. */
  datasetRates: ReadonlyMap<string, number | null>;
}

function mapFields<T>(read: (name: FieldName) => T): Record<FieldName, T> {
  return {
    missedFraud: read('missedFraud'),
    reviewCase: read('reviewCase'),
    falseHold: read('falseHold'),
    reviewerRecall: read('reviewerRecall'),
    baseRate: read('baseRate'),
    reviewFrom: read('reviewFrom'),
    holdFrom: read('holdFrom'),
    ordersPerDay: read('ordersPerDay'),
    reviewsPerDay: read('reviewsPerDay'),
  };
}

const DEFAULT_VALUES: PolicyValues = {
  missedFraud: ILLUSTRATIVE_COSTS.missedFraud,
  reviewCase: ILLUSTRATIVE_COSTS.reviewCase,
  falseHold: ILLUSTRATIVE_COSTS.falseHold,
  reviewerRecall: ILLUSTRATIVE_COSTS.reviewerRecall,
  baseRate: DEFAULT_BASE_RATE,
  reviewFrom: DEFAULT_BANDS.reviewFrom,
  holdFrom: DEFAULT_BANDS.holdFrom,
  ordersPerDay: DEFAULT_CAPACITY.ordersPerDay,
  reviewsPerDay: DEFAULT_CAPACITY.reviewsPerDay,
};

function initialState(): PolicyState {
  return {
    values: DEFAULT_VALUES,
    texts: mapFields((name) => formatField(name, DEFAULT_VALUES[name])),
    scope: null,
    targets: new Map(),
    datasetRates: new Map(),
  };
}

let state: PolicyState = initialState();
const listeners = new Set<() => void>();

function emit(next: PolicyState): void {
  state = next;
  for (const listener of [...listeners]) listener();
}

export function getPolicyStore(): PolicyState {
  return state;
}

export function subscribePolicyStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePolicyStore(): PolicyState {
  return useSyncExternalStore(subscribePolicyStore, getPolicyStore, getPolicyStore);
}

/** For tests. */
export function resetPolicyStore(): void {
  emit(initialState());
}

/** The number the text parses back to, so that the text and the value always agree. */
function canonical(name: FieldName, value: number): { text: string; value: number } | null {
  const text = formatField(name, value);
  const parsed = parseField(name, text);
  return parsed.ok ? { text, value: parsed.value } : null;
}

/**
 * Stores what the person typed. A valid text also becomes the value the calculation uses; an invalid
 * one is kept as typed and the last valid value stays in use. Returns the parse result.
 */
export function editField(name: FieldName, text: string): FieldResult {
  const parsed = parseField(name, text);
  const values =
    parsed.ok && parsed.value !== state.values[name]
      ? { ...state.values, [name]: parsed.value }
      : state.values;
  if (state.texts[name] === text && values === state.values) return parsed;
  emit({ ...state, texts: { ...state.texts, [name]: text }, values });
  return parsed;
}

/** Sets a field from a slider or a button; values the field cannot hold are ignored. */
export function setFieldValue(name: FieldName, value: number): void {
  const next = canonical(name, value);
  if (!next) return;
  editField(name, next.text);
}

/** Sets both thresholds in one update. */
export function setBands(bands: BandPolicy): void {
  const review = canonical('reviewFrom', bands.reviewFrom);
  const hold = canonical('holdFrom', bands.holdFrom);
  if (!review || !hold) return;
  emit({
    ...state,
    texts: { ...state.texts, reviewFrom: review.text, holdFrom: hold.text },
    values: { ...state.values, reviewFrom: review.value, holdFrom: hold.value },
  });
}

export function selectTarget(runId: string, index: number): void {
  if (state.targets.get(runId) === index) return;
  emit({ ...state, targets: new Map(state.targets).set(runId, index) });
}

/** The chosen binary target of a run, kept inside 0..count-1. */
export function targetChoice(store: PolicyState, runId: string, count: number): number {
  if (count <= 0) return 0;
  const stored = store.targets.get(runId) ?? 0;
  return Math.min(count - 1, Math.max(0, Math.floor(stored)));
}

const usableRate = (rate: number | null | undefined): number | null =>
  typeof rate === 'number' && Number.isFinite(rate) && rate > 0 && rate < 1 ? rate : null;

/** Remembers the suggested fraud share of several datasets in one update; anything outside 0 to 1 counts as no suggestion. */
export function rememberDatasetRates(
  entries: ReadonlyArray<readonly [string, number | null | undefined]>,
): void {
  const next = new Map(state.datasetRates);
  let changed = false;
  for (const [datasetId, rate] of entries) {
    const usable = usableRate(rate);
    if (next.has(datasetId) && next.get(datasetId) === usable) continue;
    next.set(datasetId, usable);
    changed = true;
  }
  if (changed) emit({ ...state, datasetRates: next });
}

export function rememberDatasetRate(datasetId: string, rate: number | null | undefined): void {
  rememberDatasetRates([[datasetId, rate]]);
}

/** The key for one run and one of its yes or no questions, as the index among the run's binary targets. */
export const runScope = (runId: string, targetIndex: number): string => `${runId}::${targetIndex}`;

export interface ScopeDefaults {
  /** The dataset's fraud share; it is clamped to what the model accepts. */
  baseRate: number;
  /** The bands to start from, given the values with the new base rate; null keeps the default bands. */
  bandsFor(values: PolicyValues): BandPolicy | null;
}

/**
 * Starts a new run and target: the fraud share goes back to the dataset's and the bands to the
 * cheapest bands for that data. Costs, reviewer recall and capacity stay as the person set them.
 * Does nothing (and returns false) when the scope is already the current one.
 */
export function enterPolicyScope(scope: string, defaults: ScopeDefaults): boolean {
  if (state.scope === scope) return false;
  const rate = canonical('baseRate', clampBaseRate(defaults.baseRate));
  const withRate: PolicyValues = {
    ...state.values,
    baseRate: rate ? rate.value : DEFAULT_BASE_RATE,
  };
  const bands = defaults.bandsFor(withRate) ?? DEFAULT_BANDS;
  const review = canonical('reviewFrom', bands.reviewFrom);
  const hold = canonical('holdFrom', bands.holdFrom);
  const values: PolicyValues = {
    ...withRate,
    reviewFrom: review ? review.value : DEFAULT_BANDS.reviewFrom,
    holdFrom: hold ? hold.value : DEFAULT_BANDS.holdFrom,
  };
  emit({
    ...state,
    scope,
    values,
    texts: {
      ...state.texts,
      baseRate: formatField('baseRate', values.baseRate),
      reviewFrom: formatField('reviewFrom', values.reviewFrom),
      holdFrom: formatField('holdFrom', values.holdFrom),
    },
  });
  return true;
}
