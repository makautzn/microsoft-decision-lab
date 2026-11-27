import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_ID, presetById, type Price, type PricePreset } from '../../shared/cost';
import type { KeyValueStorage } from '../../web/src/prefs';
import {
  PRICING_KEY,
  createPricingStore,
  loadPricing,
  resolvePrice,
  savePricing,
  withCustomInput,
  withPreset,
  type PricingPrefs,
} from '../../web/src/ui/pricing';

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { writes: number } {
  const data = new Map(Object.entries(initial));
  const storage = {
    writes: 0,
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      data.set(key, value);
      storage.writes += 1;
    },
  };
  return storage;
}

const blockedStorage: KeyValueStorage = {
  getItem: () => {
    throw new Error('Storage is blocked.');
  },
  setItem: () => {
    throw new Error('Storage is full.');
  },
};

const stored = (value: unknown): KeyValueStorage =>
  memoryStorage({ [PRICING_KEY]: JSON.stringify(value) });

const listPrefs = (id: PricePreset['id']): PricingPrefs => ({
  presetId: id,
  inputPerMillionUsd: presetById(id).inputPerMillionUsd,
});

const listPrice = (id: PricePreset['id']): Price => {
  const preset = presetById(id);
  return {
    inputPerMillionUsd: preset.inputPerMillionUsd,
    outputPerMillionUsd: preset.outputPerMillionUsd,
  };
};

const custom = (inputPerMillionUsd: number): PricingPrefs => ({
  presetId: 'custom',
  inputPerMillionUsd,
});

describe('loadPricing', () => {
  it('starts from the default preset when nothing is saved or there is no storage', () => {
    expect(loadPricing(memoryStorage())).toEqual(listPrefs(DEFAULT_PRESET_ID));
    expect(loadPricing(undefined)).toEqual(listPrefs(DEFAULT_PRESET_ID));
  });

  it('falls back to the default when storage throws', () => {
    expect(loadPricing(blockedStorage)).toEqual(listPrefs(DEFAULT_PRESET_ID));
  });

  it('falls back to the default for corrupt or unusable saved values', () => {
    const unusable: KeyValueStorage[] = [
      memoryStorage({ [PRICING_KEY]: '{not json' }),
      stored(null),
      stored(5),
      stored([]),
      stored({ presetId: 'moon', inputPerMillionUsd: 0.01 }),
      stored({ inputPerMillionUsd: 0.01 }),
      stored({ presetId: 'custom' }),
      stored({ presetId: 'custom', inputPerMillionUsd: -0.01 }),
      stored({ presetId: 'custom', inputPerMillionUsd: '0.05' }),
      stored({ presetId: 'custom', inputPerMillionUsd: null }),
    ];
    for (const storage of unusable)
      expect(loadPricing(storage)).toEqual(listPrefs(DEFAULT_PRESET_ID));
  });

  it('gives a saved preset its current list price, whatever number was saved with it', () => {
    expect(loadPricing(stored({ presetId: 'eu-apac-data-zone', inputPerMillionUsd: 123 }))).toEqual(
      listPrefs('eu-apac-data-zone'),
    );
  });

  it('keeps a saved custom price, including zero', () => {
    expect(loadPricing(stored(custom(0.07)))).toEqual(custom(0.07));
    expect(loadPricing(stored(custom(0)))).toEqual(custom(0));
  });
});

describe('savePricing', () => {
  it('saves the choice so that loading returns it', () => {
    const storage = memoryStorage();
    savePricing(storage, custom(0.07));
    expect(loadPricing(storage)).toEqual(custom(0.07));
    savePricing(storage, listPrefs('us-data-zone'));
    expect(loadPricing(storage)).toEqual(listPrefs('us-data-zone'));
  });

  it('does not throw when there is no storage or it refuses the write', () => {
    expect(() => {
      savePricing(undefined, custom(0.07));
    }).not.toThrow();
    expect(() => {
      savePricing(blockedStorage, custom(0.07));
    }).not.toThrow();
  });
});

