import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ALLOWED_SUFFIXES,
  ENTRA_SCOPE,
  LLM_ROUTES,
  type ConnectionStatus,
  type LlmSuccess,
  type LlmTestResponse,
  type SessionInfo,
} from '@shared/index';
import type { CredentialFactory } from '../../server/connection';
import { createLogger } from '../../server/logger';
import { MOCK_CHAT_PATH, type MockLlm } from '../mock/llm-mock';
import {
  connectionInput,
  expectFailure,
  failureOf,
  labFixture,
  llmConnectionInput,
  sampleChat,
  sampleRequest,
  successOf,
  type LabResponse,
  type TestLab,
} from './helpers';

type TestSuccess = Extract<LlmTestResponse, { ok: true }>;

const fx = labFixture();
const { connection: CONNECTION, connectionTest: TEST, respond: RESPOND } = LLM_ROUTES;

// The Decision connection has no GET route of its own; its status travels in the session.
const decisionStatus = async (lab: TestLab): Promise<ConnectionStatus> =>
  successOf<SessionInfo>(await lab.get('/api/session')).connection;

const TENANT_A = '11111111-1111-1111-1111-111111111111';
const TENANT_B = '22222222-2222-2222-2222-222222222222';
const VALID = {
  endpoint: 'https://contoso-chat.openai.azure.com',
  deployment: 'chat-prod',
  auth: { kind: 'entra' },
};
const NO_CONNECTION: ConnectionStatus = {
  configured: false,
  endpoint: null,
  deployment: null,
  authKind: null,
  tenantId: null,
  apiKeySet: false,
  source: null,
  warnings: [],
  normalizedFrom: null,
};
const RECORDED_HINT =
  'Recorded mode replays Decision answers only. Switch to Live to use the chat model.';

function fakeCredential(token = 'fake-entra-token', lifetimeMs = 3_600_000) {
  const getToken = vi.fn(async (_scope: string) => ({
    token,
    expiresOnTimestamp: Date.now() + lifetimeMs,
  }));
  const factory = vi.fn((_options: { tenantId?: string }) => ({ getToken }));
  return { getToken, factory };
}

function namedError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

const envFor = (mock: MockLlm, extra: Record<string, string> = {}) => ({
  LLM_ENDPOINT: mock.url,
  LLM_DEPLOYMENT: 'chat-dev',
  LLM_API_KEY: 'test-key',
  ...extra,
});

describe('GET /api/llm/connection', () => {
  it('reports no connection until one is entered', async () => {
    const lab = await fx.lab();
    expect(successOf<ConnectionStatus>(await lab.get(CONNECTION))).toEqual(NO_CONNECTION);
  });

  it('reports what was entered, never the key', async () => {
    const mock = await fx.llmMock();
    const lab = await fx.lab();
    const saved = successOf<ConnectionStatus>(
      await lab.put(
        CONNECTION,
        llmConnectionInput(mock, { kind: 'apiKey', apiKey: 'a-chat-secret-value' }),
      ),
    );
    const read = await lab.get(CONNECTION);

    expect(read.json).toEqual(saved);
    expect(saved).toEqual({
      configured: true,
      endpoint: mock.url,
      deployment: 'chat-dev',
      authKind: 'apiKey',
      tenantId: null,
      apiKeySet: true,
      source: 'ui',
      warnings: [],
      normalizedFrom: null,
    });
    expect(read.text).not.toContain('a-chat-secret-value');
  });
});

