import type { KeyValueStorage } from '../../prefs';
import { DEFAULT_SYSTEM_PROMPT, MAX_SYSTEM_PROMPT_LENGTH } from './llmPrompt';
import { DEFAULT_ROW_COUNT, clampRowCount } from './rows';

/**
 * What the Hybrid tab remembers. The prompt, the number of orders, the chat-model prices and the thresholds
 * are kept in this browser. The budget and the reply token limit last for the page, so a cap set last week
 * cannot stop a run today without the person noticing. No secret is ever kept: the chat model's key goes to
 * the lab server and is never read back.
 */

export const HYBRID_KEY = 'decision-lab.hybrid.v1';

const MAX_PRICE_TEXT = 32;
const MAX_SCENARIO_ID = 100;

/** Thresholds the person set, for the scenario they set them on. */
export interface ChosenBands {
  scenarioId: string;
  low: number;
  high: number;
}

export interface HybridState {
  systemPrompt: string;
  rowCount: number;
  /** US dollars per one million tokens, as typed. Empty until the person enters one: the lab ships no model prices. */
  chatInputPrice: string;
  chatOutputPrice: string;
  /** Null uses the scenario's own suggestion. */
  bands: ChosenBands | null;
  /** Page only. US dollars as typed; empty means no cap. */
  budget: string;
  /** Page only. Output token limit as typed; empty leaves it to the server. */
  maxReplyTokens: string;
}

export const DEFAULT_HYBRID_STATE: Readonly<HybridState> = {
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  rowCount: DEFAULT_ROW_COUNT,
  chatInputPrice: '',
  chatOutputPrice: '',
  bands: null,
  budget: '',
  maxReplyTokens: '',
};

interface SavedState {
  systemPrompt?: string;
  rowCount: number;
  chatInputPrice: string;
  chatOutputPrice: string;
  bands?: ChosenBands;
}

function toSaved(state: HybridState): SavedState {
  return {
    // A prompt that is still the default is not saved, so a better default reaches everyone who never edited it.
    ...(state.systemPrompt === DEFAULT_SYSTEM_PROMPT ? {} : { systemPrompt: state.systemPrompt }),
    rowCount: state.rowCount,
    chatInputPrice: state.chatInputPrice,
    chatOutputPrice: state.chatOutputPrice,
    ...(state.bands ? { bands: state.bands } : {}),
  };
}

const shortText = (value: unknown): string =>
  typeof value === 'string' && value.length <= MAX_PRICE_TEXT ? value : '';

const isUnit = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;

function readBands(value: unknown): ChosenBands | null {
  if (typeof value !== 'object' || value === null) return null;
  const { scenarioId, low, high } = value as Record<string, unknown>;
  if (typeof scenarioId !== 'string' || scenarioId === '' || scenarioId.length > MAX_SCENARIO_ID)
    return null;
  if (!isUnit(low) || !isUnit(high) || low > high) return null;
  return { scenarioId, low, high };
}

/** What was saved, or the defaults for anything missing or unusable. */
export function loadHybridState(storage: KeyValueStorage | undefined): HybridState {
  if (!storage) return { ...DEFAULT_HYBRID_STATE };
  try {
    const parsed: unknown = JSON.parse(storage.getItem(HYBRID_KEY) ?? 'null');
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      return { ...DEFAULT_HYBRID_STATE };
    const { systemPrompt, rowCount, chatInputPrice, chatOutputPrice, bands } = parsed as Record<
      string,
      unknown
    >;
    return {
      ...DEFAULT_HYBRID_STATE,
      systemPrompt:
        typeof systemPrompt === 'string' && systemPrompt.length <= MAX_SYSTEM_PROMPT_LENGTH
          ? systemPrompt
          : DEFAULT_SYSTEM_PROMPT,
      rowCount: typeof rowCount === 'number' ? clampRowCount(rowCount) : DEFAULT_ROW_COUNT,
      chatInputPrice: shortText(chatInputPrice),
      chatOutputPrice: shortText(chatOutputPrice),
      bands: readBands(bands),
    };
  } catch {
    return { ...DEFAULT_HYBRID_STATE };
  }
}

export function saveHybridState(storage: KeyValueStorage | undefined, state: HybridState): void {
  try {
    storage?.setItem(HYBRID_KEY, JSON.stringify(toSaved(state)));
  } catch {
    // Storage can be unavailable or full; the settings then last for this tab only.
  }
}

/** Applies the limits the tab relies on, so a caller cannot put the store in a state the page cannot show. */
function clean(patch: Partial<HybridState>): Partial<HybridState> {
  const next = { ...patch };
  if (next.rowCount !== undefined) next.rowCount = clampRowCount(next.rowCount);
  if (next.systemPrompt !== undefined)
    next.systemPrompt = next.systemPrompt.slice(0, MAX_SYSTEM_PROMPT_LENGTH);
  if (next.chatInputPrice !== undefined)
    next.chatInputPrice = next.chatInputPrice.slice(0, MAX_PRICE_TEXT);
  if (next.chatOutputPrice !== undefined)
    next.chatOutputPrice = next.chatOutputPrice.slice(0, MAX_PRICE_TEXT);
  if (next.budget !== undefined) next.budget = next.budget.slice(0, MAX_PRICE_TEXT);
  if (next.maxReplyTokens !== undefined)
    next.maxReplyTokens = next.maxReplyTokens.slice(0, MAX_PRICE_TEXT);
  if (next.bands) {
    const { scenarioId, low, high } = next.bands;
    next.bands = readBands({ scenarioId, low, high });
  }
  return next;
}

export interface HybridStore {
  getSnapshot(): HybridState;
  subscribe(listener: () => void): () => void;
  /** Changes the given settings. Nothing happens, and nothing is saved, when they already have these values. */
  update(patch: Partial<HybridState>): void;
  /** Back to the defaults, and the saved copy is overwritten with them. */
  reset(): void;
}

/** One shared copy, so every part of the tab reads the same settings. Saves only when a saved setting changes. */
export function createHybridStore(storage: KeyValueStorage | undefined): HybridStore {
  let state = loadHybridState(storage);
  const listeners = new Set<() => void>();

  const replace = (next: HybridState): void => {
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    const saveNeeded = JSON.stringify(toSaved(next)) !== JSON.stringify(toSaved(state));
    state = next;
    if (saveNeeded) saveHybridState(storage, state);
    for (const listener of listeners) listener();
  };

  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update: (patch) => {
      replace({ ...state, ...clean(patch) });
    },
    reset: () => {
      replace({ ...DEFAULT_HYBRID_STATE });
    },
  };
}
