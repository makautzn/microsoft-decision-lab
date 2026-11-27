import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { LAB_LIMITS, type SessionInfo } from '@shared/index';
import { HTML_CSP, errorHandler } from '../../server/security';
import {
  capturingLogger,
  expectFailure,
  failureOf,
  labFixture,
  rawRequest,
  type TestLab,
} from './helpers';

const fx = labFixture();

const modeBody = { mode: 'live' };

describe('host allow-list', () => {
  it.each([
    'evil.example',
    'localhost.evil.example',
    '127.0.0.1.nip.io',
    'localhost@evil.example',
    '[::2]:80',
  ])('rejects the Host header %s on pages, assets and the API alike', async (host) => {
    const lab = await fx.lab();
    for (const route of ['/', '/api/health', '/api/session', '/assets/app.js']) {
      const response = await lab.get(route, { headers: { host } });
      expectFailure(response, 'lab_host_rejected');
    }
  });

  it.each(['localhost', 'localhost:5173', '127.0.0.1:8787', '[::1]:5173', 'LOCALHOST:9999'])(
    'accepts the loopback Host header %s on any port',
    async (host) => {
      const lab = await fx.lab();
      const response = await lab.get('/api/health', { headers: { host } });
      expect(response.status).toBe(200);
      expect(response.json).toEqual({ ok: true, name: 'Microsoft Decision Lab' });
    },
  );
});

describe('origin checks', () => {
  const send = (lab: TestLab, headers: Record<string, string | undefined>) =>
    lab.put('/api/mode', modeBody, { headers });

  it.each(['PUT', 'POST', 'DELETE'] as const)('rejects a foreign Origin on %s', async (method) => {
    const lab = await fx.lab();
    const route = method === 'PUT' ? '/api/mode' : '/api/recording';
    const body = method === 'PUT' ? modeBody : method === 'POST' ? { enabled: false } : undefined;
    for (const origin of ['https://evil.example', 'null', `http://localhost:${lab.port + 1}`]) {
      const response = await lab.request(method, route, { body, headers: { origin } });
      expectFailure(response, 'lab_origin_rejected');
    }
  });

  it('accepts the lab’s own origins and the default dev-server origins', async () => {
    const lab = await fx.lab();
    for (const origin of [
      `http://localhost:${lab.port}`,
      `http://127.0.0.1:${lab.port}`,
      `http://[::1]:${lab.port}`,
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ]) {
      expect((await send(lab, { origin })).status, origin).toBe(200);
    }
  });

  it('trusts only the configured dev origins', async () => {
    const lab = await fx.lab({ config: { devOrigins: ['http://localhost:4000'] } });
    expect((await send(lab, { origin: 'http://localhost:4000' })).status).toBe(200);
    expectFailure(await send(lab, { origin: 'http://localhost:5173' }), 'lab_origin_rejected');
  });

  it('falls back to Sec-Fetch-Site when there is no Origin', async () => {
    const lab = await fx.lab();
    for (const site of ['cross-site', 'same-site']) {
      expectFailure(await send(lab, { 'sec-fetch-site': site }), 'lab_origin_rejected');
    }
    for (const site of ['same-origin', 'none', undefined]) {
      expect((await send(lab, { 'sec-fetch-site': site })).status, String(site)).toBe(200);
    }
  });

  it('lets a trusted Origin through even when Sec-Fetch-Site says same-site (the dev server proxy)', async () => {
    const lab = await fx.lab();
    const response = await send(lab, {
      origin: 'http://localhost:5173',
      'sec-fetch-site': 'same-site',
    });
    expect(response.status).toBe(200);
  });

  it('checks the origin before the token', async () => {
    const lab = await fx.lab();
    const response = await lab.put('/api/mode', modeBody, {
      token: null,
      headers: { origin: 'https://evil.example' },
    });
    expectFailure(response, 'lab_origin_rejected');
  });

  it('does not apply the origin rule to read-only requests', async () => {
    const lab = await fx.lab();
    const response = await lab.get('/api/content/scenarios', {
      headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
    });
    expect(response.status).toBe(200);
  });
});