describe('PUT /api/llm/connection', () => {
  it('reduces a project endpoint to the resource root and says so', async () => {
    const lab = await fx.lab();
    const typed = 'https://contoso-chat.services.ai.azure.com/api/projects/fraud-lab';
    const status = successOf<ConnectionStatus>(
      await lab.put(CONNECTION, { ...VALID, endpoint: typed }),
    );
    expect(status).toEqual({
      configured: true,
      endpoint: 'https://contoso-chat.services.ai.azure.com',
      deployment: 'chat-prod',
      authKind: 'entra',
      tenantId: null,
      apiKeySet: false,
      source: 'ui',
      warnings: [expect.any(String)],
      normalizedFrom: typed,
    });
  });

  it.each([
    'https://contoso-chat.openai.azure.com/openai/v1/',
    'https://contoso-chat.openai.azure.com/openai/v1/chat/completions',
    'https://contoso-chat.openai.azure.com/openai/deployments/chat-prod/chat/completions?api-version=2024-10-21',
  ])('reduces the pasted URL %s to the resource root with one warning', async (typed) => {
    const lab = await fx.lab();
    const status = successOf<ConnectionStatus>(
      await lab.put(CONNECTION, { ...VALID, endpoint: typed }),
    );
    expect(status.endpoint).toBe('https://contoso-chat.openai.azure.com');
    expect(status.warnings).toHaveLength(1);
    expect(status.normalizedFrom).toBe(typed);
  });

  it('keeps a plain resource endpoint as it is, without warnings', async () => {
    const lab = await fx.lab();
    const status = successOf<ConnectionStatus>(await lab.put(CONNECTION, VALID));
    expect(status).toMatchObject({
      endpoint: 'https://contoso-chat.openai.azure.com',
      warnings: [],
      normalizedFrom: null,
    });
  });

  it('accepts the Azure OpenAI and Foundry hosts, the other allowed suffixes and the local mock', async () => {
    const mock = await fx.llmMock();
    const lab = await fx.lab();
    const hosts = DEFAULT_ALLOWED_SUFFIXES.map((suffix) => `https://res${suffix}`);
    expect(hosts).toEqual(
      expect.arrayContaining(['https://res.openai.azure.com', 'https://res.services.ai.azure.com']),
    );
    for (const endpoint of [...hosts, mock.url]) {
      const status = successOf<ConnectionStatus>(await lab.put(CONNECTION, { ...VALID, endpoint }));
      expect(status.endpoint, endpoint).toBe(endpoint);
    }
  });

  it('reports the tenant for Entra sign-in and the apiKeySet flag for keys', async () => {
    const lab = await fx.lab();
    const entra = successOf<ConnectionStatus>(
      await lab.put(CONNECTION, { ...VALID, auth: { kind: 'entra', tenantId: TENANT_A } }),
    );
    expect(entra).toMatchObject({ authKind: 'entra', tenantId: TENANT_A, apiKeySet: false });

    const key = successOf<ConnectionStatus>(
      await lab.put(CONNECTION, { ...VALID, auth: { kind: 'apiKey', apiKey: 'some-secret' } }),
    );
    expect(key).toMatchObject({ authKind: 'apiKey', tenantId: null, apiKeySet: true });
    expect(Object.keys(key).sort()).toEqual(Object.keys(NO_CONNECTION).sort());
  });

  it.each([
    'http://contoso-chat.openai.azure.com',
    'https://evil.example.com',
    'https://contoso-chat.openai.azure.com.evil.example.com',
    'https://user:s3cret@contoso-chat.openai.azure.com',
    'https://contoso-chat.openai.azure.com:8443',
    'ftp://127.0.0.1:21',
  ])('rejects the endpoint %s exactly like the Decision connection', async (endpoint) => {
    const lab = await fx.lab();
    const response = await lab.put(CONNECTION, { ...VALID, endpoint });
    const error = expectFailure(response, 'endpoint_rejected');
    expect(error.hint).toEqual(expect.any(String));
    expect(response.text).not.toContain('s3cret');
    expect(successOf<ConnectionStatus>(await lab.get(CONNECTION)).configured).toBe(false);

    const decision = await lab.put('/api/connection', { ...VALID, endpoint });
    expect(expectFailure(decision, 'endpoint_rejected').hint).toBe(error.hint);
  });

  it('rejects local addresses when the operator has not allowed them', async () => {
    const mock = await fx.llmMock();
    const lab = await fx.lab({
      config: {
        endpointPolicy: { allowedSuffixes: [...DEFAULT_ALLOWED_SUFFIXES], allowLoopback: false },
      },
    });
    for (const endpoint of [mock.url, 'http://localhost:8799', 'https://[::1]']) {
      expectFailure(await lab.put(CONNECTION, { ...VALID, endpoint }), 'endpoint_rejected');
    }
  });

  it('honours operator-added host suffixes', async () => {
    const lab = await fx.lab({
      config: {
        endpointPolicy: {
          allowedSuffixes: [...DEFAULT_ALLOWED_SUFFIXES, '.example.net'],
          allowLoopback: false,
        },
      },
    });
    const status = successOf<ConnectionStatus>(
      await lab.put(CONNECTION, { ...VALID, endpoint: 'https://chat.example.net' }),
    );
    expect(status.endpoint).toBe('https://chat.example.net');
  });

  it('keeps the previous connection when a new one is rejected', async () => {
    const { lab, mock } = await fx.llmConnected();
    expectFailure(
      await lab.put(CONNECTION, { ...VALID, endpoint: 'https://evil.example.com' }),
      'endpoint_rejected',
    );
    expect(successOf<ConnectionStatus>(await lab.get(CONNECTION))).toMatchObject({
      configured: true,
      endpoint: mock.url,
    });
  });

  it.each([
    ['no fields', {}, 'endpoint'],
    ['a deployment with a slash', { ...VALID, deployment: 'a/b' }, 'deployment'],
    ['an empty API key', { ...VALID, auth: { kind: 'apiKey', apiKey: '' } }, 'auth'],
    ['an unknown sign-in kind', { ...VALID, auth: { kind: 'password' } }, 'auth'],
  ])('rejects %s as invalid_request with field issues', async (_label, body, path) => {
    const lab = await fx.lab();
    const error = expectFailure(await lab.put(CONNECTION, body), 'invalid_request');
    expect(
      error.issues?.some((issue) => issue.path === path || issue.path.startsWith(`${path}.`)),
    ).toBe(true);
    for (const issue of error.issues ?? []) {
      expect(issue.severity).toBe('error');
      expect(issue.code).toMatch(/^schema\./);
    }
  });

  it('rejects unknown fields by name', async () => {
    const lab = await fx.lab();
    const error = expectFailure(
      await lab.put(CONNECTION, { ...VALID, apikey: 'oops' }),
      'invalid_request',
    );
    expect(error.issues?.map((issue) => issue.code)).toContain('schema.unknown_field');
  });
});

