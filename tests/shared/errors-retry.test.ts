import { describe, expect, it } from 'vitest';
import {
  LAB_ERROR_CODES,
  backoffDelayMs,
  extractUpstreamMessage,
  fromUpstreamResponse,
  httpStatusForCode,
  isLabError,
  isRetryableFailure,
  labError,
  parseRetryAfter,
  parseUnprocessableDetail,
  pickRequestId,
  retryAfterFromHeaders,
  truncate,
} from '@shared/index';

const headers = (values: Record<string, string>) => ({
  get: (name: string) => values[name.toLowerCase()] ?? null,
});

describe('fromUpstreamResponse', () => {
  it.each([
    [400, 'bad_request'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [422, 'unprocessable'],
    [429, 'rate_limited'],
    [500, 'upstream_error'],
    [502, 'upstream_error'],
    [503, 'upstream_error'],
  ])('maps %i to %s and keeps the status and a hint', (status, code) => {
    const error = fromUpstreamResponse(status, '');
    expect(error.code).toBe(code);
    expect(error.status).toBe(status);
    expect(error.hint).toBeTruthy();
    expect(error.message).toContain(String(status));
  });

  it('turns a FastAPI detail array into field-level issues', () => {
    const body = JSON.stringify({
      detail: [{ type: 'missing', loc: ['body', 'questions', 'q', 'type'], msg: 'Field required' }],
    });
    const error = fromUpstreamResponse(422, body);
    expect(error.issues).toEqual([
      {
        severity: 'error',
        code: 'upstream.missing',
        path: 'questions.q.type',
        message: 'Field required',
      },
    ]);
    expect(error.detail).toBe('questions.q.type: Field required');
  });

  it('keeps a body segment that is not the first location part', () => {
    const issues = parseUnprocessableDetail({
      detail: [{ type: 'x', loc: ['questions', 'body'], msg: 'm' }],
    });
    expect(issues[0]?.path).toBe('questions.body');
  });

  it('reads a plain string detail', () => {
    const error = fromUpstreamResponse(422, JSON.stringify({ detail: 'Deployment not found' }));
    expect(error.issues).toEqual([
      { severity: 'error', code: 'upstream.detail', path: '', message: 'Deployment not found' },
    ]);
    expect(error.detail).toBe('Deployment not found');
  });

  it('reads Azure style error details', () => {
    const body = {
      error: {
        code: 'InvalidRequest',
        message: 'Bad request',
        details: [{ code: 'InvalidType', target: 'questions.q', message: 'Unknown type' }],
      },
    };
    const error = fromUpstreamResponse(400, JSON.stringify(body));
    expect(error.issues).toEqual([
      {
        severity: 'error',
        code: 'upstream.InvalidType',
        path: 'questions.q',
        message: 'Unknown type',
      },
    ]);
    expect(error.detail).toBe('Bad request');
  });

  it('only parses issues for 400 and 422', () => {
    const body = JSON.stringify({ detail: [{ type: 'x', loc: ['a'], msg: 'm' }] });
    expect(fromUpstreamResponse(500, body).issues).toBeUndefined();
  });

  it('shows a non-JSON body as the detail', () => {
    expect(fromUpstreamResponse(502, '<html>Bad gateway</html>').detail).toBe(
      '<html>Bad gateway</html>',
    );
  });

  it('has no detail for an empty body', () => {
    expect(fromUpstreamResponse(500, '').detail).toBeUndefined();
  });

  it('caps the detail at 1000 characters', () => {
    const error = fromUpstreamResponse(502, 'x'.repeat(5000));
    expect(error.detail).toHaveLength(1000);
    expect(error.detail?.endsWith('…')).toBe(true);
  });

  it('reads retry-after, and prefers retry-after-ms', () => {
    expect(fromUpstreamResponse(429, '{}', headers({ 'retry-after': '3' })).retryAfterMs).toBe(
      3000,
    );
    expect(
      fromUpstreamResponse(429, '{}', headers({ 'retry-after': '3', 'retry-after-ms': '1500' }))
        .retryAfterMs,
    ).toBe(1500);
    expect(fromUpstreamResponse(429, '{}').retryAfterMs).toBeUndefined();
  });

  it('keeps the request id for support requests', () => {
    expect(fromUpstreamResponse(500, '', headers({ 'x-request-id': 'abc-123' })).requestId).toBe(
      'abc-123',
    );
  });
});

describe('extractUpstreamMessage', () => {
  it.each([
    ['a string', 'Plain text ', 'Plain text'],
    ['error.message', { error: { message: 'Nested' } }, 'Nested'],
    ['an error string', { error: 'Short' }, 'Short'],
    ['message', { message: 'Top level' }, 'Top level'],
    ['a string detail', { detail: 'Detail text' }, 'Detail text'],
  ])('reads %s', (_label, body, expected) => {
    expect(extractUpstreamMessage(body)).toBe(expected);
  });

  it('returns nothing for shapes it does not know', () => {
    expect(extractUpstreamMessage({ foo: 1 })).toBeUndefined();
    expect(extractUpstreamMessage('  ')).toBeUndefined();
    expect(extractUpstreamMessage(42)).toBeUndefined();
  });
});

describe('pickRequestId', () => {
  it('uses the first header that is present, in a fixed order', () => {
    expect(pickRequestId(headers({ 'apim-request-id': 'apim', 'x-ms-request-id': 'ms' }))).toBe(
      'apim',
    );
    expect(pickRequestId(headers({ 'x-request-id': 'first', 'apim-request-id': 'apim' }))).toBe(
      'first',
    );
    expect(pickRequestId(headers({}))).toBeUndefined();
    expect(pickRequestId(undefined)).toBeUndefined();
  });

  it('truncates an unreasonably long id', () => {
    expect(pickRequestId(headers({ 'x-request-id': 'a'.repeat(500) }))).toHaveLength(128);
  });
});

describe('lab error helpers', () => {
  it('labError keeps the optional parts', () => {
    expect(labError('timeout', 'Too slow', { attempts: 3, hint: 'Try later' })).toEqual({
      code: 'timeout',
      message: 'Too slow',
      attempts: 3,
      hint: 'Try later',
    });
  });

  it('isLabError accepts only known codes with a message', () => {
    expect(isLabError(labError('network', 'Down'))).toBe(true);
    expect(isLabError({ code: 'made_up', message: 'x' })).toBe(false);
    expect(isLabError({ code: 'network' })).toBe(false);
    expect(isLabError(null)).toBe(false);
    expect(isLabError('network')).toBe(false);
  });

  it('truncate adds an ellipsis only when it cuts', () => {
    expect(truncate('abcde', 5)).toBe('abcde');
    expect(truncate('abcdef', 5)).toBe('abcd…');
  });

  it('has unique error codes', () => {
    expect(new Set(LAB_ERROR_CODES).size).toBe(LAB_ERROR_CODES.length);
  });

  it('maps every code to an HTTP error status, and mirrors the service for the codes it relays', () => {
    for (const code of LAB_ERROR_CODES) {
      const status = httpStatusForCode(code);
      expect(Number.isInteger(status) && status >= 400 && status <= 599, code).toBe(true);
    }
    expect(httpStatusForCode('bad_request')).toBe(400);
    expect(httpStatusForCode('unauthorized')).toBe(401);
    expect(httpStatusForCode('forbidden')).toBe(403);
    expect(httpStatusForCode('not_found')).toBe(404);
    expect(httpStatusForCode('unprocessable')).toBe(422);
    expect(httpStatusForCode('rate_limited')).toBe(429);
    expect(httpStatusForCode('timeout')).toBe(504);
    expect(httpStatusForCode('payload_too_large')).toBe(413);
  });
});

describe('parseRetryAfter', () => {
  it('reads seconds, including decimals and padding', () => {
    expect(parseRetryAfter('2')).toBe(2000);
    expect(parseRetryAfter('1.5')).toBe(1500);
    expect(parseRetryAfter(' 7 ')).toBe(7000);
    expect(parseRetryAfter('0')).toBe(0);
  });

  it('reads an HTTP date relative to now and never goes negative', () => {
    const now = Date.parse('Wed, 21 Oct 2015 07:28:00 GMT');
    expect(parseRetryAfter('Wed, 21 Oct 2015 07:28:10 GMT', now)).toBe(10_000);
    expect(parseRetryAfter('Wed, 21 Oct 2015 07:27:00 GMT', now)).toBe(0);
  });

  it('ignores values it cannot read', () => {
    for (const value of ['', '  ', 'soon', null, undefined])
      expect(parseRetryAfter(value)).toBeUndefined();
  });

  it('retryAfterFromHeaders handles missing headers', () => {
    expect(retryAfterFromHeaders(undefined)).toBeUndefined();
    expect(retryAfterFromHeaders(headers({}))).toBeUndefined();
    expect(retryAfterFromHeaders(headers({ 'retry-after-ms': 'abc', 'retry-after': '2' }))).toBe(
      2000,
    );
  });
});

describe('backoffDelayMs', () => {
  const low = () => 0;
  const high = () => 1;

  it('doubles the ceiling per attempt and jitters between half and all of it', () => {
    expect(backoffDelayMs(1, { random: low })).toBe(250);
    expect(backoffDelayMs(1, { random: high })).toBe(500);
    expect(backoffDelayMs(2, { random: high })).toBe(1000);
    expect(backoffDelayMs(3, { random: high })).toBe(2000);
    expect(backoffDelayMs(3, { random: () => 0.5 })).toBe(1500);
  });

  it('never exceeds the maximum', () => {
    expect(backoffDelayMs(10, { random: high })).toBe(15_000);
    expect(backoffDelayMs(10, { random: low })).toBe(7500);
    expect(backoffDelayMs(10, { random: high, maxMs: 2000 })).toBe(2000);
  });

  it('treats attempt zero like the first attempt', () => {
    expect(backoffDelayMs(0, { random: high })).toBe(500);
  });

  it('waits at least as long as the service asked, up to a cap', () => {
    expect(backoffDelayMs(1, { random: low, retryAfterMs: 4000 })).toBe(4000);
    expect(backoffDelayMs(1, { random: low, retryAfterMs: 120_000 })).toBe(30_000);
    expect(backoffDelayMs(1, { random: low, retryAfterMs: 120_000, maxRetryAfterMs: 5000 })).toBe(
      5000,
    );
  });

  it('keeps its own delay when that is longer than what the service asked', () => {
    expect(backoffDelayMs(5, { random: high, retryAfterMs: 100 })).toBe(8000);
  });
});

describe('isRetryableFailure', () => {
  it('retries transient failures', () => {
    for (const code of ['network', 'timeout', 'rate_limited'])
      expect(isRetryableFailure({ code }), code).toBe(true);
    for (const status of [408, 429, 502, 503, 504])
      expect(isRetryableFailure({ status }), String(status)).toBe(true);
  });

  it('does not retry rejections or a plain 500', () => {
    for (const status of [400, 401, 403, 404, 422, 500])
      expect(isRetryableFailure({ status }), String(status)).toBe(false);
    expect(isRetryableFailure({ code: 'forbidden', status: 403 })).toBe(false);
    expect(isRetryableFailure({})).toBe(false);
  });
});
