import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Button, Spinner, Text, makeStyles, tokens } from '@fluentui/react-components';
import type { ConnectionInput, LabError, LabMode, SessionInfo } from '@shared/index';
import { LabClient, type ConnectionTestOk, type Result } from '../api/client';

type State =
  | { status: 'loading' }
  | { status: 'error'; error: LabError }
  | { status: 'ready'; info: SessionInfo };

export interface Session {
  client: LabClient;
  info: SessionInfo;
  /** Re-reads the session after the server changed something. */
  refresh(): Promise<Result<SessionInfo>>;
  saveConnection(input: ConnectionInput): Promise<Result<unknown>>;
  clearConnection(): Promise<Result<unknown>>;
  testConnection(): Promise<Result<ConnectionTestOk>>;
  setMode(mode: LabMode): Promise<Result<unknown>>;
  setRecording(enabled: boolean): Promise<Result<unknown>>;
  clearUserRecordings(): Promise<Result<unknown>>;
}

const SessionContext = createContext<Session | null>(null);

/** Only available below SessionProvider, which renders its children once the session has loaded. */
export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside SessionProvider.');
  return session;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [client] = useState(
    () => new LabClient({ onSession: (info) => setState({ status: 'ready', info }) }),
  );

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    const result = await client.refreshSession();
    if (!result.ok) setState({ status: 'error', error: result.error });
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const info = state.status === 'ready' ? state.info : null;

  const value = useMemo<Session | null>(() => {
    if (!info) return null;
    const changed = async <T,>(operation: Promise<Result<T>>): Promise<Result<T>> => {
      const result = await operation;
      if (result.ok) await client.refreshSession();
      return result;
    };
    return {
      client,
      info,
      refresh: () => client.refreshSession(),
      saveConnection: (input) => changed(client.saveConnection(input)),
      clearConnection: () => changed(client.clearConnection()),
      testConnection: () => client.testConnection(),
      setMode: (mode) => changed(client.setMode(mode)),
      setRecording: (enabled) => changed(client.setRecording(enabled)),
      clearUserRecordings: () => changed(client.clearUserRecordings()),
    };
  }, [client, info]);

  if (state.status === 'ready' && value) {
    return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
  }
  return <Startup state={state} onRetry={() => void load()} />;
}

const useStyles = makeStyles({
  root: {
    minHeight: '100vh',
    display: 'grid',
    placeItems: 'center',
    padding: tokens.spacingHorizontalXXL,
    backgroundColor: tokens.colorNeutralBackground2,
    color: tokens.colorNeutralForeground1,
  },
  panel: {
    maxWidth: '520px',
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
  },
  title: {
    fontSize: tokens.fontSizeBase500,
    lineHeight: tokens.lineHeightBase500,
    fontWeight: tokens.fontWeightSemibold,
  },
  code: {
    fontFamily: tokens.fontFamilyMonospace,
    backgroundColor: tokens.colorNeutralBackground3,
    padding: '2px 6px',
    borderRadius: tokens.borderRadiusSmall,
  },
  actions: { display: 'flex', gap: tokens.spacingHorizontalS },
});

function Startup({ state, onRetry }: { state: State; onRetry(): void }) {
  const styles = useStyles();
  if (state.status !== 'error') {
    return (
      <div className={styles.root} role="status" aria-live="polite">
        <Spinner label="Starting the lab…" />
      </div>
    );
  }
  return (
    <div className={styles.root}>
      <div className={styles.panel} role="alert">
        <Text as="h1" className={styles.title}>
          The lab server is not responding
        </Text>
        <Text>{state.error.message}</Text>
        <Text>
          Start it from the project folder with <span className={styles.code}>npm start</span> (or{' '}
          <span className={styles.code}>npm run dev</span> while developing), then try again.
        </Text>
        {state.error.hint && <Text>{state.error.hint}</Text>}
        <div className={styles.actions}>
          <Button appearance="primary" onClick={onRetry}>
            Try again
          </Button>
        </div>
      </div>
    </div>
  );
}