describe('the chat connection and the Decision connection', () => {
  it('are separate: each can be set and cleared without touching the other', async () => {
    const { lab, mock: decision } = await fx.connected();
    const chat = await fx.llmMock();

    expect(successOf<ConnectionStatus>(await lab.get(CONNECTION)).configured).toBe(false);
    successOf(await lab.put(CONNECTION, llmConnectionInput(chat)));
    expect(await decisionStatus(lab)).toMatchObject({
      configured: true,
      endpoint: decision.url,
      deployment: 'decision-dev',
    });
    expect(successOf<ConnectionStatus>(await lab.get(CONNECTION))).toMatchObject({
      endpoint: chat.url,
      deployment: 'chat-dev',
    });

    successOf(await lab.del(CONNECTION));
    expect((await decisionStatus(lab)).configured).toBe(true);
    successOf(await lab.post('/api/decide', sampleRequest()));

    successOf(await lab.put(CONNECTION, llmConnectionInput(chat)));
    successOf(await lab.del('/api/connection'));
    expect(successOf<ConnectionStatus>(await lab.get(CONNECTION)).configured).toBe(true);
    successOf(await lab.post(RESPOND, sampleChat()));
    expect([decision.calls.length, chat.calls.length]).toEqual([1, 1]);
  });

  it('send their calls to their own service', async () => {
    const { lab, mock: decision } = await fx.connected();
    const chat = await fx.llmMock();
    successOf(await lab.put(CONNECTION, llmConnectionInput(chat)));

    successOf(await lab.post('/api/decide', sampleRequest()));
    successOf(await lab.post('/api/connection/test'));
    expect([decision.calls.length, chat.calls.length]).toEqual([2, 0]);

    successOf(await lab.post(RESPOND, sampleChat()));
    successOf(await lab.post(TEST));
    expect([decision.calls.length, chat.calls.length]).toEqual([2, 2]);
    expect(chat.calls.every((call) => call.path === MOCK_CHAT_PATH)).toBe(true);
  });

  it('keep their keys apart', async () => {
    const decision = await fx.mock({ apiKeys: ['decision-key'] });
    const chat = await fx.llmMock({ apiKeys: ['chat-key'] });
    const lab = await fx.lab();
    successOf(
      await lab.put(
        '/api/connection',
        connectionInput(decision, { kind: 'apiKey', apiKey: 'decision-key' }),
      ),
    );
    successOf(
      await lab.put(CONNECTION, llmConnectionInput(chat, { kind: 'apiKey', apiKey: 'chat-key' })),
    );

    successOf(await lab.post('/api/decide', sampleRequest()));
    successOf(await lab.post(RESPOND, sampleChat()));

    expect(decision.calls[0]?.headers['api-key']).toBe('decision-key');
    expect(chat.calls[0]?.headers['api-key']).toBe('chat-key');
  });
});

