import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_ALLOWED_SUFFIXES,
  DEFAULT_DEV_PORT,
  DEFAULT_PORT,
  DEFAULT_RETRY,
  parseSuffixList,
  type ConnectionInput,
  type EndpointPolicy,
  type LabMode,
} from '@shared/index';
import type { RetryOptions } from './decision-client';
import { createLogger, type Logger } from './logger';

export type QuestionKey = 'instructions' | 'question';

export const LOOPBACK_HOST = '127.0.0.1';
export const PROJECT_NAME = 'microsoft-decision-lab';
const DEFAULT_CONCURRENCY = 4;
const MAX_CONCURRENCY_CAP = 32;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 60_000;

export interface ServerConfig {
  /** Fixed: the lab never listens on anything but the loopback interface. */
  host: typeof LOOPBACK_HOST;
  port: number;
  devOrigins: string[];
  endpointPolicy: EndpointPolicy;
  maxConcurrency: number;
  upstreamTimeoutMs: number;
  questionKey: QuestionKey;
  initialMode: LabMode;
  /** Connection preconfigured through DECISION_* environment variables. */
  envConnection: ConnectionInput | null;
  /** Chat model connection preconfigured through LLM_* environment variables. */
  llmEnvConnection: ConnectionInput | null;
  configWarnings: string[];
  rootDir: string;
  /** Holds the `scenarios` and `datasets` folders. */
  contentDir: string;
  webDir: string;
  recordingsDir: string;
  retry: RetryOptions;
  logger: Logger;
}

export type ConfigOverrides = Partial<Omit<ServerConfig, 'host' | 'retry'>> & {
  retry?: Partial<RetryOptions>;
};

type Env = Record<string, string | undefined>;

/** Walks up from `start` to the folder whose package.json is named microsoft-decision-lab. */
export function findProjectRoot(start: string): string | null {
  let dir = start;
  for (;;) {
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
        name?: unknown;
      };
      if (manifest.name === PROJECT_NAME) return dir;
    } catch {
      // No readable package.json here; keep walking up.
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

const pick = <T>(override: T | undefined, fallback: T): T =>
  override === undefined ? fallback : override;

function readInteger(value: string | undefined): number | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  const parsed = Number(text);
  return Number.isInteger(parsed) ? parsed : undefined;
}

function readPort(value: string | undefined, warnings: string[]): number {
  if (!value?.trim()) return DEFAULT_PORT;
  const port = readInteger(value);
  if (port === undefined || port < 0 || port > 65535) {
    warnings.push(`PORT "${value}" is not a valid port number; using ${DEFAULT_PORT}.`);
    return DEFAULT_PORT;
  }
  return port;
}

function readPositiveInteger(
  name: string,
  value: string | undefined,
  fallback: number,
  warnings: string[],
): number {
  if (!value?.trim()) return fallback;
  const parsed = readInteger(value);
  if (parsed === undefined || parsed < 1) {
    warnings.push(`${name} "${value}" is not a positive whole number; using ${fallback}.`);
    return fallback;
  }
  return parsed;
}

function readDevOrigins(value: string | undefined, warnings: string[]): string[] {
  const defaults = [`http://localhost:${DEFAULT_DEV_PORT}`, `http://127.0.0.1:${DEFAULT_DEV_PORT}`];
  const entries = (value ?? '')
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) return defaults;

  const origins: string[] = [];
  for (const entry of entries) {
    try {
      const url = new URL(entry);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('scheme');
      origins.push(url.origin.toLowerCase());
    } catch {
      warnings.push(
        `DEV_ORIGINS entry "${entry}" was ignored: use a full origin such as http://localhost:5173.`,
      );
    }
  }
  return origins.length > 0 ? [...new Set(origins)] : defaults;
}

function readChoice<T extends string>(
  name: string,
  value: string | undefined,
  allowed: readonly T[],
  fallback: T,
  warnings: string[],
): T {
  const text = value?.trim().toLowerCase();
  if (!text) return fallback;
  const match = allowed.find((candidate) => candidate.toLowerCase() === text);
  if (match) return match;
  warnings.push(`${name} "${value}" is not one of ${allowed.join(', ')}; using ${fallback}.`);
  return fallback;
}

