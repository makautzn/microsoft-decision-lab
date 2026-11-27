import { describe, expect, it } from 'vitest';
import { LAB_LIMITS, LLM_ROUTES } from '@shared/index';
import {
  expectFailure,
  labFixture,
  sampleChat,
  successOf,
  type RequestOptions,
  type TestLab,
} from './helpers';

const fx = labFixture();

interface Route {
  name: string;
  method: 'GET' | 'PUT' | 'POST' | 'DELETE';
  path: string;
  body?: unknown;
  /** The HTTP status of a well-formed request to a lab that has no chat connection yet. */
  expected: number;
}

const CONNECT_BODY = {
  endpoint: 'http://127.0.0.1:9',
  deployment: 'chat-dev',
  auth: { kind: 'apiKey', apiKey: 'test-key' },
};

const ROUTES: Route[] = [
  { name: 'GET /api/llm/connection', method: 'GET', path: LLM_ROUTES.connection, expected: 200 },
  {
    name: 'PUT /api/llm/connection',
    method: 'PUT',
    path: LLM_ROUTES.connection,
    body: CONNECT_BODY,
    expected: 200,
  },
  {
    name: 'DELETE /api/llm/connection',
    method: 'DELETE',
    path: LLM_ROUTES.connection,
    expected: 200,
  },
  {
    name: 'POST /api/llm/connection/test',
    method: 'POST',
    path: LLM_ROUTES.connectionTest,
    expected: 409,
  },
  {
    name: 'POST /api/llm/respond',
    method: 'POST',
    path: LLM_ROUTES.respond,
    body: sampleChat(),
    expected: 409,
  },
];

const WRITES = ROUTES.filter((route) => route.method !== 'GET');

const send = (lab: TestLab, route: Route, options: RequestOptions = {}) =>
  lab.request(route.method, route.path, { body: route.body, ...options });

describe.each(ROUTES)('$name', (route) => {
  it('works for a request that is allowed', async () => {
    const lab = await fx.lab();

    expect((await send(lab, route)).status).toBe(route.expected);
  });

  it('needs the session token', async () => {
    const lab = await fx.lab();

    expectFailure(await send(lab, route, { token: null }), 'lab_session_invalid');
    expectFailure(await send(lab, route, { token: 'not-the-token' }), 'lab_session_invalid');
  });

  it('rejects a Host header that is not the lab itself', async () => {
    const lab = await fx.lab();

    const response = await send(lab, route, { headers: { host: 'evil.example' } });

    expectFailure(response, 'lab_host_rejected');
  });
});

describe.each(WRITES)('$name from another website', (route) => {
  it('rejects a foreign Origin', async () => {
    const lab = await fx.lab();

    for (const origin of ['https://evil.example', 'null', `http://localhost:${lab.port + 1}`]) {
      expectFailure(await send(lab, route, { headers: { origin } }), 'lab_origin_rejected');
    }
  });

  it('rejects a cross-site request that carries no Origin', async () => {
    const lab = await fx.lab();

    const response = await send(lab, route, { headers: { 'sec-fetch-site': 'cross-site' } });

    expectFailure(response, 'lab_origin_rejected');
  });

  it('checks the origin before the token', async () => {
    const lab = await fx.lab();

    const response = await send(lab, route, {
      token: null,
      headers: { origin: 'https://evil.example' },
    });

    expectFailure(response, 'lab_origin_rejected');
  });

  it('accepts the lab’s own origin and the dev server origin', async () => {
    const lab = await fx.lab();

    for (const origin of [`http://localhost:${lab.port}`, 'http://127.0.0.1:5173']) {
      expect((await send(lab, route, { headers: { origin } })).status, origin).toBe(route.expected);
    }
  });
});

describe('reading the chat connection', () => {
  it('is not blocked by the origin rule, which is for requests that change things', async () => {
    const lab = await fx.lab();

    const response = await lab.get(LLM_ROUTES.connection, {
      headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
    });

    expect(response.status).toBe(200);
  });
});