describe('secrets', () => {
  const KEY = 'sentinel-chat-key-5d1b8e2a-DO-NOT-LEAK';

  it('never leave the server in a response, a status or a log line', async () => {
    const mock = await fx.llmMock({ apiKeys: [KEY] });
    const lab = await fx.lab();
    const transcript: string[] = [];
    const seen = async (pending: Promise<LabResponse>): Promise<LabResponse> => {
      const response = await pending;
      transcript.push(response.text);
      return response;
    };

    const connect = await seen(
      lab.put(CONNECTION, llmConnectionInput(mock, { kind: 'apiKey', apiKey: KEY })),
    );
    expect(successOf<ConnectionStatus>(connect)).toMatchObject({
      apiKeySet: true,
      authKind: 'apiKey',
    });
    await seen(lab.get(CONNECTION));
    await seen(lab.get('/api/session'));
    expect((await seen(lab.post(TEST))).status).toBe(200);
    expect((await seen(lab.post(RESPOND, sampleChat()))).status).toBe(200);

    mock.failNext({
      status: 401,
      body: { error: { code: '401', message: `Access denied for key ${KEY}` } },
    });
    const denied = await seen(lab.post(RESPOND, sampleChat()));
    expect(expectFailure(denied, 'unauthorized').detail).toContain('[redacted]');

    mock.failNext({
      status: 400,
      body: { error: { code: 'invalid_prompt', message: `bad prompt ${KEY}`, param: null } },
    });
    expectFailure(await seen(lab.post(RESPOND, sampleChat())), 'bad_request');

    mock.failNext({ status: 500, body: `crashed while using ${KEY}` });
    expectFailure(await seen(lab.post(RESPOND, sampleChat())), 'upstream_error');

    mock.failNext({ status: 429, body: { error: { message: `slow down ${KEY}` } }, times: 4 });
    expectFailure(await seen(lab.post(TEST)), 'rate_limited');

    mock.failNext({
      status: 400,
      body: {
        error: {
          code: 'unsupported_value',
          param: 'temperature',
          message: `Unsupported value: 'temperature' ${KEY}`,
        },
      },
    });
    const dropped = successOf<LlmSuccess>(
      await seen(lab.post(RESPOND, sampleChat({ temperature: 0.5 }))),
    );
    expect(dropped.warnings).toHaveLength(1);

    mock.replyNext({ raw: { surprise: `an unexpected shape that mentions ${KEY}` } });
    const odd = expectFailure(await seen(lab.post(RESPOND, sampleChat())), 'invalid_response');
    expect(odd.detail).toContain('[redacted]');

    await seen(
      lab.put(CONNECTION, {
        ...VALID,
        endpoint: 'https://evil.example.com',
        auth: { kind: 'apiKey', apiKey: KEY },
      }),
    );
    await seen(
      lab.put(CONNECTION, {
        ...llmConnectionInput(mock, { kind: 'apiKey', apiKey: KEY }),
        extra: KEY,
      }),
    );
    await seen(lab.del(CONNECTION));
    await seen(lab.get('/api/session'));

    expect(transcript.length).toBeGreaterThan(12);
    for (const text of transcript) expect(text).not.toContain(KEY);
    expect(lab.logs.join('\n')).not.toContain(KEY);
    expect(mock.calls[0]?.headers['api-key']).toBe(KEY);
  });

  it('are masked by the default logger even when a log line would have contained one', async () => {
    const mock = await fx.llmMock({ apiKeys: [KEY] });
    const lines: string[] = [];
    const push = (line: string) => lines.push(line);
    const lab = await fx.lab({
      config: { logger: createLogger({ out: push, err: push }) },
      deps: { logger: undefined },
    });
    successOf(await lab.put(CONNECTION, llmConnectionInput(mock, { kind: 'apiKey', apiKey: KEY })));
    await lab.get(`/api/something/${KEY}`);
    const text = lines.join('\n');
    expect(text).toContain('/api/something/');
    expect(text).toContain('[redacted]');
    expect(text).not.toContain(KEY);
  });

  it('are not written to the log with query strings, bodies, tokens or headers', async () => {
    const mock = await fx.llmMock({ apiKeys: [KEY] });
    const lab = await fx.lab();
    await lab.put(CONNECTION, llmConnectionInput(mock, { kind: 'apiKey', apiKey: KEY }));
    await lab.post(`${RESPOND}?also=QUERY-SENTINEL`, {
      messages: [{ role: 'user', content: 'BODY-SENTINEL customer record' }],
    });
    await lab.post(TEST);
    const text = lab.logs.join('\n');
    for (const sentinel of ['QUERY-SENTINEL', 'BODY-SENTINEL', KEY, lab.token, 'x-lab-token']) {
      expect(text.toLowerCase()).not.toContain(sentinel.toLowerCase());
    }
  });
});

