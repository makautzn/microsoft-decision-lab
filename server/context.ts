import type { LabMode } from '@shared/index';
import type { ConnectionStore } from './connection';
import type { ContentLoader } from './content';
import type { SleepFn } from './decision-client';
import type { Limiter } from './limiter';
import type { Logger } from './logger';
import type { RecordingStore } from './recordings';
import type { ServerConfig } from './config';

/** Everything that changes while the server runs. */
export interface LabState {
  token: string;
  mode: LabMode;
  recordingEnabled: boolean;
  /** The Decision service connection. */
  connection: ConnectionStore;
  /** The optional chat model connection used by the Hybrid and Pipeline tabs. */
  llm: ConnectionStore;
  recordings: RecordingStore;
  limiter: Limiter;
  /** Kept apart from the Decision limiter so chat calls cannot starve a batch run (and vice versa). */
  llmLimiter: Limiter;
}

/** What the route modules share; built once by createApp. */
export interface LabContext {
  config: ServerConfig;
  state: LabState;
  logger: Logger;
  content: ContentLoader;
  /** Aborted when the app closes, so shutdown does not wait for upstream calls. */
  inFlight: Set<AbortController>;
  now: () => number;
  /** Every secret either connection holds, for scrubbing text that must never contain them. */
  allSecrets: () => string[];
  fetchImpl?: typeof fetch;
  sleep?: SleepFn;
  random?: () => number;
}
