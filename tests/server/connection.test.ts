import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ALLOWED_SUFFIXES,
  ENTRA_SCOPE,
  type ConnectionStatus,
  type ConnectionTestResponse,
  type SessionInfo,
} from '@shared/index';
import type { CredentialFactory } from '../../server/connection';
import { createLogger } from '../../server/logger';
import type { MockDecision } from '../mock/decision-mock';
import {
  connectionInput,
  expectFailure,
  failureOf,
  labFixture,
  sampleRequest,
  sleepFor,
  successOf,
  type LabResponse,
} from './helpers';

type ConnectionTestSuccess = Extract<ConnectionTestResponse, { ok: true }>;

const fx = labFixture();

const TENANT_A = '11111111-1111-1111-1111-111111111111';
const TENANT_B = '22222222-2222-2222-2222-222222222222';
const VALID = {
  endpoint: 'https://contoso-ai.services.ai.azure.com',
  deployment: 'decision-prod',
  auth: { kind: 'entra' },
};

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

const envFor = (mock: MockDecision, extra: Record<string, string> = {}) => ({
  DECISION_ENDPOINT: mock.url,
  DECISION_DEPLOYMENT: 'decision-dev',
  DECISION_API_KEY: 'test-key',
  ...extra,
});

describe('PUT /api/connection', () => {
  it('reduces a project endpoint to the resource root and says so', async () => {
    const lab = await fx.lab();
    const typed = 'https://contoso-ai.services.ai.azure.com/api/projects/fraud-lab';
    const status = successOf<ConnectionStatus>(
      await lab.put('/api/connection', { ...VALID, endpoint: typed }),
    );
    expect(status).toEqual({
      configured: true,
      endpoint: 'https://contoso-ai.services.ai.azure.com',
      deployment: 'decision-prod',
      authKind: 'entra',
      tenantId: null,
      apiKeySet: false,
      source: 'ui',
      warnings: [expect.any(String)],
      normalizedFrom: typed,
    });
  });

  it.each([
    'https://contoso-ai.services.ai.azure.com/providers/microsoft/v1/systemone',
    'https://contoso-ai.services.ai.azure.com/some/path?x=1#top',
  ])('reduces %s to the resource root with one warning', async (typed) => {
    const lab = await fx.lab();
    const status = successOf<ConnectionStatus>(
      await lab.put('/api/connection', { ...VALID, endpoint: typed }),
    );
    expect(status.endpoint).toBe('https://contoso-ai.services.ai.azure.com');
    expect(status.warnings).toHaveLength(1);
    expect(status.normalizedFrom).toBe(typed);
  });

  it('keeps a plain resource endpoint as it is, without warnings', async () => {
    const lab = await fx.lab();
    for (const typed of [
      'https://contoso-ai.services.ai.azure.com',
      'https://Contoso-AI.services.ai.azure.com/',
    ]) {
      const status = successOf<ConnectionStatus>(
        await lab.put('/api/connection', { ...VALID, endpoint: typed }),
      );
      expect(status).toMatchObject({
        endpoint: 'https://contoso-ai.services.ai.azure.com',
        warnings: [],
        normalizedFrom: null,
      });
    }
  });

  it('assumes https when the scheme is left out and remembers what was typed', async () => {
    const lab = await fx.lab();
    const typed = 'contoso-ai.services.ai.azure.com';
    const status = successOf<ConnectionStatus>(
      await lab.put('/api/connection', { ...VALID, endpoint: typed }),
    );
    expect(status).toMatchObject({
      endpoint: `https://${typed}`,
      warnings: [],
      normalizedFrom: typed,
    });
  });

  it('accepts the other Azure host suffixes and the local mock server', async () => {
    const mock = await fx.mock();
    const lab = await fx.lab();
    const hosts = DEFAULT_ALLOWED_SUFFIXES.map((suffix) => `https://res${suffix}`);
    for (const endpoint of [...hosts, mock.url]) {
      const status = successOf<ConnectionStatus>(
        await lab.put('/api/connection', { ...VALID, endpoint }),
      );
      expect(status.endpoint, endpoint).toBe(endpoint);
    }
  });

  it('reports the tenant for Entra sign-in and the apiKeySet flag for keys', async () => {
    const lab = await fx.lab();
    const entra = successOf<ConnectionStatus>(
      await lab.put('/api/connection', { ...VALID, auth: { kind: 'entra', tenantId: TENANT_A } }),
    );
    expect(entra).toMatchObject({ authKind: 'entra', tenantId: TENANT_A, apiKeySet: false });

    const key = successOf<ConnectionStatus>(
      await lab.put('/api/connection', {
        ...VALID,
        auth: { kind: 'apiKey', apiKey: 'some-secret-value' },
      }),
    );
    expect(key).toMatchObject({ authKind: 'apiKey', tenantId: null, apiKeySet: true });
    expect(Object.keys(key).sort()).toEqual([
      'apiKeySet',
      'authKind',
      'configured',
      'deployment',
      'endpoint',
      'normalizedFrom',
      'source',
      'tenantId',
      'warnings',
    ]);
  });

  it.each([
    'http://contoso-ai.services.ai.azure.com',
    'https://evil.example.com',
    'https://contoso-ai.services.ai.azure.com.evil.example.com',
    'https://user:s3cret@contoso-ai.services.ai.azure.com',
    'https://contoso-ai.services.ai.azure.com:8443',
    'https://contoso-ai.services.ai.azure.com./',
    'ftp://127.0.0.1:21',
  ])('rejects the endpoint %s', async (endpoint) => {
    const lab = await fx.lab();
    const response = await lab.put('/api/connection', { ...VALID, endpoint });
    const error = expectFailure(response, 'endpoint_rejected');
    expect(error.hint).toEqual(expect.any(String));
    expect(response.text).not.toContain('s3cret');
    const session = successOf<SessionInfo>(await lab.get('/api/session'));
    expect(session.connection.configured).toBe(false);
  });

  it('rejects local addresses when the operator has not allowed them', async () => {
    const mock = await fx.mock();
    const lab = await fx.lab({
      config: {
        endpointPolicy: { allowedSuffixes: [...DEFAULT_ALLOWED_SUFFIXES], allowLoopback: false },
      },
    });
    for (const endpoint of [mock.url, 'http://localhost:8799', 'https://[::1]']) {
      expectFailure(await lab.put('/api/connection', { ...VALID, endpoint }), 'endpoint_rejected');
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
      await lab.put('/api/connection', { ...VALID, endpoint: 'https://decision.example.net' }),
    );
    expect(status.endpoint).toBe('https://decision.example.net');
  });

  it('keeps the previous connection when a new one is rejected', async () => {
    const { lab, mock } = await fx.connected();
    expectFailure(
      await lab.put('/api/connection', { ...VALID, endpoint: 'https://evil.example.com' }),
      'endpoint_rejected',
    );
    const session = successOf<SessionInfo>(await lab.get('/api/session'));
    expect(session.connection).toMatchObject({ configured: true, endpoint: mock.url });
  });

  it.each([
    ['no fields', {}, 'endpoint'],
    ['a deployment with a slash', { ...VALID, deployment: 'a/b' }, 'deployment'],
    ['an empty API key', { ...VALID, auth: { kind: 'apiKey', apiKey: '' } }, 'auth'],
    ['an unknown sign-in kind', { ...VALID, auth: { kind: 'password' } }, 'auth'],
    [
      'a tenant that is neither a GUID nor a domain',
      { ...VALID, auth: { kind: 'entra', tenantId: 'x y' } },
      'auth',
    ],
  ])('rejects %s as invalid_request with field issues', async (_label, body, path) => {
    const lab = await fx.lab();
    const error = expectFailure(await lab.put('/api/connection', body), 'invalid_request');
    expect(error.issues?.length).toBeGreaterThan(0);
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
      await lab.put('/api/connection', { ...VALID, apikey: 'oops' }),
      'invalid_request',
    );
    expect(error.issues?.map((issue) => issue.code)).toContain('schema.unknown_field');
  });
});

