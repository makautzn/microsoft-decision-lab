import { z } from 'zod';
import type { DecisionResult } from './decision/parse';
import type { DatasetManifest, DatasetRecord } from './dataset';
import { DecisionRequestSchema } from './decision/schema';
import type { LabError } from './errors';
import type { LAB_LIMITS, LIMITS } from './decision/limits';
import type { Scenario } from './scenario';

export const API_ROUTES = {
  health: '/api/health',
  session: '/api/session',
  connection: '/api/connection',
  connectionTest: '/api/connection/test',
  decide: '/api/decide',
  mode: '/api/mode',
  recording: '/api/recording',
  scenarios: '/api/content/scenarios',
  datasets: '/api/content/datasets',
} as const;

export const DEPLOYMENT_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const GUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const DOMAIN_PATTERN =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

export const AuthInputSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('entra'),
    /** Tenant ID (GUID) or domain; avoids wrong-tenant 401 errors. */
    tenantId: z
      .string()
      .refine(
        (value) => GUID_PATTERN.test(value) || DOMAIN_PATTERN.test(value),
        'Use a tenant ID (GUID) or a domain name.',
      )
      .optional(),
  }),
  z.strictObject({
    kind: z.literal('apiKey'),
    apiKey: z.string().min(1).max(512),
  }),
]);

export const ConnectionInputSchema = z.strictObject({
  endpoint: z.string().min(1).max(2048),
  deployment: z
    .string()
    .regex(DEPLOYMENT_NAME_PATTERN, 'Use the deployment name: letters, digits, ".", "_" or "-".'),
  auth: AuthInputSchema,
});

export type ConnectionInput = z.infer<typeof ConnectionInputSchema>;
export type AuthKind = ConnectionInput['auth']['kind'];

/** What the server reveals about its connection. Never contains the API key or any part of it. */
export interface ConnectionStatus {
  configured: boolean;
  /** Normalised resource root or explicitly selected chat API endpoint. */
  endpoint: string | null;
  deployment: string | null;
  authKind: AuthKind | null;
  tenantId: string | null;
  apiKeySet: boolean;
  source: 'env' | 'ui' | null;
  warnings: string[];
  /** What the user typed, when it was normalised. */
  normalizedFrom: string | null;
}

export type LabMode = 'live' | 'recorded';

export interface SessionInfo {
  /** Per-launch token to send in the X-Lab-Token header. */
  token: string;
  mode: LabMode;
  recording: { enabled: boolean; recordedCount: number; sampleCount: number };
  connection: ConnectionStatus;
  app: { name: string; version: string };
  limits: { service: typeof LIMITS; lab: typeof LAB_LIMITS };
  features: { hybridLlm: boolean };
  /** How the server builds the request it sends, so previews and generated code match it. */
  wire: { questionKey: 'instructions' | 'question' };
  /** Server settings the UI may show or respect. */
  server: { maxConcurrency: number; upstreamTimeoutMs: number };
}

export const ModeInputSchema = z.strictObject({ mode: z.enum(['live', 'recorded']) });
export const RecordingInputSchema = z.strictObject({ enabled: z.boolean() });

export const DecideMetaSchema = z.strictObject({
  scenarioId: z.string().max(100).optional(),
  label: z.string().max(200).optional(),
});
export type DecideMeta = z.infer<typeof DecideMetaSchema>;

/** The body of POST /api/decide: a decision request plus optional labels used when recording. */
export const DecideBodySchema = DecisionRequestSchema.extend({ meta: DecideMetaSchema.optional() });
export type DecideBody = z.infer<typeof DecideBodySchema>;

export interface CallTiming {
  /** Time spent waiting for the service, summed over attempts; null for replayed answers. */
  upstreamMs: number | null;
  /** Time from receiving the lab request to answering it. */
  totalMs: number;
  attempts: number;
  /** Time spent waiting in the lab's concurrency queue. */
  queuedMs?: number;
}

export interface DecideSuccess {
  ok: true;
  result: DecisionResult;
  /** The service's response body as received. */
  raw: unknown;
  timing: CallTiming;
  model: { deployment: string; responseModel: string | null };
  warnings: string[];
  source: 'live' | 'recorded';
  /** ISO timestamp of the recording, when replayed. */
  recordedAt?: string;
  /** Service latency measured when the answer was recorded; present only when replayed. */
  recordedUpstreamMs?: number | null;
}

export interface ApiFailure {
  ok: false;
  error: LabError;
}

export type DecideResponse = DecideSuccess | ApiFailure;

export type ConnectionTestResponse =
  | { ok: true; connection: ConnectionStatus; latencyMs: number; responseModel: string | null }
  | ApiFailure;

export interface ContentWarning {
  file: string;
  message: string;
}

export interface ScenarioListResponse {
  scenarios: Scenario[];
  warnings: ContentWarning[];
}

export interface DatasetListResponse {
  datasets: DatasetManifest[];
  warnings: ContentWarning[];
}

export interface DatasetResponse {
  manifest: DatasetManifest;
  records: DatasetRecord[];
}

export function isApiFailure(value: unknown): value is ApiFailure {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { ok?: unknown }).ok === false &&
    'error' in value
  );
}