describe('API key sign-in', () => {
  it('sends the key in the api-key header and nothing else', async () => {
    const { lab, mock } = await fx.llmConnected();
    successOf(await lab.post(RESPOND, sampleChat()));
    const call = mock.calls[0];
    expect(call?.headers['api-key']).toBe('test-key');
    expect(call?.headers['authorization']).toBeUndefined();
  });
});

describe('Entra ID sign-in', () => {
  it('sends a bearer token from the injected credential and reuses it while valid', async () => {
    const { getToken, factory } = fakeCredential();
    const { lab, mock } = await fx.llmConnected({
      auth: { kind: 'entra' },
      lab: { deps: { credentialFactory: factory } },
    });
    expect(factory).not.toHaveBeenCalled();

    successOf(await lab.post(RESPOND, sampleChat()));
    successOf(await lab.post(RESPOND, sampleChat()));

    expect(mock.calls).toHaveLength(2);
    for (const call of mock.calls) {
      expect(call.headers['authorization']).toBe('Bearer fake-entra-token');
      expect(call.headers['api-key']).toBeUndefined();
    }
    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledWith({});
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(getToken).toHaveBeenCalledWith(ENTRA_SCOPE);
  });

  it('passes the tenant on, and creates a new credential when it changes', async () => {
    const { getToken, factory } = fakeCredential();
    const { lab, mock } = await fx.llmConnected({
      auth: { kind: 'entra', tenantId: TENANT_A },
      lab: { deps: { credentialFactory: factory } },
    });
    successOf(await lab.post(RESPOND, sampleChat()));
    expect(factory).toHaveBeenLastCalledWith({ tenantId: TENANT_A });

    successOf(
      await lab.put(CONNECTION, llmConnectionInput(mock, { kind: 'entra', tenantId: TENANT_B })),
    );
    successOf(await lab.post(RESPOND, sampleChat()));
    expect(factory).toHaveBeenCalledTimes(2);
    expect(factory).toHaveBeenLastCalledWith({ tenantId: TENANT_B });
    expect(getToken).toHaveBeenCalledTimes(2);
  });

  it('signs in for the connection test too', async () => {
    const { getToken, factory } = fakeCredential();
    const { lab, mock } = await fx.llmConnected({
      auth: { kind: 'entra' },
      lab: { deps: { credentialFactory: factory } },
    });
    const result = successOf<TestSuccess>(await lab.post(TEST));
    expect(result.connection).toMatchObject({ authKind: 'entra', apiKeySet: false });
    expect(mock.calls[0]?.headers['authorization']).toBe('Bearer fake-entra-token');
    expect(getToken).toHaveBeenCalledWith(ENTRA_SCOPE);
  });

  it('forgets a token the service rejected and asks for a fresh one next time', async () => {
    const tokens = ['stale-token', 'good-token'];
    const getToken = vi.fn(async (_scope: string) => ({
      token: tokens.shift() ?? 'good-token',
      expiresOnTimestamp: Date.now() + 3_600_000,
    }));
    const { lab, mock } = await fx.llmConnected({
      mock: { bearerTokens: ['good-token'] },
      auth: { kind: 'entra' },
      lab: { deps: { credentialFactory: () => ({ getToken }) } },
    });
    expectFailure(await lab.post(RESPOND, sampleChat()), 'unauthorized');
    successOf(await lab.post(RESPOND, sampleChat()));
    expect(mock.calls.map((call) => call.headers['authorization'])).toEqual([
      'Bearer stale-token',
      'Bearer good-token',
    ]);
  });

  const failures: [string, CredentialFactory][] = [
    [
      'no sign-in is available',
      () => ({
        getToken: async () => {
          throw namedError('CredentialUnavailableError', 'DefaultAzureCredential failed');
        },
      }),
    ],
    [
      'Entra ID rejects the sign-in',
      () => ({
        getToken: async () => {
          throw namedError('AuthenticationError', 'AADSTS70011: invalid scope');
        },
      }),
    ],
    [
      'something unexpected happens',
      () => ({
        getToken: async () => {
          throw new Error('boom');
        },
      }),
    ],
    ['the credential returns no token', () => ({ getToken: async () => null })],
    [
      'the credential cannot be created',
      () => {
        throw new Error('cannot create the credential');
      },
    ],
  ];

  it.each(failures)('reports credential_unavailable when %s', async (_label, factory) => {
    const { lab, mock } = await fx.llmConnected({
      auth: { kind: 'entra' },
      lab: { deps: { credentialFactory: factory } },
    });
    for (const [path, body] of [
      [RESPOND, sampleChat()],
      [TEST, undefined],
    ] as const) {
      const error = expectFailure(await lab.post(path, body), 'credential_unavailable');
      expect(error.hint).toEqual(expect.any(String));
    }
    expect(mock.calls).toHaveLength(0);
    expect(lab.sleeps).toEqual([]);
  });

  it('recovers once sign-in works again', async () => {
    const getToken = vi
      .fn<(scope: string) => Promise<{ token: string; expiresOnTimestamp: number }>>()
      .mockRejectedValueOnce(namedError('CredentialUnavailableError', 'not signed in'))
      .mockResolvedValue({ token: 'fake-entra-token', expiresOnTimestamp: Date.now() + 3_600_000 });
    const { lab } = await fx.llmConnected({
      auth: { kind: 'entra' },
      lab: { deps: { credentialFactory: () => ({ getToken }) } },
    });
    expectFailure(await lab.post(RESPOND, sampleChat()), 'credential_unavailable');
    successOf(await lab.post(RESPOND, sampleChat()));
  });
});