describe('session token', () => {
  const protectedRoutes: [string, string, unknown][] = [
    [
      'PUT',
      '/api/connection',
      { endpoint: 'https://x.services.ai.azure.com', deployment: 'd', auth: { kind: 'entra' } },
    ],
    ['DELETE', '/api/connection', undefined],
    ['POST', '/api/connection/test', undefined],
    ['POST', '/api/decide', undefined],
    ['PUT', '/api/mode', modeBody],
    ['POST', '/api/recording', { enabled: false }],
    ['DELETE', '/api/recording', undefined],
    ['GET', '/api/content/scenarios', undefined],
    ['GET', '/api/content/datasets', undefined],
    ['GET', '/api/content/datasets/orders-demo', undefined],
    ['GET', '/api/does-not-exist', undefined],
  ];

  it('is required on every API route except the health check and the session bootstrap', async () => {
    const lab = await fx.lab();
    for (const [method, route, body] of protectedRoutes) {
      const label = `${method} ${route}`;
      for (const token of [null, '', 'wrong', `${lab.token.slice(0, -1)}x`, `${lab.token}x`]) {
        const response = await lab.request(method, route, { body, token });
        expect(failureOf(response).code, `${label} with ${JSON.stringify(token)}`).toBe(
          'lab_session_invalid',
        );
        expect(response.status, label).toBe(401);
      }
      const accepted = await lab.request(method, route, { body });
      expect(accepted.status, label).not.toBe(401);
    }
  });

  it('is not needed for the health check or the session bootstrap', async () => {
    const lab = await fx.lab();
    expect((await lab.get('/api/health', { token: null })).status).toBe(200);
    expect((await lab.get('/api/session', { token: null })).status).toBe(200);
  });

  it('is random per launch, 32 URL-safe characters, and handed out by /api/session', async () => {
    const first = await fx.lab();
    const second = await fx.lab();
    const info = (await first.get('/api/session', { token: null })).json as SessionInfo;
    expect(info.token).toBe(first.token);
    expect(info.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(second.token).not.toBe(first.token);
    expectFailure(
      await second.get('/api/content/scenarios', { token: first.token }),
      'lab_session_invalid',
    );
  });

  it('can be fixed by the host application for tests', async () => {
    const lab = await fx.lab({ deps: { sessionToken: 'fixed-test-token' } });
    expect(lab.token).toBe('fixed-test-token');
    expect((await lab.get('/api/content/scenarios')).status).toBe(200);
  });
});

describe('GET /api/session', () => {
  it('refuses a page from another site and never reveals the token to it', async () => {
    const lab = await fx.lab();
    for (const site of ['cross-site', 'same-site']) {
      const response = await lab.get('/api/session', {
        token: null,
        headers: { 'sec-fetch-site': site },
      });
      expectFailure(response, 'lab_origin_rejected');
      expect(response.text).not.toContain(lab.token);
    }
    const foreign = await lab.get('/api/session', {
      token: null,
      headers: { origin: 'https://evil.example' },
    });
    expectFailure(foreign, 'lab_origin_rejected');
    expect(foreign.text).not.toContain(lab.token);
  });

  it('answers the lab’s own pages, navigations and tools without Fetch metadata', async () => {
    const lab = await fx.lab();
    for (const headers of [
      { 'sec-fetch-site': 'same-origin' },
      { 'sec-fetch-site': 'none' },
      {},
      { origin: `http://localhost:${lab.port}`, 'sec-fetch-site': 'same-origin' },
      { origin: 'http://localhost:5173' },
    ]) {
      const response = await lab.get('/api/session', { token: null, headers });
      expect(response.status, JSON.stringify(headers)).toBe(200);
    }
  });

  it('does not restrict the health check by Fetch metadata', async () => {
    const lab = await fx.lab();
    const response = await lab.get('/api/health', {
      token: null,
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(response.status).toBe(200);
  });
});

describe('CORS and response headers', () => {
  it('never sends a CORS header, and answers a preflight with a plain 404', async () => {
    const lab = await fx.lab();
    const preflight = await lab.request('OPTIONS', '/api/decide', {
      token: null,
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-lab-token',
      },
    });
    expectFailure(preflight, 'not_found');

    const responses = [
      preflight,
      await lab.request('OPTIONS', '/', { token: null }),
      await lab.get('/api/health', { headers: { origin: 'https://evil.example' } }),
      await lab.get('/api/session'),
      await lab.get('/api/content/scenarios', { token: null }),
      await lab.get('/', { headers: { host: 'evil.example', origin: 'https://evil.example' } }),
    ];
    for (const response of responses) {
      const cors = Object.keys(response.headers).filter((name) =>
        name.startsWith('access-control-'),
      );
      expect(cors).toEqual([]);
    }
  });

  it('adds the protective headers to every response, including rejections', async () => {
    const lab = await fx.lab();
    const api = [
      await lab.get('/api/health'),
      await lab.get('/api/session'),
      await lab.get('/api/nope'),
      await lab.get('/api/nope', { token: null }),
      await lab.get('/api/health', { headers: { host: 'evil.example' } }),
      await lab.put('/api/mode', modeBody, { headers: { origin: 'https://evil.example' } }),
    ];
    for (const response of api) {
      expect(response.headers['cache-control'], response.text).toBe('no-store');
    }
    const outside = [
      await lab.get('/missing.js'),
      await lab.get('/', { headers: { host: 'evil.example' } }),
    ];
    for (const response of [...api, ...outside]) {
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['referrer-policy']).toBe('no-referrer');
      expect(response.headers['x-frame-options']).toBe('DENY');
      expect(response.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(response.headers['x-powered-by']).toBeUndefined();
    }
  });

  it('gives HTML responses the content security policy', async () => {
    const lab = await fx.lab();
    const page = await lab.get('/');
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.headers['content-security-policy']).toBe(HTML_CSP);
    expect(HTML_CSP).toBe(
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "form-action 'self'",
      ].join('; '),
    );
  });
});

