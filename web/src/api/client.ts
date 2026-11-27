import {
  API_ROUTES,
  LLM_ROUTES,
  SESSION_TOKEN_HEADER,
  isApiFailure,
  labError,
  type ConnectionInput,
  type ConnectionTestResponse,
  type DatasetListResponse,
  type DatasetResponse,
  type DecideBody,
  type DecideSuccess,
  type LabError,
  type LabMode,
  type LlmRequest,
  type LlmStatus,
  type LlmSuccess,
  type ScenarioListResponse,
  type SessionInfo,
} from '@shared/index';

export type Result<T> = { ok: true; value: T } | { ok: false; error: LabError };

export const succeed = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = never>(error: LabError): Result<T> => ({ ok: false, error });

export interface CallOptions {
  signal?: AbortSignal;
}

export interface LabClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Called whenever the session is (re)loaded, including after a server restart. */
  onSession?: (info: SessionInfo) => void;
}

export type ConnectionTestOk = Extract<ConnectionTestResponse, { ok: true }>;

const isAbort = (cause: unknown): boolean =>
  typeof cause === 'object' &&
  cause !== null &&
  (cause as { name?: unknown }).name === 'AbortError';

/**
 * The browser's only door to the lab server. It fetches the per-launch session token first,
 * sends it on every other call, and reloads it once if the server was restarted.
 */
export class LabClient {
  readonly #base: string;
  readonly #fetch: typeof fetch;
  readonly #onSession: ((info: SessionInfo) => void) | undefined;
  #token: string | null = null;
  #pending: Promise<Result<SessionInfo>> | null = null;

  constructor(options: LabClientOptions = {}) {
    this.#base = options.baseUrl ?? '';
    this.#fetch = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.#onSession = options.onSession;
  }

  /** Loads the session from the server. Concurrent callers share one request. */
  refreshSession(): Promise<Result<SessionInfo>> {
    this.#pending ??= this.#loadSession().finally(() => {
      this.#pending = null;
    });
    return this.#pending;
  }

  async #loadSession(): Promise<Result<SessionInfo>> {
    const result = await this.#send<SessionInfo>(
      'GET',
      API_ROUTES.session,
      undefined,
      undefined,
      false,
    );
    if (!result.ok) return result;
    if (typeof result.value?.token !== 'string') {
      return fail(labError('internal', 'The lab server sent an unexpected session reply.'));
    }
    this.#token = result.value.token;
    this.#onSession?.(result.value);
    return result;
  }

  async call<T>(
    method: string,
    path: string,
    body?: unknown,
    options?: CallOptions,
  ): Promise<Result<T>> {
    if (!this.#token) {
      const session = await this.refreshSession();
      if (!session.ok) return fail(session.error);
    }
    const first = await this.#send<T>(method, path, body, options, true);
    if (first.ok || first.error.code !== 'lab_session_invalid') return first;
    const session = await this.refreshSession();
    if (!session.ok) return fail(session.error);
    return this.#send<T>(method, path, body, options, true);
  }

  async #send<T>(
    method: string,
    path: string,
    body: unknown,
    options: CallOptions | undefined,
    withToken: boolean,
  ): Promise<Result<T>> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (withToken && this.#token) headers[SESSION_TOKEN_HEADER] = this.#token;

    let response: Response;
    let text: string;
    try {
      response = await this.#fetch(this.#base + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: options?.signal,
        cache: 'no-store',
      });
      text = await response.text();
    } catch (cause) {
      if (isAbort(cause)) return fail(labError('cancelled', 'The request was cancelled.'));
      return fail(
        labError('network', 'The lab server did not answer.', {
          hint: 'Check that the lab is still running in its terminal window, then try again.',
        }),
      );
    }

    let json: unknown;
    try {
      json = text ? (JSON.parse(text) as unknown) : undefined;
    } catch {
      json = undefined;
    }

    if (response.ok) return succeed(json as T);
    if (isApiFailure(json)) return fail(json.error);
    return fail(
      labError(
        'internal',
        `The lab server answered ${response.status} ${response.statusText}.`.trim(),
        {
          hint: 'Check the terminal that runs the lab for details.',
          status: response.status,
        },
      ),
    );
  }

  saveConnection(input: ConnectionInput): Promise<Result<unknown>> {
    return this.call('PUT', API_ROUTES.connection, input);
  }

  clearConnection(): Promise<Result<unknown>> {
    return this.call('DELETE', API_ROUTES.connection);
  }

  testConnection(options?: CallOptions): Promise<Result<ConnectionTestOk>> {
    return this.call('POST', API_ROUTES.connectionTest, undefined, options);
  }

  setMode(mode: LabMode): Promise<Result<unknown>> {
    return this.call('PUT', API_ROUTES.mode, { mode });
  }

  setRecording(enabled: boolean): Promise<Result<unknown>> {
    return this.call('POST', API_ROUTES.recording, { enabled });
  }

  clearUserRecordings(): Promise<Result<unknown>> {
    return this.call('DELETE', API_ROUTES.recording);
  }

  async decide(body: DecideBody, options?: CallOptions): Promise<Result<DecideSuccess>> {
    const result = await this.call<DecideSuccess>('POST', API_ROUTES.decide, body, options);
    if (!result.ok) return result;
    if (result.value?.ok !== true || !result.value.result) {
      return fail(
        labError('invalid_response', 'The lab server sent an answer in an unexpected shape.'),
      );
    }
    return result;
  }

  llmStatus(options?: CallOptions): Promise<Result<LlmStatus>> {
    return this.call('GET', LLM_ROUTES.connection, undefined, options);
  }

  saveLlm(input: ConnectionInput): Promise<Result<LlmStatus>> {
    return this.call('PUT', LLM_ROUTES.connection, input);
  }

  clearLlm(): Promise<Result<LlmStatus>> {
    return this.call('DELETE', LLM_ROUTES.connection);
  }

  testLlm(options?: CallOptions): Promise<Result<ConnectionTestOk>> {
    return this.call('POST', LLM_ROUTES.connectionTest, undefined, options);
  }

  async llm(body: LlmRequest, options?: CallOptions): Promise<Result<LlmSuccess>> {
    const result = await this.call<LlmSuccess>('POST', LLM_ROUTES.respond, body, options);
    if (!result.ok) return result;
    if (result.value?.ok !== true || typeof result.value.text !== 'string') {
      return fail(
        labError('invalid_response', 'The lab server sent an answer in an unexpected shape.'),
      );
    }
    return result;
  }

  scenarios(options?: CallOptions): Promise<Result<ScenarioListResponse>> {
    return this.call('GET', API_ROUTES.scenarios, undefined, options);
  }

  datasets(options?: CallOptions): Promise<Result<DatasetListResponse>> {
    return this.call('GET', API_ROUTES.datasets, undefined, options);
  }

  dataset(id: string, options?: CallOptions): Promise<Result<DatasetResponse>> {
    return this.call('GET', `${API_ROUTES.datasets}/${encodeURIComponent(id)}`, undefined, options);
  }
}