describe('DELETE /api/llm/connection', () => {
  it('forgets the connection that was entered', async () => {
    const { lab, mock } = await fx.llmConnected();
    expect(successOf<ConnectionStatus>(await lab.del(CONNECTION))).toEqual(NO_CONNECTION);
    expectFailure(await lab.post(RESPOND, sampleChat()), 'not_configured');
    expect(mock.calls).toHaveLength(0);
  });

  it('falls back to the connection from the environment', async () => {
    const envMock = await fx.llmMock();
    const uiMock = await fx.llmMock({ deployments: ['ui-chat'], apiKeys: ['ui-key'] });
    const lab = await fx.lab({ env: envFor(envMock) });

    expect(successOf<ConnectionStatus>(await lab.get(CONNECTION))).toMatchObject({
      configured: true,
      source: 'env',
      endpoint: envMock.url,
      deployment: 'chat-dev',
      authKind: 'apiKey',
      apiKeySet: true,
    });
    successOf(await lab.post(RESPOND, sampleChat()));
    expect([envMock.calls.length, uiMock.calls.length]).toEqual([1, 0]);

    const entered = successOf<ConnectionStatus>(
      await lab.put(
        CONNECTION,
        llmConnectionInput(uiMock, { kind: 'apiKey', apiKey: 'ui-key' }, 'ui-chat'),
      ),
    );
    expect(entered).toMatchObject({ source: 'ui', deployment: 'ui-chat' });
    successOf(await lab.post(RESPOND, sampleChat()));
    expect([envMock.calls.length, uiMock.calls.length]).toEqual([1, 1]);

    expect(successOf<ConnectionStatus>(await lab.del(CONNECTION))).toMatchObject({
      source: 'env',
      endpoint: envMock.url,
      deployment: 'chat-dev',
    });
    successOf(await lab.post(RESPOND, sampleChat()));
    expect([envMock.calls.length, uiMock.calls.length]).toEqual([2, 1]);
  });

  it('prefills from LLM_* without touching the Decision connection', async () => {
    const chat = await fx.llmMock();
    const decision = await fx.mock();
    const lab = await fx.lab({
      env: {
        ...envFor(chat),
        DECISION_ENDPOINT: decision.url,
        DECISION_DEPLOYMENT: 'decision-dev',
        DECISION_API_KEY: 'test-key',
      },
    });

    expect(await decisionStatus(lab)).toMatchObject({
      source: 'env',
      endpoint: decision.url,
      deployment: 'decision-dev',
    });
    expect(successOf<ConnectionStatus>(await lab.get(CONNECTION))).toMatchObject({
      source: 'env',
      endpoint: chat.url,
      deployment: 'chat-dev',
    });
    successOf(await lab.post('/api/decide', sampleRequest()));
    successOf(await lab.post(RESPOND, sampleChat()));
    expect([decision.calls.length, chat.calls.length]).toEqual([1, 1]);
  });

  it('does not make a Decision connection out of LLM_* alone', async () => {
    const chat = await fx.llmMock();
    const lab = await fx.lab({ env: envFor(chat) });
    expect(await decisionStatus(lab)).toEqual(NO_CONNECTION);
    expectFailure(await lab.post('/api/decide', sampleRequest()), 'not_configured');
  });

  it('reads Entra settings from the environment, including the tenant', async () => {
    const mock = await fx.llmMock();
    const { getToken, factory } = fakeCredential();
    const lab = await fx.lab({
      env: { LLM_ENDPOINT: mock.url, LLM_DEPLOYMENT: 'chat-dev', AZURE_TENANT_ID: TENANT_A },
      deps: { credentialFactory: factory },
    });
    expect(successOf<ConnectionStatus>(await lab.get(CONNECTION))).toMatchObject({
      source: 'env',
      authKind: 'entra',
      tenantId: TENANT_A,
      apiKeySet: false,
    });
    successOf(await lab.post(RESPOND, sampleChat()));
    expect(factory).toHaveBeenCalledWith({ tenantId: TENANT_A });
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(mock.calls[0]?.headers['authorization']).toBe('Bearer fake-entra-token');
  });

  it('ignores an environment endpoint the policy rejects and says why', async () => {
    const lab = await fx.lab({
      env: {
        LLM_ENDPOINT: 'https://evil.example.com',
        LLM_DEPLOYMENT: 'chat-dev',
        LLM_API_KEY: 'test-key',
      },
    });
    const status = successOf<ConnectionStatus>(await lab.get(CONNECTION));
    expect(status.configured).toBe(false);
    expect(status.warnings).toHaveLength(1);
    expect(status.warnings.join(' ')).not.toContain('test-key');
  });
});

