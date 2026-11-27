import { describe, expect, it } from 'vitest';
import type { KeyValueStorage } from '../../web/src/prefs';
import {
  DEFAULT_HYBRID_STATE,
  HYBRID_KEY,
  createHybridStore,
  loadHybridState,
  saveHybridState,
  type HybridState,
} from '../../web/src/tabs/hybrid/hybridStore';
import {
  DEFAULT_SYSTEM_PROMPT,
  MAX_SYSTEM_PROMPT_LENGTH,
} from '../../web/src/tabs/hybrid/llmPrompt';
import { DEFAULT_ROW_COUNT, MAX_ROW_COUNT, MIN_ROW_COUNT } from '../../web/src/tabs/hybrid/rows';

function memoryStorage(
  initial: Record<string, string> = {},
): KeyValueStorage & { writes: number; text(): string | null } {
  const data = new Map(Object.entries(initial));
  const storage = {
    writes: 0,
    text: (): string | null => data.get(HYBRID_KEY) ?? null,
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

const holding = (value: unknown): KeyValueStorage & { writes: number } =>
  memoryStorage({ [HYBRID_KEY]: JSON.stringify(value) });

const EDITED: HybridState = {
  systemPrompt: 'You screen orders for fraud. Answer from the order text only.',
  rowCount: 60,
  chatInputPrice: '1.5',
  chatOutputPrice: '6',
  bands: { scenarioId: 'f10-gate-then-llm-summary', low: 0.2, high: 0.8 },
  budget: '2.50',
  maxReplyTokens: '300',
};

describe('loading the saved settings', () => {
  it('gives the defaults when nothing was saved, and no model prices', () => {
    expect(loadHybridState(memoryStorage())).toEqual(DEFAULT_HYBRID_STATE);
    expect(loadHybridState(undefined)).toEqual(DEFAULT_HYBRID_STATE);
    expect(DEFAULT_HYBRID_STATE).toMatchObject({
      systemPrompt: DEFAULT_SYSTEM_PROMPT,
      rowCount: DEFAULT_ROW_COUNT,
      chatInputPrice: '',
      chatOutputPrice: '',
      bands: null,
      budget: '',
      maxReplyTokens: '',
    });
  });

  it('gives the defaults when the storage cannot be read or holds something else', () => {
    expect(loadHybridState(blockedStorage)).toEqual(DEFAULT_HYBRID_STATE);
    for (const raw of ['{not json', 'null', '[]', '"text"', '7', '']) {
      expect(loadHybridState(memoryStorage({ [HYBRID_KEY]: raw }))).toEqual(DEFAULT_HYBRID_STATE);
    }
  });

  it('keeps what is usable and replaces the rest one setting at a time', () => {
    const state = loadHybridState(
      holding({
        systemPrompt: 'Mine.',
        rowCount: 'many',
        chatInputPrice: 3,
        chatOutputPrice: '7.25',
        bands: { scenarioId: '', low: 0.1, high: 0.9 },
      }),
    );
    expect(state).toEqual({
      ...DEFAULT_HYBRID_STATE,
      systemPrompt: 'Mine.',
      chatOutputPrice: '7.25',
    });
  });

  it('puts a row count into the allowed range', () => {
    expect(loadHybridState(holding({ rowCount: 3 })).rowCount).toBe(MIN_ROW_COUNT);
    expect(loadHybridState(holding({ rowCount: 100_000 })).rowCount).toBe(MAX_ROW_COUNT);
    expect(loadHybridState(holding({ rowCount: 55.4 })).rowCount).toBe(55);
    expect(loadHybridState(holding({ rowCount: null })).rowCount).toBe(DEFAULT_ROW_COUNT);
  });

  it('drops a prompt that is too long, and prices that are not short text', () => {
    const state = loadHybridState(
      holding({
        systemPrompt: 'x'.repeat(MAX_SYSTEM_PROMPT_LENGTH + 1),
        chatInputPrice: '9'.repeat(33),
        chatOutputPrice: { value: 1 },
      }),
    );
    expect(state.systemPrompt).toBe(DEFAULT_SYSTEM_PROMPT);
    expect(state.chatInputPrice).toBe('');
    expect(state.chatOutputPrice).toBe('');
  });

  it('drops thresholds that are out of order, outside 0 to 1, or for no scenario', () => {
    const bands = (value: unknown) => loadHybridState(holding({ bands: value })).bands;
    expect(bands({ scenarioId: 'f10', low: 0.2, high: 0.8 })).toEqual({
      scenarioId: 'f10',
      low: 0.2,
      high: 0.8,
    });
    expect(bands({ scenarioId: 'f10', low: 0.5, high: 0.5 })).toEqual({
      scenarioId: 'f10',
      low: 0.5,
      high: 0.5,
    });
    expect(bands({ scenarioId: 'f10', low: 0.9, high: 0.1 })).toBeNull();
    expect(bands({ scenarioId: 'f10', low: -0.1, high: 0.5 })).toBeNull();
    expect(bands({ scenarioId: 'f10', low: 0.1, high: 1.5 })).toBeNull();
    expect(bands({ scenarioId: 'f10', low: '0.1', high: 0.5 })).toBeNull();
    expect(bands({ scenarioId: '', low: 0.1, high: 0.5 })).toBeNull();
    expect(bands({ scenarioId: 'x'.repeat(101), low: 0.1, high: 0.5 })).toBeNull();
    expect(bands('0.3-0.7')).toBeNull();
    expect(bands(null)).toBeNull();
  });
});

describe('saving the settings', () => {
  it('reads back what it wrote, except the settings that last only for the page', () => {
    const storage = memoryStorage();
    saveHybridState(storage, EDITED);
    expect(loadHybridState(storage)).toEqual({ ...EDITED, budget: '', maxReplyTokens: '' });
  });

  it('writes only the prompt, the row count, the chat prices and the thresholds', () => {
    const storage = memoryStorage();
    saveHybridState(storage, EDITED);
    const saved = JSON.parse(storage.text() ?? 'null') as Record<string, unknown>;
    expect(Object.keys(saved).sort()).toEqual([
      'bands',
      'chatInputPrice',
      'chatOutputPrice',
      'rowCount',
      'systemPrompt',
    ]);
    expect(storage.text()).not.toContain('2.50');
    expect(storage.text()).not.toContain('300');
  });

  it('does not save a prompt that is still the default, or thresholds nobody chose', () => {
    const storage = memoryStorage();
    saveHybridState(storage, { ...EDITED, systemPrompt: DEFAULT_SYSTEM_PROMPT, bands: null });
    const saved = JSON.parse(storage.text() ?? 'null') as Record<string, unknown>;
    expect(Object.keys(saved).sort()).toEqual(['chatInputPrice', 'chatOutputPrice', 'rowCount']);
  });

  it('does not throw when the storage is unavailable', () => {
    expect(() => saveHybridState(blockedStorage, EDITED)).not.toThrow();
    expect(() => saveHybridState(undefined, EDITED)).not.toThrow();
  });

  it('has no place for a key or any other secret', () => {
    const storage = memoryStorage();
    saveHybridState(storage, EDITED);
    expect(storage.text() ?? '').not.toMatch(/key|secret|token|password|endpoint|deployment/i);
  });
});

describe('the shared store', () => {
  it('starts from what was saved', () => {
    const store = createHybridStore(holding({ rowCount: 80, chatInputPrice: '2' }));
    expect(store.getSnapshot()).toEqual({
      ...DEFAULT_HYBRID_STATE,
      rowCount: 80,
      chatInputPrice: '2',
    });
  });

  it('merges an update, tells every listener once, and saves it', () => {
    const storage = memoryStorage();
    const store = createHybridStore(storage);
    let first = 0;
    let second = 0;
    store.subscribe(() => {
      first += 1;
    });
    store.subscribe(() => {
      second += 1;
    });
    store.update({ chatInputPrice: '1.5', chatOutputPrice: '6' });
    expect(store.getSnapshot()).toMatchObject({
      chatInputPrice: '1.5',
      chatOutputPrice: '6',
      rowCount: DEFAULT_ROW_COUNT,
    });
    expect([first, second]).toEqual([1, 1]);
    expect(storage.writes).toBe(1);
    expect(loadHybridState(storage)).toMatchObject({ chatInputPrice: '1.5', chatOutputPrice: '6' });
  });

  it('changes nothing, and saves nothing, when an update sets what is already there', () => {
    const storage = memoryStorage();
    const store = createHybridStore(storage);
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    store.update({ rowCount: DEFAULT_ROW_COUNT, chatInputPrice: '' });
    store.update({});
    expect(calls).toBe(0);
    expect(storage.writes).toBe(0);
    const before = store.getSnapshot();
    store.update({ budget: '' });
    expect(store.getSnapshot()).toBe(before);
  });

  it('keeps the budget and the reply limit for the page: listeners hear about them, the storage does not', () => {
    const storage = memoryStorage();
    const store = createHybridStore(storage);
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    store.update({ budget: '5', maxReplyTokens: '200' });
    expect(calls).toBe(1);
    expect(store.getSnapshot()).toMatchObject({ budget: '5', maxReplyTokens: '200' });
    expect(storage.writes).toBe(0);
    expect(createHybridStore(storage).getSnapshot()).toMatchObject({
      budget: '',
      maxReplyTokens: '',
    });
  });

  it('applies the limits the page relies on', () => {
    const store = createHybridStore(memoryStorage());
    store.update({ rowCount: 5 });
    expect(store.getSnapshot().rowCount).toBe(MIN_ROW_COUNT);
    store.update({ rowCount: 9999 });
    expect(store.getSnapshot().rowCount).toBe(MAX_ROW_COUNT);
    store.update({ systemPrompt: 'y'.repeat(MAX_SYSTEM_PROMPT_LENGTH + 50) });
    expect(store.getSnapshot().systemPrompt).toHaveLength(MAX_SYSTEM_PROMPT_LENGTH);
    store.update({ chatInputPrice: '1'.repeat(80) });
    expect(store.getSnapshot().chatInputPrice).toHaveLength(32);
    store.update({ bands: { scenarioId: 'f10', low: 0.8, high: 0.2 } });
    expect(store.getSnapshot().bands).toBeNull();
    store.update({ bands: { scenarioId: 'f10', low: 0.2, high: 0.8 } });
    expect(store.getSnapshot().bands).toEqual({ scenarioId: 'f10', low: 0.2, high: 0.8 });
    store.update({ bands: null });
    expect(store.getSnapshot().bands).toBeNull();
  });

  it('stops telling a listener once it unsubscribes', () => {
    const store = createHybridStore(memoryStorage());
    let calls = 0;
    const unsubscribe = store.subscribe(() => {
      calls += 1;
    });
    store.update({ chatInputPrice: '1' });
    unsubscribe();
    store.update({ chatInputPrice: '2' });
    expect(calls).toBe(1);
  });

  it('goes back to the defaults and overwrites the saved copy', () => {
    const storage = memoryStorage();
    const store = createHybridStore(storage);
    store.update(EDITED);
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    store.reset();
    expect(store.getSnapshot()).toEqual(DEFAULT_HYBRID_STATE);
    expect(calls).toBe(1);
    expect(loadHybridState(storage)).toEqual(DEFAULT_HYBRID_STATE);
    store.reset();
    expect(calls).toBe(1);
  });

  it('works for this page when the storage is unavailable', () => {
    const store = createHybridStore(blockedStorage);
    expect(store.getSnapshot()).toEqual(DEFAULT_HYBRID_STATE);
    expect(() => {
      store.update({ chatInputPrice: '3' });
    }).not.toThrow();
    expect(store.getSnapshot().chatInputPrice).toBe('3');
  });

  it('keeps separate stores separate', () => {
    const one = createHybridStore(memoryStorage());
    const other = createHybridStore(memoryStorage());
    one.update({ rowCount: 90 });
    expect(other.getSnapshot().rowCount).toBe(DEFAULT_ROW_COUNT);
  });
});