describe('bodies sent to the chat routes', () => {
  const PUT_AND_RESPOND = ROUTES.filter((route) => route.body !== undefined);

  it.each(PUT_AND_RESPOND)('refuses a body over the limit on $name', async (route) => {
    const lab = await fx.lab();
    const rawBody = Buffer.alloc(LAB_LIMITS.maxBodyBytes + 1024, 0x20);

    expectFailure(await lab.request(route.method, route.path, { rawBody }), 'payload_too_large');
    expect((await lab.get('/api/health')).status).toBe(200);
  });

  it.each(WRITES.filter((route) => route.method !== 'DELETE'))(
    'reports malformed JSON on $name as one json.syntax issue without echoing it',
    async (route) => {
      const lab = await fx.lab();

      const response = await lab.request(route.method, route.path, {
        rawBody: '{"auth": {"apiKey": "do-not-echo-this"}, ',
      });

      const error = expectFailure(response, 'invalid_request');
      expect((error.issues ?? []).map((issue) => issue.code)).toEqual(['json.syntax']);
      expect(response.text).not.toContain('do-not-echo-this');
    },
  );
});

describe('a refused request', () => {
  it('never reaches the chat service and leaves the connection as it was', async () => {
    const { lab, mock } = await fx.llmConnected();
    const before = successOf(await lab.get(LLM_ROUTES.connection));

    for (const route of ROUTES) {
      await send(lab, route, { token: null });
      await send(lab, route, { headers: { host: 'evil.example' } });
      if (route.method !== 'GET') {
        await send(lab, route, { headers: { origin: 'https://evil.example' } });
      }
    }

    expect(mock.calls).toHaveLength(0);
    expect(successOf(await lab.get(LLM_ROUTES.connection))).toEqual(before);
  });

  it('does not log or echo the API key it was sent', async () => {
    const lab = await fx.lab();
    const key = 'sk-sentinel-77c1d4aa90';
    const body = { ...CONNECT_BODY, auth: { kind: 'apiKey', apiKey: key } };

    const responses = [
      await lab.put(LLM_ROUTES.connection, body, { token: null }),
      await lab.put(LLM_ROUTES.connection, body, { headers: { origin: 'https://evil.example' } }),
      await lab.put(LLM_ROUTES.connection, body, { headers: { host: 'evil.example' } }),
      await lab.put(LLM_ROUTES.connection, { ...body, deployment: '' }),
      await lab.put(LLM_ROUTES.connection, { ...body, extra: true }),
    ];

    for (const response of responses) expect(response.text).not.toContain(key);
    expect(lab.logs.join('\n')).not.toContain(key);
    expect(
      successOf<{ configured: boolean }>(await lab.get(LLM_ROUTES.connection)).configured,
    ).toBe(false);
  });
});

describe('responses from the chat routes', () => {
  it('answers a preflight with a plain 404 and sends no CORS header', async () => {
    const lab = await fx.lab();

    const preflight = await lab.request('OPTIONS', LLM_ROUTES.respond, {
      token: null,
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-lab-token',
      },
    });

    expectFailure(preflight, 'not_found');
    expect(
      Object.keys(preflight.headers).filter((name) => name.startsWith('access-control-')),
    ).toEqual([]);
  });

  it('carries the protective headers and is never cached', async () => {
    const lab = await fx.lab();

    for (const route of ROUTES) {
      const response = await send(lab, route, { headers: { origin: 'http://localhost:5173' } });
      const names = Object.keys(response.headers);

      expect(response.headers['cache-control'], route.name).toBe('no-store');
      expect(response.headers['x-content-type-options'], route.name).toBe('nosniff');
      expect(response.headers['x-powered-by'], route.name).toBeUndefined();
      expect(
        names.filter((name) => name.startsWith('access-control-')),
        route.name,
      ).toEqual([]);
    }
  });

  it.each([
    ['GET', LLM_ROUTES.respond],
    ['PUT', LLM_ROUTES.respond],
    ['GET', LLM_ROUTES.connectionTest],
    ['PATCH', LLM_ROUTES.connection],
    ['POST', LLM_ROUTES.connection],
    ['GET', '/api/llm/nope'],
    ['POST', '/api/llm'],
  ])('answers %s %s with a JSON 404, never HTML', async (method, route) => {
    const lab = await fx.lab();

    const response = await lab.request(method, route);

    expectFailure(response, 'not_found');
    expect(response.headers['content-type']).toContain('application/json');
  });
});
