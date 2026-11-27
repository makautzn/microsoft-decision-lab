import {
  LAB_VERSION,
  backoffDelayMs,
  fromUpstreamResponse,
  isRetryableFailure,
  labError,
  pickRequestId,
  truncate,
  type LabError,
} from '@shared/index';
import { LabException } from './lab-exception';

export interface RetryOptions {
  maxAttempts: number;
  baseMs: number;
  maxMs: number;
  maxRetryAfterMs: number;
}

export type SleepFn = (ms: number, signal?: AbortSignal) => Promise<void>;

export interface CallDecisionOptions {
  url: string;
  /** Authentication headers; the client adds the content, accept and user-agent headers itself. */
  headers: Record<string, string>;
  /** Wire body, serialised once and re-sent on every attempt. */
  body: unknown;
  signal?: AbortSignal;
  /** Applies to each attempt separately. */
  timeoutMs: number;
  retry: RetryOptions;
  fetchImpl?: typeof fetch;
  sleep?: SleepFn;
  random?: () => number;
  /** Names the service in the "could not reach" message. Defaults to the Decision service. */
  serviceLabel?: string;
}

/** What the service answered when a call failed with an HTTP error status. */
export interface FailedResponse {
  status: number;
  text: string;
  headers: Headers;
}

export type DecisionCallOutcome =
  | {
      ok: true;
      raw: unknown;
      status: number;
      attempts: number;
      upstreamMs: number;
      requestId?: string;
    }
  | {
      ok: false;
      error: LabError;
      attempts: number;
      upstreamMs: number;
      /** The last error response, when the failure was one; lets callers re-read the service's own error body. */
      response?: FailedResponse;
    };

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

const abortError = () => new DOMException('The operation was aborted.', 'AbortError');

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const cancelledError = () =>
  labError('cancelled', 'The call to the service was cancelled.', {
    hint: 'Run it again when you are ready.',
  });

async function readBodyText(response: Response): Promise<{ text: string; truncated: boolean }> {
  if (!response.body) return { text: '', truncated: false };
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > MAX_RESPONSE_BYTES) {
      chunks.push(value.subarray(0, value.byteLength - (received - MAX_RESPONSE_BYTES)));
      truncated = true;
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
  }
  return { text: new TextDecoder().decode(Buffer.concat(chunks)), truncated };
}

function redirectError(response: Response, requestUrl: string): LabError {
  let host: string | undefined;
  const location = response.headers.get('location');
  if (location) {
    try {
      host = new URL(location, requestUrl).host;
    } catch {
      host = undefined;
    }
  }
  return labError(
    'upstream_error',
    `The service answered with a redirect (HTTP ${response.status})${host ? ` to ${host}` : ''}. The lab does not follow redirects, so your credentials were not forwarded.`,
    {
      status: response.status,
      hint: 'Use the resource endpoint, for example https://<resource-name>.services.ai.azure.com.',
    },
  );
}

function networkCode(cause: unknown): string | undefined {
  if (typeof cause !== 'object' || cause === null) return undefined;
  const { code, errors } = cause as { code?: unknown; errors?: unknown };
  if (typeof code === 'string' && code) return code;
  if (Array.isArray(errors)) {
    for (const nested of errors) {
      const nestedCode = networkCode(nested);
      if (nestedCode) return nestedCode;
    }
  }
  return undefined;
}

function classifyFailure(
  failure: unknown,
  callerSignal: AbortSignal | undefined,
  timeoutSignal: AbortSignal,
  timeoutMs: number,
  serviceLabel: string,
): LabError {
  if (failure instanceof LabException) return failure.error;
  if (callerSignal?.aborted) return cancelledError();
  if (timeoutSignal.aborted) {
    return labError(
      'timeout',
      `The service did not answer within ${Math.round(timeoutMs / 1000)} seconds.`,
      {
        hint: 'Try again, or raise UPSTREAM_TIMEOUT_MS if the service is slow for large requests.',
      },
    );
  }
  const cause = failure instanceof Error ? (failure as { cause?: unknown }).cause : undefined;
  const causeMessage = cause instanceof Error ? cause.message : undefined;
  const code = networkCode(cause);
  const detail = [code, causeMessage ?? (failure instanceof Error ? failure.message : undefined)]
    .filter((part, index, all) => part && all.indexOf(part) === index)
    .join(': ');
  return labError('network', `Could not reach the ${serviceLabel}.`, {
    hint: 'Check the endpoint spelling, your network or VPN, and that the resource is reachable from this computer.',
    ...(detail ? { detail: truncate(detail, 500) } : {}),
  });
}

