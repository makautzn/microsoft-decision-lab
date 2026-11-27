import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { expectFailure, labFixture, type LabResponse, type TestLab } from './helpers';

const fx = labFixture();

const INDEX_HTML =
  '<!doctype html><html lang="en"><head><title>Lab test page</title></head><body><div id="root"></div></body></html>';

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

const SECRET = 'TOP-SECRET-OUTSIDE-THE-WEB-FOLDER';

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

/** A tiny web build, plus a secret one folder above it for the traversal tests. */
function buildWeb(lab: TestLab): void {
  write(path.join(lab.webDir, 'index.html'), INDEX_HTML);
  write(path.join(lab.webDir, 'assets', 'app-abc123.js'), 'console.log("lab");');
  write(path.join(lab.webDir, 'assets', 'app-abc123.css'), 'body{margin:0}');
  write(path.join(lab.webDir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  write(path.join(lab.webDir, '.hidden'), 'a dotfile');
  write(path.join(lab.scratch, 'secret.txt'), SECRET);
}

/** Static files need no session token, as in a browser's first page load. */
const page = (lab: TestLab, urlPath: string, method = 'GET'): Promise<LabResponse> =>
  lab.request(method, urlPath, { token: null });

const header = (response: LabResponse, name: string): string | undefined => {
  const value = response.headers[name];
  return Array.isArray(value) ? value.join(', ') : value;
};

describe('the web app', () => {
  it('serves index.html with the content security policy and no caching', async () => {
    const lab = await fx.lab();
    buildWeb(lab);

    for (const urlPath of ['/', '/index.html']) {
      const response = await page(lab, urlPath);

      expect(response.status).toBe(200);
      expect(response.text).toBe(INDEX_HTML);
      expect(header(response, 'content-type')).toMatch(/^text\/html/);
      expect(header(response, 'content-security-policy')).toBe(CSP);
      expect(header(response, 'cache-control')).toBe('no-cache');
    }
  });

  it('caches files under /assets/ for good, and other files not at all', async () => {
    const lab = await fx.lab();
    buildWeb(lab);

    const script = await page(lab, '/assets/app-abc123.js');
    expect(script.status).toBe(200);
    expect(script.text).toBe('console.log("lab");');
    expect(header(script, 'content-type')).toMatch(/javascript/);
    expect(header(script, 'cache-control')).toBe('public, max-age=31536000, immutable');
    expect(header(script, 'content-security-policy')).toBeUndefined();

    const style = await page(lab, '/assets/app-abc123.css');
    expect(header(style, 'content-type')).toMatch(/^text\/css/);
    expect(header(style, 'cache-control')).toBe('public, max-age=31536000, immutable');

    const icon = await page(lab, '/favicon.svg');
    expect(icon.status).toBe(200);
    expect(header(icon, 'cache-control')).toBe('no-cache');
  });

  it('falls back to index.html for app routes, so a reload on a deep link works', async () => {
    const lab = await fx.lab();
    buildWeb(lab);

    for (const urlPath of [
      '/scenarios',
      '/scenarios/f1-order-screening',
      '/datasets/orders-demo/run',
      '/api-docs',
    ]) {
      const response = await page(lab, urlPath);

      expect(response.status).toBe(200);
      expect(response.text).toBe(INDEX_HTML);
      expect(header(response, 'content-security-policy')).toBe(CSP);
      expect(header(response, 'cache-control')).toBe('no-cache');
    }
  });

  it('answers HEAD like GET, without a body', async () => {
    const lab = await fx.lab();
    buildWeb(lab);

    for (const urlPath of ['/', '/scenarios']) {
      const response = await page(lab, urlPath, 'HEAD');

      expect(response.status).toBe(200);
      expect(response.text).toBe('');
      expect(header(response, 'content-security-policy')).toBe(CSP);
    }
  });

  it('answers not_found as JSON, not as the app, for a file that does not exist', async () => {
    const lab = await fx.lab();
    buildWeb(lab);

    for (const urlPath of ['/assets/missing.js', '/missing.png', '/robots.txt']) {
      const response = await page(lab, urlPath);

      expectFailure(response, 'not_found');
      expect(header(response, 'content-type')).toMatch(/^application\/json/);
    }
  });

  it('does not serve the app for other methods', async () => {
    const lab = await fx.lab();
    buildWeb(lab);

    for (const method of ['POST', 'PUT', 'DELETE']) {
      const response = await lab.request(method, '/', { token: null, body: {} });

      expectFailure(response, 'not_found');
    }
    expectFailure(await page(lab, '/', 'OPTIONS'), 'not_found');
  });

  it('does not serve dotfiles', async () => {
    const lab = await fx.lab();
    buildWeb(lab);

    const response = await page(lab, '/.hidden');

    expectFailure(response, 'not_found');
    expect(response.text).not.toContain('a dotfile');
  });

  it.each([
    ['a plain parent folder', '/../secret.txt'],
    ['an encoded slash', '/..%2Fsecret.txt'],
    ['encoded dots', '/%2e%2e/secret.txt'],
    ['an encoded backslash', '/..%5Csecret.txt'],
    ['a deeper path', '/assets/../../secret.txt'],
    ['an encoded deeper path', '/assets/..%2F..%2Fsecret.txt'],
    ['a double encoded slash', '/..%252Fsecret.txt'],
    ['a null byte', '/index.html%00.txt'],
  ])('does not serve a file outside the web folder (%s)', async (_label, urlPath) => {
    const lab = await fx.lab();
    buildWeb(lab);

    const response = await page(lab, urlPath);

    expect(response.text).not.toContain(SECRET);
    expect([200, 400, 403, 404]).toContain(response.status);
    if (response.status === 200) expect(response.text).toBe(INDEX_HTML);
  });

  it('puts the security headers on everything it serves, and never CORS headers', async () => {
    const lab = await fx.lab();
    buildWeb(lab);

    for (const urlPath of ['/', '/scenarios', '/assets/app-abc123.js', '/missing.png']) {
      const response = await page(lab, urlPath);

      expect(header(response, 'x-content-type-options')).toBe('nosniff');
      expect(header(response, 'referrer-policy')).toBe('no-referrer');
      expect(header(response, 'x-frame-options')).toBe('DENY');
      expect(header(response, 'cross-origin-resource-policy')).toBe('same-origin');
      expect(header(response, 'x-powered-by')).toBeUndefined();
      expect(Object.keys(response.headers).some((name) => name.startsWith('access-control-'))).toBe(
        false,
      );
    }
  });

  it('refuses a request that is not addressed to the local lab, files included', async () => {
    const lab = await fx.lab();
    buildWeb(lab);

    for (const urlPath of ['/', '/assets/app-abc123.js', '/scenarios']) {
      const response = await lab.request('GET', urlPath, {
        token: null,
        headers: { host: 'evil.example:8787' },
      });

      const error = expectFailure(response, 'lab_host_rejected');
      expect(error.message).not.toContain('Lab test page');
      expect(response.text).not.toContain('console.log');
    }
  });

  it('uses the build as soon as it exists, without a restart', async () => {
    const lab = await fx.lab();
    const before = await page(lab, '/');
    expect(before.text).not.toBe(INDEX_HTML);

    buildWeb(lab);

    expect((await page(lab, '/')).text).toBe(INDEX_HTML);
  });
});

describe('without a web build', () => {
  it('explains how to start the app, at /', async () => {
    const lab = await fx.lab();

    const response = await page(lab, '/');

    expect(response.status).toBe(200);
    expect(header(response, 'content-type')).toMatch(/^text\/html/);
    expect(header(response, 'content-security-policy')).toBe(CSP);
    expect(response.text).toContain('npm run dev');
    expect(response.text).toContain('npm run build');
    expect(response.text).toContain('npm start');
  });

  it('answers not_found elsewhere, also when the web folder exists but holds no index.html', async () => {
    const lab = await fx.lab();
    fs.mkdirSync(lab.webDir);

    expectFailure(await page(lab, '/scenarios'), 'not_found');
    expectFailure(await page(lab, '/assets/app.js'), 'not_found');
    expect((await page(lab, '/')).text).toContain('npm run dev');
  });
});

describe('/api when the app is being served', () => {
  it('answers an unknown API path with a JSON not_found, never the app', async () => {
    const lab = await fx.lab();
    buildWeb(lab);

    for (const urlPath of ['/api/nope', '/api/content/nope', '/api/', '/api']) {
      const response = await lab.get(urlPath);

      expectFailure(response, 'not_found');
      expect(header(response, 'content-type')).toMatch(/^application\/json/);
      expect(header(response, 'cache-control')).toBe('no-store');
      expect(response.text).not.toContain('Lab test page');
    }
  });

  it('still asks for the session token on an unknown API path', async () => {
    const lab = await fx.lab();
    buildWeb(lab);

    for (const urlPath of ['/api/nope', '/api']) {
      expectFailure(await lab.get(urlPath, { token: null }), 'lab_session_invalid');
    }
  });

  it('keeps health and the session reachable next to the app', async () => {
    const lab = await fx.lab();
    buildWeb(lab);

    const health = await page(lab, '/api/health');
    const session = await page(lab, '/api/session');

    expect(health.json).toEqual({ ok: true, name: 'Microsoft Decision Lab' });
    expect((session.json as { token: string }).token).toBe(lab.token);
    expect(header(health, 'cache-control')).toBe('no-store');
  });
});
