import type { LabError } from '@shared/index';
import type { QuestionKey } from '../../server/config';

/** `differs` means the service answered, but not the way the lab assumes. `failed` means no usable answer came back. */
export type ProbeStatus = 'ok' | 'differs' | 'failed' | 'skipped';

export interface ProbeResult {
  id: string;
  title: string;
  status: ProbeStatus;
  /** One line for the console table. */
  summary: string;
  /** More lines shown under the summary. */
  details: string[];
  /** What to change in the lab's settings or in its documentation. */
  advice: string[];
  /** Requests this check sent, counting the ones that were rejected on purpose. */
  requests: number;
  /** Machine-readable findings for the JSON report. Holds no endpoint, deployment, tenant or key. */
  data: Record<string, unknown>;
}

/** One request and what came back. Never throws; a failure is a value. */
export interface Outcome {
  ok: boolean;
  /** The HTTP status, when the service answered at all. */
  status: number | null;
  ms: number;
  /** The parsed JSON of a successful answer. */
  raw?: unknown;
  /** The service's own error body. */
  bodyText?: string;
  error?: LabError;
  requestId?: string;
}

export interface SendOptions {
  /** Replaces the credentials the connection would send. For the check with a wrong key. */
  headers?: Record<string, string>;
}

export type Send = (body: unknown, options?: SendOptions) => Promise<Outcome>;

export interface ProbeContext {
  deployment: string;
  configuredKey: QuestionKey;
  send: Send;
  /** Takes the endpoint, the deployment and the credentials out of text that came from the service. */
  scrub: (text: string) => string;
  signal?: AbortSignal | undefined;
}

/** What the service reports about itself, collected on the way. Free of anything that identifies the resource. */
export interface SmokeFacts {
  /** The model the service names in its answers; null when it repeats the deployment name or names none. */
  responseModel: string | null;
  responseModelIsDeployment: boolean | null;
  usageReported: boolean | null;
  requestIdHeader: boolean | null;
}