type AttemptOutcome =
  | { ok: true; raw: unknown; status: number; requestId: string | undefined }
  | { ok: false; error: LabError; response?: FailedResponse };

/**
 * Calls the Decision endpoint with per-attempt timeouts and bounded retries. Never throws: every
 * failure is returned as a LabError. Redirects are never followed so credentials cannot leave the host.
 * It is a plain "POST JSON, read JSON" client, so the chat model backend reuses it.
 */
export async function callDecision(options: CallDecisionOptions): Promise<DecisionCallOutcome> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? abortableSleep;
  const random = options.random ?? Math.random;
  const serviceLabel = options.serviceLabel ?? 'Decision service';
  const maxAttempts = Math.max(1, Math.floor(options.retry.maxAttempts));
  const payload = JSON.stringify(options.body);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'User-Agent': `microsoft-decision-lab/${LAB_VERSION}`,
    ...options.headers,
  };

  let attempts = 0;
  let upstreamMs = 0;

  const fail = (error: LabError, response?: FailedResponse): DecisionCallOutcome => ({
    ok: false,
    error: { ...error, attempts },
    attempts,
    upstreamMs: Math.round(upstreamMs),
    ...(response ? { response } : {}),
  });

  const attempt = async (): Promise<AttemptOutcome> => {
    const timeoutSignal = AbortSignal.timeout(options.timeoutMs);
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeoutSignal])
      : timeoutSignal;
    try {
      const response = await fetchImpl(options.url, {
        method: 'POST',
        headers,
        body: payload,
        redirect: 'manual',
        signal,
      });
      if (response.status >= 300 && response.status < 400) {
        void response.body?.cancel().catch(() => undefined);
        return { ok: false, error: redirectError(response, options.url) };
      }
      const { text, truncated } = await readBodyText(response);
      if (!response.ok) {
        return {
          ok: false,
          error: fromUpstreamResponse(response.status, text, response.headers),
          response: { status: response.status, text, headers: response.headers },
        };
      }
      const requestId = pickRequestId(response.headers);
      if (truncated) {
        return {
          ok: false,
          error: labError(
            'invalid_response',
            'The service response was larger than the lab accepts.',
            {
              status: response.status,
              ...(requestId ? { requestId } : {}),
            },
          ),
        };
      }
      try {
        return { ok: true, raw: JSON.parse(text) as unknown, status: response.status, requestId };
      } catch {
        return {
          ok: false,
          error: labError(
            'invalid_response',
            'The service answered with a success status but the body is not JSON.',
            {
              status: response.status,
              detail: truncate(text, 1000),
              ...(requestId ? { requestId } : {}),
            },
          ),
        };
      }
    } catch (failure) {
      return {
        ok: false,
        error: classifyFailure(
          failure,
          options.signal,
          timeoutSignal,
          options.timeoutMs,
          serviceLabel,
        ),
      };
    }
  };

  for (;;) {
    if (options.signal?.aborted) return fail(cancelledError());
    attempts += 1;
    const startedAt = performance.now();
    const outcome = await attempt();
    upstreamMs += performance.now() - startedAt;

    if (outcome.ok) {
      return {
        ok: true,
        raw: outcome.raw,
        status: outcome.status,
        attempts,
        upstreamMs: Math.round(upstreamMs),
        ...(outcome.requestId ? { requestId: outcome.requestId } : {}),
      };
    }
    if (
      outcome.error.code === 'cancelled' ||
      !isRetryableFailure(outcome.error) ||
      attempts >= maxAttempts
    ) {
      return fail(outcome.error, outcome.response);
    }

    const delay = backoffDelayMs(attempts, {
      baseMs: options.retry.baseMs,
      maxMs: options.retry.maxMs,
      retryAfterMs: outcome.error.retryAfterMs,
      maxRetryAfterMs: options.retry.maxRetryAfterMs,
      random,
    });
    try {
      await sleep(delay, options.signal);
    } catch {
      return fail(cancelledError());
    }
  }
}
