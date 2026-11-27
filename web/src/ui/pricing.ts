import {
  DEFAULT_PRESET_ID,
  isPresetId,
  parsePrice,
  presetById,
  type Price,
  type PricePreset,
} from '@shared/cost';
import type { KeyValueStorage } from '../prefs';

export const PRICING_KEY = 'decision-lab.pricing.v1';

export interface PricingPrefs {
  presetId: PricePreset['id'] | 'custom';
  /** USD per one million input tokens: the preset's list price, or the person's own price when `presetId` is 'custom'. */
  inputPerMillionUsd: number;
}

const isPriceNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const presetPrefs = (id: PricePreset['id']): PricingPrefs => ({
  presetId: id,
  inputPerMillionUsd: presetById(id).inputPerMillionUsd,
});

export const DEFAULT_PRICING: PricingPrefs = presetPrefs(DEFAULT_PRESET_ID);

/** Saved choice, or the default preset when nothing usable is stored. A preset always takes its current list price. */
export function loadPricing(storage: KeyValueStorage | undefined): PricingPrefs {
  if (!storage) return DEFAULT_PRICING;
  try {
    const parsed: unknown = JSON.parse(storage.getItem(PRICING_KEY) ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_PRICING;
    const { presetId, inputPerMillionUsd } = parsed as Record<string, unknown>;
    if (isPresetId(presetId)) return presetPrefs(presetId);
    if (presetId === 'custom' && isPriceNumber(inputPerMillionUsd))
      return { presetId, inputPerMillionUsd };
    return DEFAULT_PRICING;
  } catch {
    return DEFAULT_PRICING;
  }
}

export function savePricing(storage: KeyValueStorage | undefined, prefs: PricingPrefs): void {
  try {
    storage?.setItem(
      PRICING_KEY,
      JSON.stringify({ presetId: prefs.presetId, inputPerMillionUsd: prefs.inputPerMillionUsd }),
    );
  } catch {
    // Storage can be unavailable or full; the price then lasts for this tab only.
  }
}

/** The price to calculate with. Output tokens are not charged, so a custom price has an output rate of 0. */
export function resolvePrice(prefs: PricingPrefs): Price {
  if (prefs.presetId === 'custom' && isPriceNumber(prefs.inputPerMillionUsd)) {
    return { inputPerMillionUsd: prefs.inputPerMillionUsd, outputPerMillionUsd: 0 };
  }
  const preset = presetById(prefs.presetId === 'custom' ? DEFAULT_PRESET_ID : prefs.presetId);
  return {
    inputPerMillionUsd: preset.inputPerMillionUsd,
    outputPerMillionUsd: preset.outputPerMillionUsd,
  };
}

/** Choosing 'custom' keeps the current number as the starting point; an unknown id changes nothing. */
export function withPreset(prefs: PricingPrefs, id: string): PricingPrefs {
  if (id === 'custom') {
    return prefs.presetId === 'custom'
      ? prefs
      : { presetId: 'custom', inputPerMillionUsd: prefs.inputPerMillionUsd };
  }
  if (!isPresetId(id) || id === prefs.presetId) return prefs;
  return presetPrefs(id);
}

/** Typing a price makes it a custom price. Text that is not a price changes nothing. */
export function withCustomInput(prefs: PricingPrefs, text: string): PricingPrefs {
  const value = parsePrice(text);
  if (value === null) return prefs;
  if (prefs.presetId === 'custom' && prefs.inputPerMillionUsd === value) return prefs;
  return { presetId: 'custom', inputPerMillionUsd: value };
}

export interface PricingStore {
  getSnapshot(): PricingPrefs;
  subscribe(listener: () => void): () => void;
  setPreset(id: string): void;
  setCustomInput(text: string): void;
}

/** One shared choice, so every cost figure on a page uses the same price. Saves only when the choice changes. */
export function createPricingStore(storage: KeyValueStorage | undefined): PricingStore {
  let prefs = loadPricing(storage);
  const listeners = new Set<() => void>();

  const update = (next: PricingPrefs): void => {
    if (next === prefs) return;
    prefs = next;
    savePricing(storage, prefs);
    for (const listener of listeners) listener();
  };

  return {
    getSnapshot: () => prefs,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setPreset: (id) => {
      update(withPreset(prefs, id));
    },
    setCustomInput: (text) => {
      update(withCustomInput(prefs, text));
    },
  };
}