describe('request bodies', () => {
  it('refuses a body larger than the limit with payload_too_large', async () => {
    const lab = await fx.lab();
    const rawBody = Buffer.alloc(LAB_LIMITS.maxBodyBytes + 1024, 0x20);
    expectFailure(await lab.post('/api/decide', undefined, { rawBody }), 'payload_too_large');
    expect((await lab.get('/api/health')).status).toBe(200);
  });

  it('reports malformed JSON as one json.syntax issue without echoing the text', async () => {
    const lab = await fx.lab();
    const response = await lab.post('/api/decide', undefined, {
      rawBody: '{"state": "do-not-echo-this", ',
    });
    const error = expectFailure(response, 'invalid_request');
    expect(error.issues?.map((issue) => issue.code)).toEqual(['json.syntax']);
    expect(response.text).not.toContain('do-not-echo-this');
  });

  it('reports a missing or non-object body as body.not_object', async () => {
    const lab = await fx.lab();
    for (const response of [
      await lab.request('PUT', '/api/mode'),
      await lab.put('/api/mode', [1, 2]),
      await lab.post('/api/decide', []),
    ]) {
      const error = expectFailure(response, 'invalid_request');
      expect(error.issues?.map((issue) => issue.code)).toEqual(['body.not_object']);
    }
  });
});

describe('unknown routes and unexpected errors', () => {
  it('answers an unknown API route with a JSON 404, never HTML', async () => {
    const lab = await fx.lab();
    for (const [method, route] of [
      ['GET', '/api/nope'],
      ['POST', '/api/nope/deeper'],
      ['GET', '/api/decide'],
      ['DELETE', '/api/session'],
    ] as const) {
      const response = await lab.request(method, route);
      expectFailure(response, 'not_found');
      expect(response.headers['content-type']).toContain('application/json');
    }
  });

  it('converts an unexpected error into `internal` without its message or a stack', async () => {
    const lines: string[] = [];
    const app = express();
    app.get('/boom', () => {
      throw new Error('connection string Password=hunter2');
    });
    app.use(errorHandler(capturingLogger(lines)));
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    try {
      const { port } = server.address() as AddressInfo;
      const response = await rawRequest(port, 'GET', '/boom');
      const error = expectFailure(response, 'internal');
      expect(response.text).not.toContain('hunter2');
      expect(response.text).not.toMatch(/\bat .*:\d+:\d+/);
      expect(Object.keys(error).sort()).toEqual(['code', 'hint', 'message']);
      expect(lines.some((line) => line.startsWith('ERROR'))).toBe(true);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