describe('POST /api/llm/connection/test', () => {
  it('asks for a short reply and reports latency and the response model', async () => {
    const { lab, mock } = await fx.llmConnected({ mock: { latencyMs: 40 } });
    const result = successOf<TestSuccess>(await lab.post(TEST));

    expect(result).toMatchObject({
      ok: true,
      responseModel: 'gpt-mock-2025-01-01',
      connection: { configured: true, endpoint: mock.url, apiKeySet: true },
    });
    expect(result.latencyMs).toBeGreaterThanOrEqual(30);
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]?.body).toEqual({
      model: 'chat-dev',
      messages: [{ role: 'user', content: expect.any(String) }],
      max_completion_tokens: 256,
    });
  });

  it('counts any readable reply as a working connection', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ content: null, finishReason: 'length', usage: null });
    expect(successOf<TestSuccess>(await lab.post(TEST)).ok).toBe(true);
  });

  it('answers not_configured when there is no connection', async () => {
    const lab = await fx.lab();
    const error = expectFailure(await lab.post(TEST), 'not_configured');
    expect(error.hint).toEqual(expect.any(String));
  });

  it('reports a wrong key as unauthorized, without retrying', async () => {
    const { lab, mock } = await fx.llmConnected({ auth: { kind: 'apiKey', apiKey: 'wrong-key' } });
    const error = expectFailure(await lab.post(TEST), 'unauthorized');
    expect(error.attempts).toBe(1);
    expect(mock.calls).toHaveLength(1);
  });

  it('reports a wrong deployment as not_found', async () => {
    const { lab } = await fx.llmConnected({ deployment: 'no-such-deployment' });
    const error = expectFailure(await lab.post(TEST), 'not_found');
    expect(error.status).toBe(404);
    expect(error.hint).toEqual(expect.any(String));
  });

  it('reports an unreachable service as a network error after retrying', async () => {
    const { lab, mock } = await fx.llmConnected();
    await mock.close();
    const error = expectFailure(await lab.post(TEST), 'network');
    expect(error.attempts).toBe(4);
    expect(error.detail).toEqual(expect.any(String));
    expect(lab.sleeps).toHaveLength(3);
  });

  it('reports an answer in the wrong shape as invalid_response', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ raw: { nothing: 'useful' } });
    expectFailure(await lab.post(TEST), 'invalid_response');
  });

  it('refuses in Recorded mode, says why, and never calls the service', async () => {
    const { lab, mock } = await fx.llmConnected();
    successOf(await lab.put('/api/mode', { mode: 'recorded' }));
    const error = expectFailure(await lab.post(TEST), 'not_configured');
    expect(error.hint).toBe(RECORDED_HINT);
    expect(mock.calls).toHaveLength(0);

    successOf(await lab.put('/api/mode', { mode: 'live' }));
    expect(successOf<TestSuccess>(await lab.post(TEST)).ok).toBe(true);
  });

  it('does not leave the failure shape to chance', async () => {
    const lab = await fx.lab();
    const response = await lab.post(TEST);
    expect(failureOf(response)).toMatchObject({
      code: 'not_configured',
      message: expect.any(String),
    });
    expect(response.json).toMatchObject({ ok: false });
  });
});

