import { describe, expect, it } from 'vitest';
import { API_ROUTES, SESSION_TOKEN_HEADER, labError, type SessionInfo } from '@shared/index';
import { LabClient } from '../../web/src/api/client';

interface Seen {
  method: string;
  url: string;
  token: string | undefined;
  body: unknown;
}

type Reply = { status?: number; json?: unknown; text?: string } | 'throw' | 'abort';

function harness(replies: (seen: Seen, count: number) => Reply) {
  const seen: Seen[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const entry: Seen = {
      method: init?.method ?? 'GET',
      url: String(input),
      token: headers.get(SESSION_TOKEN_HEADER) ?? undefined,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    };
    seen.push(entry);
    const reply = replies(entry, seen.length);
    if (reply === 'throw') throw new TypeError('Failed to fetch');
    if (reply === 'abort') throw new DOMException('Aborted', 'AbortError');
    const body = reply.text ?? (reply.json === undefined ? '' : JSON.stringify(reply.json));
    return new Response(body, { status: reply.status ?? 200 });
  }) as typeof fetch;
  return { seen, fetchImpl };
}

const session = (token: string): SessionInfo => ({ token }) as SessionInfo;

describe('LabClient', () => {
  it('loads the session first and sends its token on every other call', async () => {
    const { seen, fetchImpl } = harness((request) =>
      request.url === API_ROUTES.session ? { json: session('t1') } : { json: { ok: true } },
    );
    const client = new LabClient({ fetchImpl });

    const result = await client.setMode('recorded');

    expect(result.ok).toBe(true);
    expect(seen.map((entry) => [entry.method, entry.url, entry.token])).toEqual([
      ['GET', API_ROUTES.session, undefined],
      ['PUT', API_ROUTES.mode, 't1'],
    ]);
    expect(seen[1]?.body).toEqual({ mode: 'recorded' });
  });

  it('reloads the token once when the server was restarted, then retries the call', async () => {
    let sessions = 0;
    const { seen, fetchImpl } = harness((request) => {
      if (request.url === API_ROUTES.session) return { json: session(`t${++sessions}`) };
      return request.token === 't2'
        ? { json: { ok: true } }
        : {
            status: 401,
            json: { ok: false, error: labError('lab_session_invalid', 'Stale token.') },
          };
    });
    const reloaded: string[] = [];
    const client = new LabClient({ fetchImpl, onSession: (info) => reloaded.push(info.token) });

    const result = await client.setRecording(true);

    expect(result.ok).toBe(true);
    expect(reloaded).toEqual(['t1', 't2']);
    expect(
      seen.filter((entry) => entry.url === API_ROUTES.recording).map((entry) => entry.token),
    ).toEqual(['t1', 't2']);
  });

  it('gives up after one reload instead of looping', async () => {
    const { seen, fetchImpl } = harness((request) =>
      request.url === API_ROUTES.session
        ? { json: session('t') }
        : {
            status: 401,
            json: { ok: false, error: labError('lab_session_invalid', 'Stale token.') },
          },
    );

    const result = await new LabClient({ fetchImpl }).clearConnection();

    expect(result).toMatchObject({ ok: false, error: { code: 'lab_session_invalid' } });
    expect(seen).toHaveLength(4);
  });

  it('shares one request between concurrent session loads', async () => {
    const { seen, fetchImpl } = harness(() => ({ json: session('t') }));
    const client = new LabClient({ fetchImpl });

    await Promise.all([client.refreshSession(), client.refreshSession()]);

    expect(seen).toHaveLength(1);
  });

  it('returns the structured error the server sent', async () => {
    const error = labError('forbidden', 'No access.', { hint: 'Assign the role.', status: 403 });
    const { fetchImpl } = harness((request) =>
      request.url === API_ROUTES.session
        ? { json: session('t') }
        : { status: 403, json: { ok: false, error } },
    );

    const result = await new LabClient({ fetchImpl }).testConnection();

    expect(result).toEqual({ ok: false, error });
  });

  it('turns transport problems into lab errors', async () => {
    const down = await new LabClient({
      fetchImpl: harness(() => 'throw').fetchImpl,
    }).refreshSession();
    expect(down).toMatchObject({ ok: false, error: { code: 'network' } });

    const aborted = await new LabClient({
      fetchImpl: harness(() => 'abort').fetchImpl,
    }).refreshSession();
    expect(aborted).toMatchObject({ ok: false, error: { code: 'cancelled' } });

    const html = await new LabClient({
      fetchImpl: harness((request) =>
        request.url === API_ROUTES.session
          ? { json: session('t') }
          : { status: 502, text: '<html>Bad gateway</html>' },
      ).fetchImpl,
    }).datasets();
    expect(html).toMatchObject({ ok: false, error: { code: 'internal', status: 502 } });
  });

  it('rejects a decide reply that is not an answer', async () => {
    const { fetchImpl } = harness((request) =>
      request.url === API_ROUTES.session ? { json: session('t') } : { json: { ok: true } },
    );

    const result = await new LabClient({ fetchImpl }).decide({ state: 'x', questions: {} });

    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_response' } });
  });

  it('encodes dataset ids in the path', async () => {
    const { seen, fetchImpl } = harness((request) =>
      request.url === API_ROUTES.session ? { json: session('t') } : { json: {} },
    );

    await new LabClient({ fetchImpl }).dataset('a/b c');

    expect(seen.at(-1)?.url).toBe(`${API_ROUTES.datasets}/a%2Fb%20c`);
  });
});
