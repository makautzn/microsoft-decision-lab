/** Minimal header access shared by `Headers` and test doubles. */
export interface HeaderReader {
  get(name: string): string | null | undefined;
}

export const DEFAULT_RETRY = {
  maxAttempts: 4,
  baseMs: 500,
  maxMs: 15_000,
  maxRetryAfterMs: 30_000,
} as const;

/** Parses a Retry-After value (delta-seconds or an HTTP date) into milliseconds. */
export function parseRetryAfter(
  value: string | null | undefined,
  now: number = Date.now(),
): number | undefined {
  if (value === null || value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const date = Date.parse(trimmed);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

export function retryAfterFromHeaders(
  headers: HeaderReader | undefined,
  now: number = Date.now(),
): number | undefined {
  const milliseconds = headers?.get('retry-after-ms');
  if (
    milliseconds !== null &&
    milliseconds !== undefined &&
    /^\d+(?:\.\d+)?$/.test(milliseconds.trim())
  ) {
    return Math.round(Number(milliseconds));
  }
  return parseRetryAfter(headers?.get('retry-after'), now);
}

export interface BackoffOptions {
  baseMs?: number;
  maxMs?: number;
  /** Server-requested wait; the delay is never shorter, up to `maxRetryAfterMs`. */
  retryAfterMs?: number;
  maxRetryAfterMs?: number;
  random?: () => number;
}

/** Exponential backoff with equal jitter. `attempt` is the 1-based number of the attempt that just failed. */
export function backoffDelayMs(attempt: number, options: BackoffOptions = {}): number {
  const baseMs = options.baseMs ?? DEFAULT_RETRY.baseMs;
  const maxMs = options.maxMs ?? DEFAULT_RETRY.maxMs;
  const random = options.random ?? Math.random;
  const ceiling = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  const jittered = ceiling / 2 + random() * (ceiling / 2);
  if (options.retryAfterMs === undefined) return Math.round(jittered);
  const requested = Math.min(
    options.retryAfterMs,
    options.maxRetryAfterMs ?? DEFAULT_RETRY.maxRetryAfterMs,
  );
  return Math.round(Math.max(requested, jittered));
}

const RETRYABLE_STATUS = new Set([408, 429, 502, 503, 504]);

/** Retry transient failures only; a 500 is excluded because it can be a deterministic rejection of the request. */
export function isRetryableFailure(failure: { code?: string; status?: number }): boolean {
  if (failure.code === 'network' || failure.code === 'timeout' || failure.code === 'rate_limited')
    return true;
  return failure.status !== undefined && RETRYABLE_STATUS.has(failure.status);
}