describe('features.hybridLlm in /api/session', () => {
  const hybrid = async (lab: { get: (path: string) => Promise<LabResponse> }) =>
    successOf<SessionInfo>(await lab.get('/api/session')).features.hybridLlm;

  it('is false until a chat connection exists, and follows it', async () => {
    const mock = await fx.llmMock();
    const lab = await fx.lab();
    expect(await hybrid(lab)).toBe(false);

    successOf(await lab.put(CONNECTION, llmConnectionInput(mock)));
    expect(await hybrid(lab)).toBe(true);

    successOf(await lab.del(CONNECTION));
    expect(await hybrid(lab)).toBe(false);
  });

  it('is true for an Entra connection too, like the Decision status', async () => {
    const mock = await fx.llmMock();
    const lab = await fx.lab();
    const status = successOf<ConnectionStatus>(
      await lab.put(CONNECTION, llmConnectionInput(mock, { kind: 'entra' })),
    );
    expect(status.configured).toBe(true);
    expect(await hybrid(lab)).toBe(true);
  });

  it('is true when the environment provides the connection, and again after DELETE', async () => {
    const mock = await fx.llmMock();
    const lab = await fx.lab({ env: envFor(mock) });
    expect(await hybrid(lab)).toBe(true);

    successOf(await lab.put(CONNECTION, llmConnectionInput(mock, undefined, 'other')));
    expect(await hybrid(lab)).toBe(true);
    successOf(await lab.del(CONNECTION));
    expect(await hybrid(lab)).toBe(true);
  });

  it('is not turned on by a Decision connection alone, and is not turned off by a rejected one', async () => {
    const { lab } = await fx.connected();
    expect(await hybrid(lab)).toBe(false);

    const mock = await fx.llmMock();
    successOf(await lab.put(CONNECTION, llmConnectionInput(mock)));
    expectFailure(
      await lab.put(CONNECTION, { ...VALID, endpoint: 'https://evil.example.com' }),
      'endpoint_rejected',
    );
    expect(await hybrid(lab)).toBe(true);
  });

  it('stays on in Recorded mode: the connection exists, the mode decides whether it is used', async () => {
    const { lab } = await fx.llmConnected();
    successOf(await lab.put('/api/mode', { mode: 'recorded' }));
    expect(await hybrid(lab)).toBe(true);
  });
});