describe('resolvePrice', () => {
  it('uses the list price of a preset, with free output', () => {
    expect(resolvePrice(listPrefs('us-data-zone'))).toEqual(listPrice('us-data-zone'));
    expect(resolvePrice(listPrefs('us-data-zone')).outputPerMillionUsd).toBe(0);
  });

  it('uses the typed price for a custom choice, with free output', () => {
    expect(resolvePrice(custom(0.07))).toEqual({
      inputPerMillionUsd: 0.07,
      outputPerMillionUsd: 0,
    });
    expect(resolvePrice(custom(0))).toEqual({ inputPerMillionUsd: 0, outputPerMillionUsd: 0 });
  });

  it('uses the default preset when a custom price is not usable', () => {
    for (const inputPerMillionUsd of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(resolvePrice(custom(inputPerMillionUsd))).toEqual(listPrice(DEFAULT_PRESET_ID));
    }
  });
});

describe('withPreset', () => {
  it('switches to a preset at its list price', () => {
    expect(withPreset(custom(0.07), 'eu-apac-data-zone')).toEqual(listPrefs('eu-apac-data-zone'));
  });

  it('keeps the current number as the starting point when choosing a custom price', () => {
    expect(withPreset(listPrefs('us-data-zone'), 'custom')).toEqual(
      custom(presetById('us-data-zone').inputPerMillionUsd),
    );
  });

  it('returns the same choice for the current choice or an unknown id', () => {
    const preset = listPrefs('global');
    const typed = custom(0.07);
    expect(withPreset(preset, 'global')).toBe(preset);
    expect(withPreset(preset, 'moon')).toBe(preset);
    expect(withPreset(typed, 'custom')).toBe(typed);
  });
});

describe('withCustomInput', () => {
  it('turns a typed price into a custom price, even from a preset or when it matches the preset', () => {
    expect(withCustomInput(listPrefs('global'), '$0.05')).toEqual(custom(0.05));
    expect(
      withCustomInput(listPrefs('global'), String(listPrefs('global').inputPerMillionUsd)),
    ).toEqual(custom(listPrefs('global').inputPerMillionUsd));
    expect(withCustomInput(custom(0.05), '0')).toEqual(custom(0));
  });

  it('returns the same choice for text that is not a price or a price already set', () => {
    const typed = custom(0.05);
    expect(withCustomInput(typed, 'abc')).toBe(typed);
    expect(withCustomInput(typed, '-1')).toBe(typed);
    expect(withCustomInput(typed, '')).toBe(typed);
    expect(withCustomInput(typed, '0,05')).toBe(typed);
  });
});

describe('createPricingStore', () => {
  it('starts from the saved choice', () => {
    const store = createPricingStore(stored(custom(0.07)));
    expect(store.getSnapshot()).toEqual(custom(0.07));
  });

  it('saves and notifies once per real change, and stops notifying after unsubscribe', () => {
    const storage = memoryStorage();
    const store = createPricingStore(storage);
    let notified = 0;
    const unsubscribe = store.subscribe(() => {
      notified += 1;
    });

    store.setPreset('us-data-zone');
    expect(store.getSnapshot()).toEqual(listPrefs('us-data-zone'));
    expect(loadPricing(storage)).toEqual(listPrefs('us-data-zone'));
    expect(notified).toBe(1);

    store.setPreset('us-data-zone');
    store.setPreset('moon');
    store.setCustomInput('abc');
    expect(notified).toBe(1);
    expect(storage.writes).toBe(1);

    unsubscribe();
    store.setCustomInput('0.07');
    expect(notified).toBe(1);
    expect(loadPricing(storage)).toEqual(custom(0.07));
  });

  it('hands out the same snapshot until the choice changes, as useSyncExternalStore requires', () => {
    const store = createPricingStore(memoryStorage());
    const before = store.getSnapshot();
    expect(store.getSnapshot()).toBe(before);
    store.setCustomInput('0.07');
    expect(store.getSnapshot()).not.toBe(before);
    expect(store.getSnapshot()).toBe(store.getSnapshot());
  });

  it('keeps the choice for this page when storage is missing or refuses the write', () => {
    for (const storage of [undefined, blockedStorage]) {
      const store = createPricingStore(storage);
      store.setCustomInput('0.07');
      expect(store.getSnapshot()).toEqual(custom(0.07));
    }
  });
});
