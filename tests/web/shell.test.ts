import { describe, expect, it } from 'vitest';
import { DEFAULT_TAB, TABS, formatHash, isTabId, parseHash } from '../../web/src/nav';
import {
  DEFAULT_PREFS,
  PREFS_KEY,
  loadPrefs,
  resolveScheme,
  savePrefs,
  type KeyValueStorage,
} from '../../web/src/prefs';

const memoryStorage = (initial?: string): KeyValueStorage & { value: string | null } => {
  const store = {
    value: initial ?? null,
    getItem: () => store.value,
    setItem: (_key: string, value: string) => {
      store.value = value;
    },
  };
  return store;
};

describe('routes', () => {
  it('round-trips a tab and its parameters through the hash', () => {
    const hash = formatHash('playground', { scenario: 'f1 order/risk' });
    const route = parseHash(hash);
    expect(route.tab).toBe('playground');
    expect(route.params.get('scenario')).toBe('f1 order/risk');
  });

  it('falls back to the default tab for empty and unknown hashes', () => {
    expect(parseHash('').tab).toBe(DEFAULT_TAB);
    expect(parseHash('#/nope?x=1').tab).toBe(DEFAULT_TAB);
    expect(parseHash('#evaluate').tab).toBe('evaluate');
  });

  it('lists every tab once', () => {
    const ids = TABS.map((tab) => tab.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every(isTabId)).toBe(true);
  });
});

describe('preferences', () => {
  it('starts from defaults when nothing usable is stored', () => {
    expect(loadPrefs(undefined)).toEqual(DEFAULT_PREFS);
    expect(loadPrefs(memoryStorage())).toEqual(DEFAULT_PREFS);
    expect(loadPrefs(memoryStorage('{not json'))).toEqual(DEFAULT_PREFS);
    expect(loadPrefs(memoryStorage('{"theme":"neon","presenter":"yes"}'))).toEqual(DEFAULT_PREFS);
  });

  it('saves and reloads preferences', () => {
    const storage = memoryStorage();
    savePrefs(storage, { theme: 'dark', presenter: true });
    expect(JSON.parse(storage.value ?? 'null')).toEqual({ theme: 'dark', presenter: true });
    expect(loadPrefs(storage)).toEqual({ theme: 'dark', presenter: true });
    expect(PREFS_KEY).toContain('prefs');
  });

  it('follows the system only when asked to', () => {
    expect(resolveScheme('system', true)).toBe('dark');
    expect(resolveScheme('system', false)).toBe('light');
    expect(resolveScheme('light', true)).toBe('light');
  });
});
