import type { ValidationIssue } from './decision/issues';
import { retryAfterFromHeaders, type HeaderReader } from './retry';

export const LAB_ERROR_CODES = [
  // Returned by the Decision service
  'bad_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'unprocessable',
  'rate_limited',
  'upstream_error',
  'invalid_response',
  // Network and credentials
  'timeout',
  'network',
  'credential_unavailable',
  // Raised by the lab itself
  'not_configured',
  'invalid_request',
  'endpoint_rejected',
  'payload_too_large',
  'recording_miss',
  'lab_session_invalid',
  'lab_origin_rejected',
  'lab_host_rejected',
  'cancelled',
  'internal',
] as const;

export type LabErrorCode = (typeof LAB_ERROR_CODES)[number];

export interface LabError {
  code: LabErrorCode;
  message: string;
  /** One sentence on what to try next. */
  hint?: string;
  /** HTTP status returned by the service, when the error came from it. */
  status?: number;
  /** Field-level problems: from lab validation or from a 422 `detail` array. */
  issues?: ValidationIssue[];
  retryAfterMs?: number;
  /** How many calls were made before giving up. */
  attempts?: number;
  /** Identifier from the service's response headers, useful in support requests. */
  requestId?: string;
  /** Truncated service message or body for the "details" disclosure. */
  detail?: string;
}

export interface ApiErrorBody {
  ok: false;
  error: LabError;
}

const HTTP_STATUS: Record<LabErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  unprocessable: 422,
  rate_limited: 429,
  upstream_error: 502,
  invalid_response: 502,
  timeout: 504,
  network: 502,
  credential_unavailable: 401,
  not_configured: 409,
  invalid_request: 400,
  endpoint_rejected: 400,
  payload_too_large: 413,
  recording_miss: 409,
  lab_session_invalid: 401,
  lab_origin_rejected: 403,
  lab_host_rejected: 403,
  cancelled: 499,
  internal: 500,
};

/** HTTP status the lab server uses when it returns this error to the browser. */
export function httpStatusForCode(code: LabErrorCode): number {
  return HTTP_STATUS[code];
}

export function labError(
  code: LabErrorCode,
  message: string,
  extra: Partial<Omit<LabError, 'code' | 'message'>> = {},
): LabError {
  return { code, message, ...extra };
}

export function isLabError(value: unknown): value is LabError {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { code?: unknown; message?: unknown };
  return (
    typeof candidate.message === 'string' &&
    typeof candidate.code === 'string' &&
    (LAB_ERROR_CODES as readonly string[]).includes(candidate.code)
  );
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const REQUEST_ID_HEADERS = [
  'x-request-id',
  'apim-request-id',
  'x-ms-request-id',
  'request-id',
  'x-ms-client-request-id',
];

export function pickRequestId(headers: HeaderReader | undefined): string | undefined {
  for (const name of REQUEST_ID_HEADERS) {
    const value = headers?.get(name);
    if (value) return truncate(value, 128);
  }
  return undefined;
}

/** Turns a FastAPI-style `detail` array (or an Azure-style `error.details` array) into field-level issues. */
export function parseUnprocessableDetail(body: unknown): ValidationIssue[] {
  if (!isRecord(body)) return [];
  const detail = body.detail;
  if (Array.isArray(detail)) {
    return detail.flatMap((item): ValidationIssue[] => {
      if (typeof item === 'string') {
        return [
          { severity: 'error', code: 'upstream.detail', path: '', message: truncate(item, 500) },
        ];
      }
      if (!isRecord(item)) return [];
      const message =
        typeof item.msg === 'string'
          ? item.msg
          : typeof item.message === 'string'
            ? item.message
            : undefined;
      if (message === undefined) return [];
      const location = Array.isArray(item.loc) ? item.loc.map(String) : [];
      const path = location.filter((part, index) => !(index === 0 && part === 'body')).join('.');
      const type = typeof item.type === 'string' ? item.type : 'invalid';
      return [
        { severity: 'error', code: `upstream.${type}`, path, message: truncate(message, 500) },
      ];
    });
  }
  if (typeof detail === 'string') {
    return [
      { severity: 'error', code: 'upstream.detail', path: '', message: truncate(detail, 500) },
    ];
  }
  const error = body.error;
  if (isRecord(error) && Array.isArray(error.details)) {
    return error.details.flatMap((item): ValidationIssue[] =>
      isRecord(item) && typeof item.message === 'string'
        ? [
            {
              severity: 'error',
              code: `upstream.${typeof item.code === 'string' ? item.code : 'invalid'}`,
              path: typeof item.target === 'string' ? item.target : '',
              message: truncate(item.message, 500),
            },
          ]
        : [],
    );
  }
  return [];
}

/** Best-effort one-line message from the shapes services commonly use. */
export function extractUpstreamMessage(body: unknown): string | undefined {
  if (typeof body === 'string') return body.trim() || undefined;
  if (!isRecord(body)) return undefined;
  const error = body.error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  if (typeof error === 'string') return error;
  if (typeof body.message === 'string') return body.message;
  if (typeof body.detail === 'string') return body.detail;
  const first = parseUnprocessableDetail(body)[0];
  return first ? (first.path ? `${first.path}: ${first.message}` : first.message) : undefined;
}

const UPSTREAM_COPY: Record<number, { code: LabErrorCode; message: string; hint: string }> = {
  400: {
    code: 'bad_request',
    message: 'The service rejected the request (400).',
    hint: 'Check that every question has a type of noul, choice or score and that its criteria match that type.',
  },
  401: {
    code: 'unauthorized',
    message: 'Authentication failed (401): the credential is missing, invalid or expired.',
    hint: 'Sign in again with `az login`, or re-enter the API key.',
  },
  403: {
    code: 'forbidden',
    message: 'Access denied (403): this identity cannot use the deployment.',
    hint: 'Assign the Cognitive Services User role on the resource; role changes can take up to 5 minutes to apply.',
  },
  404: {
    code: 'not_found',
    message: 'Not found (404): the endpoint or path is wrong.',
    hint: 'Use the resource endpoint (https://<name>.services.ai.azure.com), not a project URL.',
  },
  422: {
    code: 'unprocessable',
    message: 'The service could not process the request (422).',
    hint: 'Check the deployment name and the question definitions.',
  },
  429: {
    code: 'rate_limited',
    message: 'The service is rate limiting this deployment (429).',
    hint: 'Wait and retry with backoff, lower the batch concurrency, or ask for a higher quota tier.',
  },
};

/** Maps a failed service response to a lab error. `bodyText` is the raw response body. */
export function fromUpstreamResponse(
  status: number,
  bodyText: string,
  headers?: HeaderReader,
): LabError {
  const body = safeJson(bodyText);
  const copy = UPSTREAM_COPY[status] ?? {
    code: 'upstream_error' as const,
    message: `The service returned an error (${status}).`,
    hint: 'Try again in a moment. If it keeps happening, check the service health for the region.',
  };
  const detailSource = body === undefined ? bodyText : extractUpstreamMessage(body);
  const issues = status === 422 || status === 400 ? parseUnprocessableDetail(body) : [];
  const retryAfterMs = retryAfterFromHeaders(headers);
  const requestId = pickRequestId(headers);
  const detail = detailSource?.trim() ? truncate(detailSource.trim(), 1000) : undefined;

  return labError(copy.code, copy.message, {
    hint: copy.hint,
    status,
    ...(issues.length > 0 ? { issues } : {}),
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    ...(requestId ? { requestId } : {}),
    ...(detail ? { detail } : {}),
  });
}
