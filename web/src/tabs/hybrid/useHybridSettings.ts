import { useSyncExternalStore } from 'react';
import {
  DEFAULT_HYBRID_STATE,
  createHybridStore,
  type HybridState,
  type HybridStore,
} from './hybridStore';

function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

let store: HybridStore | undefined;

// Created on first use, so importing this module never touches storage.
const sharedStore = (): HybridStore => (store ??= createHybridStore(browserStorage()));

const serverSnapshot = (): HybridState => DEFAULT_HYBRID_STATE;

export interface UseHybridSettings {
  settings: HybridState;
  update(patch: Partial<HybridState>): void;
  reset(): void;
}

/** The Hybrid tab's settings, shared by every part of the tab and kept across tab switches. */
export function useHybridSettings(): UseHybridSettings {
  const shared = sharedStore();
  const settings = useSyncExternalStore(shared.subscribe, shared.getSnapshot, serverSnapshot);
  return { settings, update: shared.update, reset: shared.reset };
}