describe('secrets', () => {
  const KEY = 'sentinel-api-key-7f3a9c1e-DO-NOT-LEAK';

  it('never leave the server in a response, a status or a log line', async () => {
    const mock = await fx.mock({ apiKeys: [KEY] });
    const lab = await fx.lab();
    const transcript: string[] = [];
    const seen = async (pending: Promise<LabResponse>): Promise<LabResponse> => {
      const response = await pending;
      transcript.push(response.text);
      return response;
    };

    const connect = await seen(
      lab.put('/api/connection', connectionInput(mock, { kind: 'apiKey', apiKey: KEY })),
    );
    expect(successOf<ConnectionStatus>(connect)).toMatchObject({
      apiKeySet: true,
      authKind: 'apiKey',
    });
    await seen(lab.get('/api/session'));
    await seen(lab.post('/api/connection/test'));
    expect((await seen(lab.post('/api/decide', sampleRequest()))).status).toBe(200);

    mock.failNext({
      status: 401,
      body: { error: { code: '401', message: `Access denied for key ${KEY}` } },
    });
    const denied = await seen(lab.post('/api/decide', sampleRequest()));
    expect(expectFailure(denied, 'unauthorized').detail).toContain('[redacted]');

    mock.failNext({
      status: 422,
      body: { detail: [{ loc: ['body', 'state'], msg: `bad ${KEY}`, type: 'value_error' }] },
    });
    expectFailure(await seen(lab.post('/api/decide', sampleRequest())), 'unprocessable');

    mock.failNext({ status: 500, body: `crashed while using ${KEY}` });
    expectFailure(await seen(lab.post('/api/decide', sampleRequest())), 'upstream_error');

    mock.failNext({ status: 429, body: { detail: `slow down ${KEY}` }, times: 4 });
    expectFailure(await seen(lab.post('/api/connection/test')), 'rate_limited');

    await seen(
      lab.put('/api/connection', {
        ...VALID,
        endpoint: 'https://evil.example.com',
        auth: { kind: 'apiKey', apiKey: KEY },
      }),
    );
    await seen(
      lab.put('/api/connection', {
        ...connectionInput(mock, { kind: 'apiKey', apiKey: KEY }),
        extra: KEY,
      }),
    );
    await seen(lab.del('/api/connection'));
    await seen(lab.get('/api/session'));

    expect(transcript.length).toBeGreaterThan(8);
    for (const text of transcript) expect(text).not.toContain(KEY);
    expect(lab.logs.join('\n')).not.toContain(KEY);
    expect(mock.calls[0]?.headers['api-key']).toBe(KEY);
  });

  it('are masked by the default logger even when a log line would have contained one', async () => {
    const mock = await fx.mock({ apiKeys: [KEY] });
    const lines: string[] = [];
    const push = (line: string) => lines.push(line);
    const lab = await fx.lab({
      config: { logger: createLogger({ out: push, err: push }) },
      deps: { logger: undefined },
    });
    successOf(
      await lab.put('/api/connection', connectionInput(mock, { kind: 'apiKey', apiKey: KEY })),
    );
    await lab.get(`/api/something/${KEY}`);
    const text = lines.join('\n');
    expect(text).toContain('/api/something/');
    expect(text).toContain('[redacted]');
    expect(text).not.toContain(KEY);
  });

  it('are not written to the log with query strings, bodies, tokens or headers', async () => {
    const mock = await fx.mock({ apiKeys: [KEY] });
    const lab = await fx.lab();
    await lab.put('/api/connection', connectionInput(mock, { kind: 'apiKey', apiKey: KEY }));
    await lab.get('/api/health?probe=QUERY-SENTINEL', { token: null });
    await lab.post('/api/decide?also=QUERY-SENTINEL', {
      ...sampleRequest(),
      state: 'BODY-SENTINEL customer record',
    });
    const text = lab.logs.join('\n');
    for (const sentinel of ['QUERY-SENTINEL', 'BODY-SENTINEL', KEY, lab.token, 'x-lab-token']) {
      expect(text.toLowerCase()).not.toContain(sentinel.toLowerCase());
    }
  });
});

