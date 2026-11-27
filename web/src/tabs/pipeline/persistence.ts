import type { SettingsText } from '../../eval/runSettings';
import { parseChain, type ChainConfig } from './chain';
import { PIPELINE_PRESETS } from './presets';
import { EMPTY_LLM_PRICES, type LlmPriceText } from './summaryProjection';

/**
 * What the Pipeline tab remembers in this browser: the chain of each preset, the run settings and the chat model
 * prices the person typed. Tolerant of storage that is missing, full, corrupt or written by an older version of the
 * tab. Nothing secret is stored.
 */

export const PIPELINE_STORAGE_KEY = 'decision-lab.pipeline.v1';

/** The longest text kept for a setting or a price. Longer text is not a number the run settings accept. */
export const MAX_TEXT_LENGTH = 20;

/** The part of `Storage` this module uses, so tests can pass a plain object. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface PipelineStored {
  version: 1;
  /** The chain of each preset, by preset id. A preset without an entry starts from its default chain. */
  chains: Record<string, ChainConfig>;
  /** Only the settings the person changed. The others follow the defaults for the dataset. */
  settings: Partial<SettingsText>;
  prices: LlmPriceText;
}

export const emptyStored = (): PipelineStored => ({
  version: 1,
  chains: {},
  settings: {},
  prices: { ...EMPTY_LLM_PRICES },
});

const SETTING_FIELDS = [
  'sampleSize',
  'seed',
  'concurrency',
  'requestsPerMinute',
  'budgetUsd',
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const shortText = (value: unknown): string | null =>
  typeof value === 'string' && value.length <= MAX_TEXT_LENGTH ? value : null;

function parseSettings(value: unknown): Partial<SettingsText> {
  const settings: Partial<SettingsText> = {};
  if (!isRecord(value)) return settings;
  for (const field of SETTING_FIELDS) {
    const text = shortText(value[field]);
    if (text !== null) settings[field] = text;
  }
  return settings;
}

function parsePrices(value: unknown): LlmPriceText {
  if (!isRecord(value)) return { ...EMPTY_LLM_PRICES };
  return { input: shortText(value.input) ?? '', output: shortText(value.output) ?? '' };
}

/** Reads stored text of any shape. Data this module cannot make sense of gives the empty state. */
export function parseStored(raw: string | null | undefined): PipelineStored {
  const stored = emptyStored();
  if (!raw) return stored;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return stored;
  }
  if (!isRecord(value)) return stored;
  // Data from a newer version of the tab may mean something else, so it is left alone.
  if (typeof value.version === 'number' && value.version > 1) return stored;

  if (isRecord(value.chains)) {
    for (const preset of PIPELINE_PRESETS) {
      const chain = value.chains[preset.id];
      if (chain !== undefined) stored.chains[preset.id] = parseChain(chain, preset);
    }
  }
  stored.settings = parseSettings(value.settings);
  stored.prices = parsePrices(value.prices);
  return stored;
}

export function loadPipeline(storage: StorageLike | null | undefined): PipelineStored {
  if (!storage) return emptyStored();
  try {
    return parseStored(storage.getItem(PIPELINE_STORAGE_KEY));
  } catch {
    return emptyStored();
  }
}

export function savePipeline(
  storage: StorageLike | null | undefined,
  stored: PipelineStored,
): void {
  try {
    storage?.setItem(PIPELINE_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Storage can be unavailable or full; the choices then last until the page is closed.
  }
}

/** The browser's local storage, or null where there is none (server rendering, tests) or access is blocked. */
export function browserStorage(): StorageLike | null {
  try {
    const scope = globalThis as {
      window?: { localStorage?: StorageLike };
      localStorage?: StorageLike;
    };
    return scope.window?.localStorage ?? scope.localStorage ?? null;
  } catch {
    return null;
  }
}
