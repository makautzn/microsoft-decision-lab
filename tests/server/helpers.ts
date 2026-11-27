import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect } from 'vitest';
import {
  DEFAULT_ALLOWED_SUFFIXES,
  SESSION_TOKEN_HEADER,
  httpStatusForCode,
  isLabError,
  type ConnectionInput,
  type DecideSuccess,
  type LabError,
  type LabErrorCode,
} from '@shared/index';
import { createApp, type AppDeps, type LabApp } from '../../server/app';
import { loadConfig, type ConfigOverrides, type ServerConfig } from '../../server/config';
import type { Logger } from '../../server/logger';
import { startMockDecision, type MockDecision, type MockOptions } from '../mock/decision-mock';
import { startMockLlm, type MockLlm, type MockLlmOptions } from '../mock/llm-mock';

const SCRATCH_ROOT = fileURLToPath(
  new URL('../../node_modules/.cache/decision-lab-tests', import.meta.url),
);

/** Scratch folders live inside the project (not the OS temp folder) and are removed by each test's cleanup. */
export function makeScratchDir(): string {
  fs.mkdirSync(SCRATCH_ROOT, { recursive: true });
  return fs.mkdtempSync(path.join(SCRATCH_ROOT, 'run-'));
}

export function removeScratchDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}

export interface LabResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
  /** The parsed body, or undefined when it is not JSON. */
  json: unknown;
}

export interface RawRequestOptions {
  body?: unknown;
  /** Sent exactly as given instead of `body`. */
  rawBody?: string | Buffer;
  token?: string;
  /** Names are case-insensitive; an undefined value removes a header. */
  headers?: Record<string, string | undefined>;
  signal?: AbortSignal;
}

export interface RequestOptions extends Omit<RawRequestOptions, 'token'> {
  /** Defaults to the lab's own token; null sends none. */
  token?: string | null;
}

/** node:http rather than fetch so tests control Host, Origin and Sec-Fetch-Site, which fetch forbids. */
export function rawRequest(
  port: number,
  method: string,
  urlPath: string,
  options: RawRequestOptions = {},
): Promise<LabResponse> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {};
    const payload =
      options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
    if (payload !== undefined) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = String(Buffer.byteLength(payload));
    }
    if (options.token !== undefined) headers[SESSION_TOKEN_HEADER.toLowerCase()] = options.token;
    for (const [name, value] of Object.entries(options.headers ?? {})) {
      if (value === undefined) delete headers[name.toLowerCase()];
      else headers[name.toLowerCase()] = value;
    }

    const request = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: urlPath,
        headers,
        agent: false,
        ...(options.signal ? { signal: options.signal } : {}),
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: unknown;
          try {
            json = JSON.parse(text);
          } catch {
            json = undefined;
          }
          resolve({ status: response.statusCode ?? 0, headers: response.headers, text, json });
        });
      },
    );
    request.on('error', reject);
    request.end(payload);
  });
}

export function capturingLogger(lines: string[]): Logger {
  return {
    info: (message) => lines.push(`INFO ${message}`),
    warn: (message) => lines.push(`WARN ${message}`),
    error: (message) => lines.push(`ERROR ${message}`),
  };
}

export interface LabOptions {
  /** The environment loadConfig sees; the developer's own environment never leaks in. */
  env?: Record<string, string | undefined>;
  config?: ConfigOverrides;
  deps?: AppDeps;
}

export interface TestLab {
  url: string;
  port: number;
  token: string;
  lab: LabApp;
  config: ServerConfig;
  /** Everything the server logged, in order. The logger is not redacting, so a leak would show. */
  logs: string[];
  /** Delays the server asked its injected sleep for; nothing really waits. */
  sleeps: number[];
  scratch: string;
  contentDir: string;
  webDir: string;
  recordingsDir: string;
  request(method: string, urlPath: string, options?: RequestOptions): Promise<LabResponse>;
  get(urlPath: string, options?: RequestOptions): Promise<LabResponse>;
  put(urlPath: string, body?: unknown, options?: RequestOptions): Promise<LabResponse>;
  post(urlPath: string, body?: unknown, options?: RequestOptions): Promise<LabResponse>;
  del(urlPath: string, options?: RequestOptions): Promise<LabResponse>;
  stop(): Promise<void>;
}

/**
 * Starts the real app on an ephemeral port. The content and recordings folders are scratch folders;
 * the web folder is not created, so there is no web build unless a test makes one.
 */
export async function startLab(options: LabOptions = {}): Promise<TestLab> {
  const scratch = makeScratchDir();
  const contentDir = path.join(scratch, 'content');
  const webDir = path.join(scratch, 'web');
  const recordingsDir = path.join(scratch, 'recordings');
  fs.mkdirSync(contentDir);

  const logs: string[] = [];
  const sleeps: number[] = [];
  const logger = capturingLogger(logs);
  const { retry, ...overrides } = options.config ?? {};
  const config = loadConfig(options.env ?? {}, {
    port: 0,
    contentDir,
    webDir,
    recordingsDir,
    endpointPolicy: { allowedSuffixes: [...DEFAULT_ALLOWED_SUFFIXES], allowLoopback: true },
    logger,
    ...overrides,
    retry: { baseMs: 10, maxMs: 100, ...retry },
  });

  const lab = createApp(config, {
    sleep: async (ms, signal) => {
      if (signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
      sleeps.push(ms);
    },
    random: () => 0.5,
    logger,
    ...options.deps,
  });

  const server = http.createServer(lab.app);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;

  const request: TestLab['request'] = (method, urlPath, requestOptions = {}) => {
    const { token, ...rest } = requestOptions;
    return rawRequest(port, method, urlPath, {
      ...rest,
      ...(token === null ? {} : { token: token ?? lab.state.token }),
    });
  };

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    token: lab.state.token,
    lab,
    config,
    logs,
    sleeps,
    scratch,
    contentDir,
    webDir,
    recordingsDir,
    request,
    get: (urlPath, requestOptions) => request('GET', urlPath, requestOptions),
    put: (urlPath, body, requestOptions) => request('PUT', urlPath, { ...requestOptions, body }),
    post: (urlPath, body, requestOptions) => request('POST', urlPath, { ...requestOptions, body }),
    del: (urlPath, requestOptions) => request('DELETE', urlPath, requestOptions),
    async stop() {
      await lab.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      removeScratchDir(scratch);
    },
  };
}

