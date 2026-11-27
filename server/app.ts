import express, { type Express } from 'express';
import { LAB_LIMITS, labError } from '@shared/index';
import type { ServerConfig } from './config';
import { ConnectionStore, LLM_COPY, type CredentialFactory } from './connection';
import type { LabContext, LabState } from './context';
import { createContentLoader } from './content';
import type { SleepFn } from './decision-client';
import { sendFailure } from './http';
import { createLimiter } from './limiter';
import { chatCompletionsUrl } from './llm-client';
import { redactingLogger, type Logger } from './logger';
import { RecordingStore } from './recordings';
import { connectionRoutes } from './routes/connection';
import { contentRoutes } from './routes/content';
import { decideRoutes } from './routes/decide';
import { llmRoutes } from './routes/llm';
import { sessionRoutes } from './routes/session';
import {
  accessLog,
  createSessionToken,
  errorHandler,
  hostGuard,
  originGuard,
  refusePreflight,
  securityHeaders,
  sessionGuard,
} from './security';
import { staticHosting } from './static';

/** Seams for tests: everything that would otherwise touch the network, the clock or Azure. */
export interface AppDeps {
  fetchImpl?: typeof fetch;
  credentialFactory?: CredentialFactory;
  sleep?: SleepFn;
  random?: () => number;
  now?: () => number;
  /** Replaces the configured logger as is; the default logger additionally masks the API key. */
  logger?: Logger;
  sessionToken?: string;
}

export interface LabApp {
  app: Express;
  state: LabState;
  /** Aborts calls to the Decision service and the chat model that are still running. */
  close(): Promise<void>;
}

/**
 * Builds what the routes share: connections, recordings, limits and logging. The scripts that talk to the
 * service (`npm run record`, `npm run smoke:live`) use it too, so they send requests exactly as the app does.
 */
export function createLabContext(config: ServerConfig, deps: AppDeps = {}): LabContext {
  const shared = {
    policy: config.endpointPolicy,
    ...(deps.credentialFactory ? { credentialFactory: deps.credentialFactory } : {}),
    ...(deps.now ? { now: deps.now } : {}),
  };
  const connection = new ConnectionStore({ ...shared, env: config.envConnection });
  const llm = new ConnectionStore({
    ...shared,
    env: config.llmEnvConnection,
    copy: LLM_COPY,
    urlFor: chatCompletionsUrl,
  });
  const allSecrets = () => [...connection.secrets(), ...llm.secrets()];
  const logger = deps.logger ?? redactingLogger(config.logger, allSecrets);
  const state: LabState = {
    token: deps.sessionToken ?? createSessionToken(),
    mode: config.initialMode,
    recordingEnabled: false,
    connection,
    llm,
    recordings: new RecordingStore(config.recordingsDir, logger),
    limiter: createLimiter(config.maxConcurrency),
    llmLimiter: createLimiter(config.maxConcurrency),
  };
  const ctx: LabContext = {
    config,
    state,
    logger,
    content: createContentLoader(config.contentDir),
    inFlight: new Set(),
    now: deps.now ?? Date.now,
    allSecrets,
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
    ...(deps.random ? { random: deps.random } : {}),
  };
  return ctx;
}

export function createApp(config: ServerConfig, deps: AppDeps = {}): LabApp {
  const ctx = createLabContext(config, deps);
  const { state, logger } = ctx;

  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);

  app.use(securityHeaders);
  app.use(accessLog(logger));
  app.use(hostGuard);
  app.use(originGuard(config.devOrigins, config.port));
  app.use(refusePreflight);

  app.use('/api', sessionGuard(state.token));
  app.use('/api', express.json({ limit: LAB_LIMITS.maxBodyBytes }));
  app.use(sessionRoutes(ctx));
  app.use(connectionRoutes(ctx));
  app.use(decideRoutes(ctx));
  app.use(llmRoutes(ctx));
  app.use(contentRoutes(ctx));
  app.use('/api', (_req, res) => {
    sendFailure(res, labError('not_found', 'There is no such API route.'));
  });

  app.use(staticHosting(config.webDir));
  app.use((_req, res) => {
    sendFailure(res, labError('not_found', 'There is nothing at this address.'));
  });
  app.use(errorHandler(logger));

  return {
    app,
    state,
    close: async () => {
      for (const controller of ctx.inFlight) controller.abort();
      ctx.inFlight.clear();
    },
  };
}