/** Reads `<prefix>_ENDPOINT`, `_DEPLOYMENT` and `_API_KEY`; both connections share AZURE_TENANT_ID. */
function readEnvConnection(
  env: Env,
  prefix: 'DECISION' | 'LLM',
  warnings: string[],
): ConnectionInput | null {
  const endpoint = env[`${prefix}_ENDPOINT`]?.trim() ?? '';
  const deployment = env[`${prefix}_DEPLOYMENT`]?.trim() ?? '';
  const apiKey = env[`${prefix}_API_KEY`]?.trim() ?? '';
  const tenantId = env.AZURE_TENANT_ID?.trim() ?? '';
  if (!endpoint && !deployment) return null;
  if (!endpoint || !deployment) {
    warnings.push(
      `Set both ${prefix}_ENDPOINT and ${prefix}_DEPLOYMENT to preconfigure the connection; the one that is set was ignored.`,
    );
    return null;
  }
  const auth: ConnectionInput['auth'] = apiKey
    ? { kind: 'apiKey', apiKey }
    : tenantId
      ? { kind: 'entra', tenantId }
      : { kind: 'entra' };
  return { endpoint, deployment, auth };
}

function readConcurrency(value: string | undefined, warnings: string[]): number {
  if (!value?.trim()) return DEFAULT_CONCURRENCY;
  const parsed = readInteger(value);
  if (parsed === undefined) {
    warnings.push(
      `MAX_CONCURRENCY "${value}" is not a whole number; using ${DEFAULT_CONCURRENCY}.`,
    );
    return DEFAULT_CONCURRENCY;
  }
  return Math.min(MAX_CONCURRENCY_CAP, Math.max(1, parsed));
}

/** Pass `env = {}` (and overrides) from tests so the developer's own environment never leaks in. */
export function loadConfig(env: Env = process.env, overrides: ConfigOverrides = {}): ServerConfig {
  const warnings: string[] = [];
  const rootDir =
    overrides.rootDir ??
    findProjectRoot(path.dirname(fileURLToPath(import.meta.url))) ??
    process.cwd();

  const port = pick(overrides.port, readPort(env.PORT, warnings));
  const devOrigins = pick(overrides.devOrigins, readDevOrigins(env.DEV_ORIGINS, warnings));
  const endpointPolicy = pick(overrides.endpointPolicy, {
    allowedSuffixes: [
      ...new Set([...DEFAULT_ALLOWED_SUFFIXES, ...parseSuffixList(env.ALLOWED_ENDPOINT_SUFFIXES)]),
    ],
    allowLoopback: /^(true|1)$/i.test(env.ALLOW_LOOPBACK_ENDPOINTS?.trim() ?? ''),
  });
  const maxConcurrency = pick(
    overrides.maxConcurrency,
    readConcurrency(env.MAX_CONCURRENCY, warnings),
  );
  const upstreamTimeoutMs = pick(
    overrides.upstreamTimeoutMs,
    readPositiveInteger(
      'UPSTREAM_TIMEOUT_MS',
      env.UPSTREAM_TIMEOUT_MS,
      DEFAULT_UPSTREAM_TIMEOUT_MS,
      warnings,
    ),
  );
  const questionKey = pick(
    overrides.questionKey,
    readChoice(
      'DECISION_QUESTION_KEY',
      env.DECISION_QUESTION_KEY,
      ['instructions', 'question'],
      'instructions',
      warnings,
    ),
  );
  const initialMode = pick(
    overrides.initialMode,
    readChoice('LAB_MODE', env.LAB_MODE, ['live', 'recorded'], 'live', warnings),
  );
  const envConnection = pick(overrides.envConnection, readEnvConnection(env, 'DECISION', warnings));
  const llmEnvConnection = pick(
    overrides.llmEnvConnection,
    readEnvConnection(env, 'LLM', warnings),
  );

  return {
    host: LOOPBACK_HOST,
    port,
    devOrigins,
    endpointPolicy,
    maxConcurrency,
    upstreamTimeoutMs,
    questionKey,
    initialMode,
    envConnection,
    llmEnvConnection,
    configWarnings: pick(overrides.configWarnings, warnings),
    rootDir,
    contentDir: pick(overrides.contentDir, rootDir),
    webDir: pick(overrides.webDir, path.join(rootDir, 'dist', 'web')),
    recordingsDir: pick(overrides.recordingsDir, path.join(rootDir, 'recordings')),
    retry: { ...DEFAULT_RETRY, ...overrides.retry },
    logger: pick(overrides.logger, createLogger()),
  };
}
