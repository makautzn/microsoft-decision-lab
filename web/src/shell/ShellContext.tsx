import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { FluentProvider, type Theme } from '@fluentui/react-components';
import type { LabError } from '@shared/index';
import { formatHash, parseHash, type Route, type TabId } from '../nav';
import {
  loadPrefs,
  resolveScheme,
  savePrefs,
  type ColorScheme,
  type Prefs,
  type ThemePreference,
} from '../prefs';
import { buildTheme } from '../theme';
import { useMediaQuery } from '../ui/useMediaQuery';

/** The outcome of the last "Test connection", kept so the app bar can show it. */
export type ConnectionCheck =
  { ok: true; latencyMs: number; responseModel: string | null } | { ok: false; error: LabError };

export interface Shell {
  presenter: boolean;
  setPresenter(value: boolean): void;
  themePreference: ThemePreference;
  setThemePreference(value: ThemePreference): void;
  scheme: ColorScheme;
  route: Route;
  navigate(tab: TabId, params?: Record<string, string>): void;
  connectionOpen: boolean;
  openConnection(): void;
  closeConnection(): void;
  connectionCheck: ConnectionCheck | null;
  setConnectionCheck(check: ConnectionCheck | null): void;
  /** A lab-level problem (for example a failed mode switch) shown above the page until dismissed. */
  notice: LabError | null;
  setNotice(error: LabError | null): void;
  /** Hides tenant, endpoint and deployment details while presenting. */
  redact(value: string | null | undefined): string;
}

const ShellContext = createContext<Shell | null>(null);

export function useShell(): Shell {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error('useShell must be used inside ShellProvider.');
  return shell;
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

function subscribeToHash(notify: () => void): () => void {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
}

const MASK = '••••••';

export function ShellProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs(safeStorage()));
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [connectionCheck, setConnectionCheck] = useState<ConnectionCheck | null>(null);
  const [notice, setNotice] = useState<LabError | null>(null);
  const systemDark = useMediaQuery(DARK_QUERY);
  const hash = useSyncExternalStore(
    subscribeToHash,
    () => window.location.hash,
    () => '',
  );
  const route = useMemo(() => parseHash(hash), [hash]);
  const scheme = resolveScheme(prefs.theme, systemDark);
  const theme: Theme = useMemo(
    () => buildTheme(scheme, prefs.presenter),
    [scheme, prefs.presenter],
  );

  useEffect(() => {
    savePrefs(safeStorage(), prefs);
  }, [prefs]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.colorScheme = scheme;
    root.style.backgroundColor = theme.colorNeutralBackground2;
  }, [scheme, theme]);

  const navigate = useCallback((tab: TabId, params?: Record<string, string>) => {
    window.location.hash = formatHash(tab, params);
  }, []);

  // These keep their identity for the life of the page. An effect that lists closeConnection as a
  // dependency would otherwise run again each time the panel opens, and close it straight away.
  const setPresenter = useCallback(
    (presenter: boolean) => setPrefs((current) => ({ ...current, presenter })),
    [],
  );
  const setThemePreference = useCallback(
    (themePreference: ThemePreference) =>
      setPrefs((current) => ({ ...current, theme: themePreference })),
    [],
  );
  const openConnection = useCallback(() => setConnectionOpen(true), []);
  const closeConnection = useCallback(() => setConnectionOpen(false), []);

  const shell = useMemo<Shell>(
    () => ({
      presenter: prefs.presenter,
      setPresenter,
      themePreference: prefs.theme,
      setThemePreference,
      scheme,
      route,
      navigate,
      connectionOpen,
      openConnection,
      closeConnection,
      connectionCheck,
      setConnectionCheck,
      notice,
      setNotice,
      redact: (value) => (prefs.presenter ? MASK : (value ?? '')),
    }),
    [
      prefs,
      scheme,
      route,
      navigate,
      setPresenter,
      setThemePreference,
      openConnection,
      closeConnection,
      connectionOpen,
      connectionCheck,
      notice,
    ],
  );

  return (
    <ShellContext.Provider value={shell}>
      <FluentProvider theme={theme} style={{ minHeight: '100%', background: 'transparent' }}>
        {children}
      </FluentProvider>
    </ShellContext.Provider>
  );
}

function safeStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