export interface ConnectedOptions {
  lab?: LabOptions;
  mock?: MockOptions;
  auth?: ConnectionInput['auth'];
  deployment?: string;
}

export function connectionInput(
  mock: MockDecision,
  auth: ConnectionInput['auth'] = { kind: 'apiKey', apiKey: 'test-key' },
  deployment = 'decision-dev',
): ConnectionInput {
  return { endpoint: mock.url, deployment, auth };
}

export interface LlmConnectedOptions {
  lab?: LabOptions;
  mock?: MockLlmOptions;
  auth?: ConnectionInput['auth'];
  deployment?: string;
}

export function llmConnectionInput(
  mock: MockLlm,
  auth: ConnectionInput['auth'] = { kind: 'apiKey', apiKey: 'test-key' },
  deployment = 'chat-dev',
): ConnectionInput {
  return { endpoint: mock.url, deployment, auth };
}

/** Call once per test file at the top level: everything it starts is stopped after each test. */
export function labFixture() {
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  const lab = async (options: LabOptions = {}): Promise<TestLab> => {
    const started = await startLab(options);
    cleanups.push(() => started.stop());
    return started;
  };

  const mock = async (options: MockOptions = {}): Promise<MockDecision> => {
    const started = await startMockDecision(options);
    cleanups.push(() => started.close());
    return started;
  };

  /** A lab whose connection already points at a fresh mock Decision service. */
  const connected = async (
    options: ConnectedOptions = {},
  ): Promise<{ lab: TestLab; mock: MockDecision }> => {
    const decision = await mock(options.mock);
    const started = await lab(options.lab);
    const response = await started.put(
      '/api/connection',
      connectionInput(decision, options.auth, options.deployment),
    );
    expect(response.status).toBe(200);
    return { lab: started, mock: decision };
  };

  const llmMock = async (options: MockLlmOptions = {}): Promise<MockLlm> => {
    const started = await startMockLlm(options);
    cleanups.push(() => started.close());
    return started;
  };

  /** A lab whose chat model connection already points at a fresh mock chat service. */
  const llmConnected = async (
    options: LlmConnectedOptions = {},
  ): Promise<{ lab: TestLab; mock: MockLlm }> => {
    const chat = await llmMock(options.mock);
    const started = await lab(options.lab);
    const response = await started.put(
      '/api/llm/connection',
      llmConnectionInput(chat, options.auth, options.deployment),
    );
    expect(response.status).toBe(200);
    return { lab: started, mock: chat };
  };

  return { lab, mock, connected, llmMock, llmConnected };
}

export function failureOf(response: LabResponse): LabError {
  const body = response.json as { ok?: unknown; error?: unknown } | undefined;
  if (body?.ok === false && isLabError(body.error)) return body.error;
  throw new Error(
    `Expected an error envelope, got HTTP ${response.status}: ${response.text.slice(0, 300)}`,
  );
}

/** Asserts the error code and the HTTP status that goes with it, and returns the error for more checks. */
export function expectFailure(response: LabResponse, code: LabErrorCode): LabError {
  const error = failureOf(response);
  expect(error.code).toBe(code);
  expect(response.status).toBe(httpStatusForCode(code));
  return error;
}

export function successOf<T = DecideSuccess>(response: LabResponse): T {
  if (response.status !== 200) {
    throw new Error(`Expected HTTP 200, got ${response.status}: ${response.text.slice(0, 300)}`);
  }
  return response.json as T;
}

/** A decision request with one question of each type. */
export function sampleRequest(): Record<string, unknown> {
  return {
    state: {
      order_id: 'A-1001',
      customer: 'Contoso Ltd',
      amount_usd: 1200,
      notes: 'Shipping address changed twice in one day',
    },
    questions: {
      risky: { type: 'noul', instructions: 'Is this order likely to be fraudulent?' },
      action: {
        type: 'choice',
        instructions: 'What should happen to this order?',
        criteria: {
          ship: 'Ship as normal',
          review: 'Send to manual review',
          cancel: 'Cancel the order',
        },
      },
      severity: {
        type: 'score',
        instructions: 'How severe is the risk?',
        criteria: ['None', 'Low', 'Medium', 'High'],
      },
    },
  };
}

export const sleepFor = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** A chat request with one user message; pass fields to add or override. */
export function sampleChat(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    messages: [{ role: 'user', content: 'Is order A-1001 likely to be fraudulent?' }],
    ...extra,
  };
}

/** A schema that satisfies strict structured output (closed objects, every property required). */
export const FRAUD_SCHEMA = {
  type: 'object',
  properties: {
    fraudulent: { type: 'boolean' },
    confidence: { type: 'number' },
    reason: { type: 'string' },
  },
  required: ['fraudulent', 'confidence', 'reason'],
  additionalProperties: false,
};
