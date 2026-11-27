import { useMemo, useSyncExternalStore } from 'react';
import type { Price } from '@shared/cost';
import {
  DEFAULT_PRICING,
  createPricingStore,
  resolvePrice,
  type PricingPrefs,
  type PricingStore,
} from './pricing';

function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

let store: PricingStore | undefined;

// Created on first use, so importing this module never touches storage.
const sharedStore = (): PricingStore => (store ??= createPricingStore(browserStorage()));

const serverSnapshot = (): PricingPrefs => DEFAULT_PRICING;

export interface UsePricing {
  prefs: PricingPrefs;
  price: Price;
  /** A preset id or 'custom'; anything else is ignored. */
  setPreset(id: string): void;
  /** Typed price text; text that is not a price is ignored. */
  setCustomInput(text: string): void;
}

/** The chosen price, shared by every component on the page and remembered in this browser. */
export function usePricing(): UsePricing {
  const pricing = sharedStore();
  // Nothing is saved on the server, so rendering there (or hydrating) starts from the default preset.
  const prefs = useSyncExternalStore(pricing.subscribe, pricing.getSnapshot, serverSnapshot);
  const price = useMemo(() => resolvePrice(prefs), [prefs]);
  return { prefs, price, setPreset: pricing.setPreset, setCustomInput: pricing.setCustomInput };
}