describe('API key sign-in', () => {
  it('sends the key in the api-key header and nothing else', async () => {
    const { lab, mock } = await fx.connected();
    successOf(await lab.post('/api/decide', sampleRequest()));
    const call = mock.calls[0];
    expect(call?.headers['api-key']).toBe('test-key');
    expect(call?.headers['authorization']).toBeUndefined();
  });
});

describe('Entra ID sign-in', () => {
  it('sends a bearer token from the injected credential and reuses it while valid', async () => {
    const { getToken, factory } = fakeCredential();
    const { lab, mock } = await fx.connected({
      auth: { kind: 'entra' },
      lab: { deps: { credentialFactory: factory } },
    });
    expect(factory).not.toHaveBeenCalled();

    successOf(await lab.post('/api/decide', sampleRequest()));
    successOf(await lab.post('/api/decide', sampleRequest()));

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

  it('asks for one token when several calls start together', async () => {
    const getToken = vi.fn(async (_scope: string) => {
      await sleepFor(30);
      return { token: 'fake-entra-token', expiresOnTimestamp: Date.now() + 3_600_000 };
    });
    const { lab } = await fx.connected({
      auth: { kind: 'entra' },
      lab: { deps: { credentialFactory: () => ({ getToken }) } },
    });
    const responses = await Promise.all(
      [1, 2, 3].map(() => lab.post('/api/decide', sampleRequest())),
    );
    for (const response of responses) expect(response.status).toBe(200);
    expect(getToken).toHaveBeenCalledTimes(1);
  });

  it('asks again when the token is about to expire', async () => {
    const { getToken, factory } = fakeCredential('fake-entra-token', 60_000);
    const { lab } = await fx.connected({
      auth: { kind: 'entra' },
      lab: { deps: { credentialFactory: factory } },
    });
    successOf(await lab.post('/api/decide', sampleRequest()));
    successOf(await lab.post('/api/decide', sampleRequest()));
    expect(getToken).toHaveBeenCalledTimes(2);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('creates a new credential when the tenant changes, and passes the tenant on', async () => {
    const { getToken, factory } = fakeCredential();
    const { lab, mock } = await fx.connected({
      auth: { kind: 'entra', tenantId: TENANT_A },
      lab: { deps: { credentialFactory: factory } },
    });
    successOf(await lab.post('/api/decide', sampleRequest()));
    expect(factory).toHaveBeenLastCalledWith({ tenantId: TENANT_A });

    successOf(
      await lab.put(
        '/api/connection',
        connectionInput(mock, { kind: 'entra', tenantId: TENANT_B }),
      ),
    );
    successOf(await lab.post('/api/decide', sampleRequest()));
    expect(factory).toHaveBeenCalledTimes(2);
    expect(factory).toHaveBeenLastCalledWith({ tenantId: TENANT_B });
    expect(getToken).toHaveBeenCalledTimes(2);
  });

  it('forgets a token the service rejected and asks for a fresh one next time', async () => {
    const tokens = ['stale-token', 'good-token'];
    const getToken = vi.fn(async (_scope: string) => ({
      token: tokens.shift() ?? 'good-token',
      expiresOnTimestamp: Date.now() + 3_600_000,
    }));
    const { lab, mock } = await fx.connected({
      mock: { bearerTokens: ['good-token'] },
      auth: { kind: 'entra' },
      lab: { deps: { credentialFactory: () => ({ getToken }) } },
    });
    expectFailure(await lab.post('/api/decide', sampleRequest()), 'unauthorized');
    successOf(await lab.post('/api/decide', sampleRequest()));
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
          throw namedError(
            'CredentialUnavailableError',
            'DefaultAzureCredential failed to retrieve a token',
          );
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
    const { lab, mock } = await fx.connected({
      auth: { kind: 'entra' },
      lab: { deps: { credentialFactory: factory } },
    });
    for (const path of ['/api/decide', '/api/connection/test']) {
      const response = await lab.post(path, path === '/api/decide' ? sampleRequest() : undefined);
      const error = expectFailure(response, 'credential_unavailable');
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
    const { lab } = await fx.connected({
      auth: { kind: 'entra' },
      lab: { deps: { credentialFactory: () => ({ getToken }) } },
    });
    expectFailure(await lab.post('/api/decide', sampleRequest()), 'credential_unavailable');
    successOf(await lab.post('/api/decide', sampleRequest()));
  });
});

describe('DELETE /api/connection', () => {
  it('forgets the connection that was entered', async () => {
    const { lab } = await fx.connected();
    const status = successOf<ConnectionStatus>(await lab.del('/api/connection'));
    expect(status).toEqual({
      configured: false,
      endpoint: null,
      deployment: null,
      authKind: null,
      tenantId: null,
      apiKeySet: false,
      source: null,
      warnings: [],
      normalizedFrom: null,
    });
    expectFailure(await lab.post('/api/decide', sampleRequest()), 'not_configured');
  });

  it('falls back to the connection from the environment', async () => {
    const envMock = await fx.mock();
    const uiMock = await fx.mock({ deployments: ['ui-deployment'], apiKeys: ['ui-key'] });
    const lab = await fx.lab({ env: envFor(envMock) });

    const initial = successOf<SessionInfo>(await lab.get('/api/session')).connection;
    expect(initial).toMatchObject({
      configured: true,
      source: 'env',
      endpoint: envMock.url,
      deployment: 'decision-dev',
      authKind: 'apiKey',
      apiKeySet: true,
    });
    successOf(await lab.post('/api/decide', sampleRequest()));
    expect([envMock.calls.length, uiMock.calls.length]).toEqual([1, 0]);

    const entered = successOf<ConnectionStatus>(
      await lab.put(
        '/api/connection',
        connectionInput(uiMock, { kind: 'apiKey', apiKey: 'ui-key' }, 'ui-deployment'),
      ),
    );
    expect(entered).toMatchObject({ source: 'ui', deployment: 'ui-deployment' });
    successOf(await lab.post('/api/decide', sampleRequest()));
    expect([envMock.calls.length, uiMock.calls.length]).toEqual([1, 1]);

    const back = successOf<ConnectionStatus>(await lab.del('/api/connection'));
    expect(back).toMatchObject({
      source: 'env',
      endpoint: envMock.url,
      deployment: 'decision-dev',
    });
    successOf(await lab.post('/api/decide', sampleRequest()));
    expect([envMock.calls.length, uiMock.calls.length]).toEqual([2, 1]);
  });

  it('reads Entra settings from the environment, including the tenant', async () => {
    const mock = await fx.mock();
    const { getToken, factory } = fakeCredential();
    const lab = await fx.lab({
      env: {
        DECISION_ENDPOINT: mock.url,
        DECISION_DEPLOYMENT: 'decision-dev',
        AZURE_TENANT_ID: TENANT_A,
      },
      deps: { credentialFactory: factory },
    });
    const status = successOf<SessionInfo>(await lab.get('/api/session')).connection;
    expect(status).toMatchObject({
      source: 'env',
      authKind: 'entra',
      tenantId: TENANT_A,
      apiKeySet: false,
    });
    successOf(await lab.post('/api/decide', sampleRequest()));
    expect(factory).toHaveBeenCalledWith({ tenantId: TENANT_A });
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(mock.calls[0]?.headers['authorization']).toBe('Bearer fake-entra-token');
  });

  it('ignores an environment endpoint the policy rejects and says why', async () => {
    const lab = await fx.lab({
      env: {
        DECISION_ENDPOINT: 'https://evil.example.com',
        DECISION_DEPLOYMENT: 'decision-dev',
        DECISION_API_KEY: 'test-key',
      },
    });
    const status = successOf<SessionInfo>(await lab.get('/api/session')).connection;
    expect(status.configured).toBe(false);
    expect(status.warnings).toHaveLength(1);
    expect(status.warnings.join(' ')).not.toContain('test-key');
  });
});

describe('POST /api/connection/test', () => {
  it('sends a one-question ping and reports latency and the response model', async () => {
    const { lab, mock } = await fx.connected({ mock: { latencyMs: 40 } });
    const result = successOf<ConnectionTestSuccess>(await lab.post('/api/connection/test'));
    expect(result).toMatchObject({
      ok: true,
      responseModel: 'microsoft-decision-1.1',
      connection: { configured: true, endpoint: mock.url, apiKeySet: true },
    });
    expect(result.latencyMs).toBeGreaterThanOrEqual(30);
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]?.body).toEqual({
      model: 'decision-dev',
      state: 'Connection test',
      questions: { ping: { type: 'noul', instructions: 'Is this message a connection test?' } },
    });
  });

  it('answers not_configured when there is no connection', async () => {
    const lab = await fx.lab();
    expectFailure(await lab.post('/api/connection/test'), 'not_configured');
  });

  it('reports a wrong key as unauthorized, without retrying', async () => {
    const { lab, mock } = await fx.connected({ auth: { kind: 'apiKey', apiKey: 'wrong-key' } });
    const error = expectFailure(await lab.post('/api/connection/test'), 'unauthorized');
    expect(error.attempts).toBe(1);
    expect(mock.calls).toHaveLength(1);
  });

  it('reports a wrong deployment as unprocessable with the field that was wrong', async () => {
    const { lab } = await fx.connected({ deployment: 'no-such-deployment' });
    const error = expectFailure(await lab.post('/api/connection/test'), 'unprocessable');
    expect(error.issues?.some((issue) => issue.path === 'model')).toBe(true);
  });

  it('reports an unreachable service as a network error after retrying', async () => {
    const { lab, mock } = await fx.connected();
    await mock.close();
    const error = expectFailure(await lab.post('/api/connection/test'), 'network');
    expect(error.attempts).toBe(4);
    expect(error.detail).toEqual(expect.any(String));
    expect(lab.sleeps).toHaveLength(3);
  });

  it('reports an answer in the wrong shape as invalid_response', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ status: 200, body: { nothing: 'useful' } });
    expectFailure(await lab.post('/api/connection/test'), 'invalid_response');
  });

  it('works in Recorded mode and records nothing', async () => {
    const { lab, mock } = await fx.connected();
    successOf(await lab.put('/api/mode', { mode: 'recorded' }));
    successOf(await lab.post('/api/recording', { enabled: true }));
    successOf<ConnectionTestSuccess>(await lab.post('/api/connection/test'));
    expect(mock.calls).toHaveLength(1);
    const session = successOf<SessionInfo>(await lab.get('/api/session'));
    expect(session.recording.recordedCount).toBe(0);
  });

  it('does not leave the failure shape to chance', async () => {
    const lab = await fx.lab();
    const response = await lab.post('/api/connection/test');
    expect(failureOf(response)).toMatchObject({
      code: 'not_configured',
      message: expect.any(String),
    });
    expect(response.json).toMatchObject({ ok: false });
  });
});
