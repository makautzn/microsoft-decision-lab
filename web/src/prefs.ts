export type ThemePreference = 'system' | 'light' | 'dark';
export type ColorScheme = 'light' | 'dark';

export interface Prefs {
  theme: ThemePreference;
  /** Larger type, and endpoint, tenant and deployment details hidden. */
  presenter: boolean;
}

export const DEFAULT_PREFS: Prefs = { theme: 'system', presenter: false };
export const PREFS_KEY = 'decision-lab.prefs.v1';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const isThemePreference = (value: unknown): value is ThemePreference =>
  value === 'system' || value === 'light' || value === 'dark';

export function loadPrefs(storage: KeyValueStorage | undefined): Prefs {
  if (!storage) return DEFAULT_PREFS;
  try {
    const parsed: unknown = JSON.parse(storage.getItem(PREFS_KEY) ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_PREFS;
    const { theme, presenter } = parsed as Record<string, unknown>;
    return {
      theme: isThemePreference(theme) ? theme : DEFAULT_PREFS.theme,
      presenter: presenter === true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(storage: KeyValueStorage | undefined, prefs: Prefs): void {
  try {
    storage?.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable or full; preferences then last for this tab only.
  }
}

export function resolveScheme(theme: ThemePreference, systemPrefersDark: boolean): ColorScheme {
  if (theme === 'system') return systemPrefersDark ? 'dark' : 'light';
  return theme;
}
