import { describe, expect, it, vi } from 'vitest';
import { LAB_LIMITS, LAB_VERSION, type LabErrorCode, type ValidationIssue } from '@shared/index';
import { GIF_BYTES, makeJpegHeader, makePng, toBase64 } from '../helpers/images';
import type { MockDecision } from '../mock/decision-mock';
import { expectFailure, labFixture, sampleRequest, successOf } from './helpers';

const fx = labFixture();
const DECIDE = '/api/decide';

interface WireBody {
  model: string;
  state: unknown;
  questions: Record<string, Record<string, unknown>>;
  assets?: Record<string, { type: string; format: string; data_base64: string }>;
}

const sentBody = (mock: MockDecision, index = 0): WireBody => mock.calls[index]!.body as WireBody;

const hasIssue = (issues: ValidationIssue[] | undefined, code: string, path?: string): boolean =>
  (issues ?? []).some(
    (issue) => issue.code === code && (path === undefined || issue.path === path),
  );

const noul = { type: 'noul', instructions: 'Is it risky?' };
const png = (side: number): string => toBase64(makePng(side, side));
const image = (data: string, format: 'png' | 'jpeg' = 'png') => ({
  type: 'image',
  format,
  data_base64: data,
});

describe('POST /api/decide: answers', () => {
  it('returns each question type in the result shape the lab expects', async () => {
    const { lab, mock } = await fx.connected();
    mock.answer('risky', 0.42);
    mock.answer('action', {
      type: 'choice',
      choice: 'review',
      probabilities: { ship: 0.2, review: 0.7, cancel: 0.1 },
    });
    mock.answer('severity', {
      type: 'score',
      score: 1.4,
      legend: { '0': 'None', '1': 'Low', '2': 'Medium', '3': 'High' },
      probabilities: { '0': 0.1, '1': 0.5, '2': 0.3, '3': 0.1 },
    });

    const body = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(body.ok).toBe(true);
    expect(body.source).toBe('live');
    expect(body.result.answers).toEqual({
      risky: { type: 'noul', probability: 0.42 },
      action: {
        type: 'choice',
        choice: 'review',
        confidence: 0.7,
        probabilities: { ship: 0.2, review: 0.7, cancel: 0.1 },
      },
      severity: {
        type: 'score',
        score: 1.4,
        confidence: null,
        levels: [
          { index: 0, label: 'None', probability: 0.1 },
          { index: 1, label: 'Low', probability: 0.5 },
          { index: 2, label: 'Medium', probability: 0.3 },
          { index: 3, label: 'High', probability: 0.1 },
        ],
      },
    });
    expect(body.warnings).toEqual([]);
    expect((body.raw as { answers: unknown }).answers).toMatchObject({
      risky: { type: 'noul', noul: 0.42 },
    });
  });

  it('reports the deployment and the response model separately, with usage and timing', async () => {
    const { lab, mock } = await fx.connected({
      deployment: 'prod.eastus-2',
      mock: { deployments: ['prod.eastus-2'], responseModel: 'microsoft-decision-1.1-preview' },
    });

    const body = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(body.model).toEqual({
      deployment: 'prod.eastus-2',
      responseModel: 'microsoft-decision-1.1-preview',
    });
    expect(body.result.model).toBe('microsoft-decision-1.1-preview');
    const tokens = Math.ceil(mock.calls[0]!.rawBody.length / 4);
    expect(body.result.usage).toEqual({
      inputTokens: tokens,
      outputTokens: 0,
      totalTokens: tokens,
    });
    expect(body.timing).toEqual({
      upstreamMs: expect.any(Number),
      totalMs: expect.any(Number),
      attempts: 1,
      queuedMs: 0,
    });
    expect(body.timing.totalMs).toBeGreaterThanOrEqual(body.timing.upstreamMs ?? Infinity);
    expect(body).not.toHaveProperty('recordedAt');
  });

  it('gives identical answers for an identical request', async () => {
    const { lab } = await fx.connected();

    const first = successOf(await lab.post(DECIDE, sampleRequest()));
    const second = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(second.result).toEqual(first.result);
    expect(first.warnings).toEqual([]);
  });

  it('accepts exactly the most questions the lab allows', async () => {
    const { lab, mock } = await fx.connected();
    const questions = Object.fromEntries(
      Array.from({ length: LAB_LIMITS.maxQuestionsPerRequest }, (_, index) => [`q${index}`, noul]),
    );

    const body = successOf(await lab.post(DECIDE, { state: 'x', questions }));

    expect(Object.keys(body.result.answers)).toHaveLength(LAB_LIMITS.maxQuestionsPerRequest);
    expect(mock.calls).toHaveLength(1);
  });

  it('succeeds with warnings when the service leaves out answers or usage', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({
      status: 200,
      body: { model: 'm', answers: { risky: { type: 'noul', noul: 0.5 } } },
    });

    const body = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(Object.keys(body.result.answers)).toEqual(['risky']);
    expect(body.result.usage).toBeNull();
    // No usage, plus no answer for each of the two other questions.
    expect(body.warnings).toHaveLength(3);
  });
});

describe('POST /api/decide: what is sent to the service', () => {
  it('sends the documented request and nothing else', async () => {
    const { lab, mock } = await fx.connected();
    const request = sampleRequest();

    successOf(await lab.post(DECIDE, request));

    expect(mock.calls).toHaveLength(1);
    const call = mock.calls[0]!;
    expect(call.method).toBe('POST');
    expect(call.path).toBe('/providers/microsoft/v1/systemone');
    expect(call.headers['content-type']).toBe('application/json');
    expect(call.headers.accept).toBe('application/json');
    expect(call.headers['user-agent']).toBe(`microsoft-decision-lab/${LAB_VERSION}`);
    expect(call.headers['api-key']).toBe('test-key');
    expect(call.headers).not.toHaveProperty('authorization');
    expect(call.headers).not.toHaveProperty('x-lab-token');
    expect(call.body).toEqual({
      model: 'decision-dev',
      state: request.state,
      questions: request.questions,
    });
  });

  it('keeps meta for labelling and does not send it on', async () => {
    const { lab, mock } = await fx.connected();

    successOf(
      await lab.post(DECIDE, {
        ...sampleRequest(),
        meta: { scenarioId: 'f1-order-screening', label: 'Baseline' },
      }),
    );

    expect(sentBody(mock)).not.toHaveProperty('meta');
  });

  it('ignores a pasted model and renames question to instructions', async () => {
    const { lab, mock } = await fx.connected();

    successOf(
      await lab.post(DECIDE, {
        model: 'something-else',
        state: 'A new order',
        questions: { risky: { type: 'noul', question: 'Is it risky?' } },
      }),
    );

    expect(sentBody(mock)).toEqual({
      model: 'decision-dev',
      state: 'A new order',
      questions: { risky: { type: 'noul', instructions: 'Is it risky?' } },
    });
  });

  it('sends only the images the request refers to', async () => {
    const { lab, mock } = await fx.connected();
    const photo = png(300);

    successOf(
      await lab.post(DECIDE, {
        state: { note: 'Compare with image:photo' },
        questions: { q: noul },
        assets: { photo: image(photo), spare: image(png(310)) },
      }),
    );

    expect(sentBody(mock).assets).toEqual({ photo: image(photo) });
  });

  it('leaves out the assets field when nothing refers to an image', async () => {
    const { lab, mock } = await fx.connected();

    successOf(
      await lab.post(DECIDE, {
        state: 'x',
        questions: { q: noul },
        assets: { spare: image(png(300)) },
      }),
    );

    expect(sentBody(mock)).not.toHaveProperty('assets');
  });

  it('accepts a JPEG', async () => {
    const { lab, mock } = await fx.connected();

    successOf(
      await lab.post(DECIDE, {
        state: 'Look at image:scan',
        questions: { q: noul },
        assets: { scan: image(toBase64(makeJpegHeader(640, 480)), 'jpeg') },
      }),
    );

    expect(Object.keys(sentBody(mock).assets ?? {})).toEqual(['scan']);
  });

  it('lets the service judge an image size the lab only warns about', async () => {
    const { lab, mock } = await fx.connected();

    const response = await lab.post(DECIDE, {
      state: 'Look at image:tiny',
      questions: { q: noul },
      assets: { tiny: image(png(100)) },
    });

    const error = expectFailure(response, 'unprocessable');
    expect(hasIssue(error.issues, 'upstream.value_error', 'assets.tiny.data_base64')).toBe(true);
    expect(mock.calls).toHaveLength(1);
  });

  it('sends `question` instead of `instructions` when that key is configured', async () => {
    const { lab, mock } = await fx.connected({
      lab: { config: { questionKey: 'question' } },
      mock: { questionKey: 'question' },
    });

    successOf(await lab.post(DECIDE, sampleRequest()));

    for (const question of Object.values(sentBody(mock).questions)) {
      expect(question).toHaveProperty('question');
      expect(question).not.toHaveProperty('instructions');
    }
  });

  it('shows the field the service refuses when the configured key is the wrong one', async () => {
    const { lab } = await fx.connected({ mock: { questionKey: 'question' } });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'unprocessable');

    expect(hasIssue(error.issues, 'upstream.extra_forbidden', 'questions.risky.instructions')).toBe(
      true,
    );
  });

  it('reads the question key from DECISION_QUESTION_KEY and reports it in the session', async () => {
    const lab = await fx.lab({ env: { DECISION_QUESTION_KEY: 'question' } });

    const session = (await lab.get('/api/session')).json as { wire: { questionKey: string } };

    expect(session.wire.questionKey).toBe('question');
  });
});

describe('POST /api/decide: request validation', () => {
  const INVALID: [label: string, body: unknown, code: string, path: string][] = [
    ['an empty state', { state: '', questions: { q: noul } }, 'state.empty', 'state'],
    ['no questions', { state: 'x', questions: {} }, 'questions.empty', 'questions'],
    [
      'a noul question with nothing to decide',
      { state: 'x', questions: { q: { type: 'noul' } } },
      'question.noul.empty',
      'questions.q',
    ],
    [
      'a choice question without options',
      { state: 'x', questions: { q: { type: 'choice', instructions: 'Pick', criteria: {} } } },
      'question.choice.no_options',
      'questions.q.criteria',
    ],
    [
      'a score question without levels',
      { state: 'x', questions: { q: { type: 'score', instructions: 'Rate', criteria: [] } } },
      'question.score.no_levels',
      'questions.q.criteria',
    ],
    [
      'an unknown question type',
      { state: 'x', questions: { q: { type: 'rank', instructions: 'Rank them' } } },
      'schema.question_type',
      'questions.q.type',
    ],
    [
      'a misspelt field',
      {
        state: 'x',
        questions: { q: { type: 'choice', instructions: 'Pick', critera: { a: 'A' } } },
      },
      'schema.unknown_field',
      'questions.q',
    ],
    ['a state that is a number', { state: 42, questions: { q: noul } }, 'schema.state', 'state'],
    [
      'an image that is referenced but not attached',
      { state: 'Compare with image:photo', questions: { q: noul } },
      'asset.ref.undeclared',
      'assets.photo',
    ],
    [
      'an attached image that is not a PNG or JPEG',
      {
        state: 'See image:pic',
        questions: { q: noul },
        assets: { pic: image(toBase64(GIF_BYTES)) },
      },
      'asset.format.unsupported',
      'assets.pic',
    ],
    [
      'an image declared with the wrong format',
      {
        state: 'See image:pic',
        questions: { q: noul },
        assets: { pic: image(toBase64(makeJpegHeader(640, 480)), 'png') },
      },
      'asset.format.mismatch',
      'assets.pic',
    ],
    [
      'an attached image that is not valid base64',
      { state: 'See image:pic', questions: { q: noul }, assets: { pic: image('not base64!') } },
      'asset.base64.invalid',
      'assets.pic',
    ],
  ];

  it.each(INVALID)('rejects %s without calling the service', async (_label, body, code, path) => {
    const { lab, mock } = await fx.connected();

    const error = expectFailure(await lab.post(DECIDE, body), 'invalid_request');

    const issue = (error.issues ?? []).find((candidate) => candidate.code === code);
    expect(issue?.severity).toBe('error');
    expect(issue?.path).toBe(path);
    expect(mock.calls).toHaveLength(0);
  });

  it('lists warnings and notes next to the errors', async () => {
    const { lab } = await fx.connected();

    const error = expectFailure(
      await lab.post(DECIDE, {
        model: 'x',
        state: '',
        questions: { pick: { type: 'choice', instructions: 'Pick', criteria: { a: 'A', b: 'B' } } },
      }),
      'invalid_request',
    );

    const codesFor = (severity: string) =>
      (error.issues ?? [])
        .filter((issue) => issue.severity === severity)
        .map((issue) => issue.code);
    expect(codesFor('error')).toContain('state.empty');
    expect(codesFor('info')).toEqual(
      expect.arrayContaining(['request.model_ignored', 'question.choice.no_abstention']),
    );
  });

  it('refuses more questions than the lab accepts', async () => {
    const { lab, mock } = await fx.connected();
    const questions = Object.fromEntries(
      Array.from({ length: LAB_LIMITS.maxQuestionsPerRequest + 1 }, (_, index) => [
        `q${index}`,
        noul,
      ]),
    );

    const error = expectFailure(
      await lab.post(DECIDE, { state: 'x', questions }),
      'invalid_request',
    );

    expect(hasIssue(error.issues, 'questions.too_many', 'questions')).toBe(true);
    expect(mock.calls).toHaveLength(0);
  });

  it.each([
    ['a label that is not text', { scenarioId: 'x', label: 5 }],
    ['a field it does not know', { bogus: true }],
  ])('rejects meta with %s', async (_label, meta) => {
    const { lab, mock } = await fx.connected();

    const error = expectFailure(
      await lab.post(DECIDE, { ...sampleRequest(), meta }),
      'invalid_request',
    );

    const errors = (error.issues ?? []).filter((issue) => issue.severity === 'error');
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((issue) => issue.path.startsWith('meta'))).toBe(true);
    expect(mock.calls).toHaveLength(0);
  });

  it('checks the request before it looks for a connection', async () => {
    const lab = await fx.lab();

    expectFailure(await lab.post(DECIDE, { state: '', questions: {} }), 'invalid_request');
  });
});

describe('POST /api/decide: without a connection', () => {
  it('answers not_configured with a hint', async () => {
    const lab = await fx.lab();

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'not_configured');

    expect(error.hint).toEqual(expect.any(String));
  });
});

describe('POST /api/decide: errors from the service', () => {
  const NOT_RETRIED: [status: number, code: LabErrorCode][] = [
    [400, 'bad_request'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [422, 'unprocessable'],
    [500, 'upstream_error'],
    [501, 'upstream_error'],
  ];

  it.each(NOT_RETRIED)('maps a %i to %s and does not retry it', async (status, code) => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ status, body: { detail: 'The service said no' } });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), code);

    expect(error.status).toBe(status);
    expect(error.attempts).toBe(1);
    expect(error.detail).toBe('The service said no');
    expect(mock.calls).toHaveLength(1);
    expect(lab.sleeps).toEqual([]);
  });

  it('turns the details of a 422 into field-level issues', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({
      status: 422,
      body: {
        detail: [
          {
            type: 'value_error',
            loc: ['body', 'questions', 'risky', 'criteria'],
            msg: 'Bad criteria',
          },
          { type: 'missing', loc: ['body', 'state'], msg: 'Field required' },
        ],
      },
    });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'unprocessable');

    expect(error.issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'upstream.value_error',
        path: 'questions.risky.criteria',
      }),
      expect.objectContaining({ severity: 'error', code: 'upstream.missing', path: 'state' }),
    ]);
  });

  it('names the model field when the deployment is not known to the service', async () => {
    const { lab } = await fx.connected({ deployment: 'not-deployed' });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'unprocessable');

    expect(hasIssue(error.issues, 'upstream.value_error', 'model')).toBe(true);
  });

  it('reports a wrong API key as unauthorized', async () => {
    const { lab, mock } = await fx.connected({ auth: { kind: 'apiKey', apiKey: 'wrong-key' } });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'unauthorized');

    expect(error.attempts).toBe(1);
    expect(mock.calls).toHaveLength(1);
  });

  it('passes the request id of the service along', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ status: 500, headers: { 'x-request-id': 'req-123' } });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'upstream_error');

    expect(error.requestId).toBe('req-123');
  });

  it('reports a success status with a body that is not JSON as invalid_response', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ status: 200, body: 'The service is warming up' });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'invalid_response');

    expect(error.status).toBe(200);
    expect(error.attempts).toBe(1);
    expect(lab.sleeps).toEqual([]);
  });

  it('reports JSON in the wrong shape as invalid_response and keeps it for the details', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ status: 200, body: { hello: 'world' } });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'invalid_response');

    expect(error.detail).toBe('{"hello":"world"}');
    expect(error.attempts).toBe(1);
  });

  it('rejects an answer of an unknown type', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({
      status: 200,
      body: { model: 'm', answers: { risky: { type: 'rank', rank: 1 } } },
    });

    expectFailure(await lab.post(DECIDE, sampleRequest()), 'invalid_response');
  });

  it('refuses a response larger than the lab reads', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ status: 200, body: 'x'.repeat(6 * 1024 * 1024) });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'invalid_response');

    expect(error.status).toBe(200);
  });

  it.each([301, 302, 303, 307, 308])(
    'does not follow a %i redirect, so credentials stay put',
    async (status) => {
      const { lab, mock } = await fx.connected();
      const elsewhere = await fx.mock();
      mock.failNext({
        status,
        headers: { location: `${elsewhere.url}/secret-path?token=abc123` },
        body: '',
      });

      const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'upstream_error');

      expect(error.status).toBe(status);
      expect(error.attempts).toBe(1);
      expect(mock.calls).toHaveLength(1);
      expect(elsewhere.calls).toHaveLength(0);
      expect(JSON.stringify(error)).not.toMatch(/secret-path|abc123/);
    },
  );

  it('does not follow the redirect the mock helper sets up either', async () => {
    const { lab, mock } = await fx.connected();
    const elsewhere = await fx.mock();
    mock.redirectNext(`${elsewhere.url}/providers/microsoft/v1/systemone`);

    expectFailure(await lab.post(DECIDE, sampleRequest()), 'upstream_error');

    expect(elsewhere.calls).toHaveLength(0);
  });
});

describe('POST /api/decide: retries', () => {
  it('waits for Retry-After on a 429 and then succeeds', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({
      status: 429,
      headers: { 'retry-after': '2' },
      body: { error: { message: 'Slow down' } },
    });

    const body = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(body.timing.attempts).toBe(2);
    expect(lab.sleeps).toEqual([2000]);
    expect(mock.calls).toHaveLength(2);
  });

  it('prefers retry-after-ms when the service sends it', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ status: 429, headers: { 'retry-after-ms': '250', 'retry-after': '9' } });

    successOf(await lab.post(DECIDE, sampleRequest()));

    expect(lab.sleeps).toEqual([250]);
  });

  it('caps a very long Retry-After', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ status: 429, headers: { 'retry-after': '3600' } });

    successOf(await lab.post(DECIDE, sampleRequest()));

    expect(lab.sleeps).toEqual([30_000]);
  });

  it('gives up on a 429 after four attempts and says how long the service asked to wait', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ status: 429, headers: { 'retry-after': '1' }, times: 10 });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'rate_limited');

    expect(error.attempts).toBe(4);
    expect(error.status).toBe(429);
    expect(error.retryAfterMs).toBe(1000);
    expect(mock.calls).toHaveLength(4);
    expect(lab.sleeps).toEqual([1000, 1000, 1000]);
  });

  it('backs off exponentially with jitter on a 503 and then succeeds', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ status: 503, times: 2 });

    const body = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(body.timing.attempts).toBe(3);
    // baseMs 10 with random() = 0.5: 5 + 0.5 * 5, then 10 + 0.5 * 10.
    expect(lab.sleeps).toEqual([8, 15]);
  });

  it('reports a 503 that does not clear as upstream_error with the attempts made', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ status: 503, times: 10 });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'upstream_error');

    expect(error.status).toBe(503);
    expect(error.attempts).toBe(4);
    expect(lab.sleeps).toEqual([8, 15, 30]);
  });

  it.each([408, 502, 504])('retries a %i', async (status) => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ status });

    const body = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(body.timing.attempts).toBe(2);
  });

  it('stops after the number of attempts the operator allows', async () => {
    const { lab, mock } = await fx.connected({ lab: { config: { retry: { maxAttempts: 2 } } } });
    mock.failNext({ status: 503, times: 10 });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'upstream_error');

    expect(error.attempts).toBe(2);
    expect(lab.sleeps).toEqual([8]);
  });

  it('retries a dropped connection and reports a network error when it keeps happening', async () => {
    const { lab, mock } = await fx.connected();
    mock.failNext({ destroy: true });
    const recovered = successOf(await lab.post(DECIDE, sampleRequest()));
    expect(recovered.timing.attempts).toBe(2);

    mock.failNext({ destroy: true, times: 10 });
    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'network');

    expect(error.attempts).toBe(4);
    expect(error.detail).toEqual(expect.any(String));
    expect(error.detail?.length).toBeGreaterThan(0);
  });

  it('times out a call that is never answered and says so', async () => {
    const { lab, mock } = await fx.connected({
      lab: { config: { upstreamTimeoutMs: 100, retry: { maxAttempts: 1 } } },
    });
    mock.failNext({ hang: true });

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'timeout');

    expect(error.attempts).toBe(1);
    await vi.waitFor(() => expect(mock.inFlight).toBe(0));
  });

  it('applies the timeout to each attempt, so a later attempt can still succeed', async () => {
    const { lab, mock } = await fx.connected({ lab: { config: { upstreamTimeoutMs: 150 } } });
    mock.failNext({ hang: true, times: 2 });

    const body = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(body.timing.attempts).toBe(3);
    expect(body.timing.upstreamMs).toBeGreaterThanOrEqual(250);
    expect(lab.sleeps).toEqual([8, 15]);
  });
});

describe('POST /api/decide: concurrency', () => {
  it('never has more calls in flight than the configured limit', async () => {
    const { lab, mock } = await fx.connected({
      lab: { config: { maxConcurrency: 2 } },
      mock: { latencyMs: 60 },
    });

    const responses = await Promise.all(
      Array.from({ length: 6 }, () => lab.post(DECIDE, sampleRequest())),
    );
    const bodies = responses.map((response) => successOf(response));

    expect(mock.calls).toHaveLength(6);
    expect(mock.inFlightPeak).toBe(2);
    expect(bodies.some((body) => (body.timing.queuedMs ?? 0) > 0)).toBe(true);
  });

  it('runs one call at a time when the limit is 1', async () => {
    const { lab, mock } = await fx.connected({
      lab: { config: { maxConcurrency: 1 } },
      mock: { latencyMs: 30 },
    });

    const responses = await Promise.all(
      Array.from({ length: 3 }, () => lab.post(DECIDE, sampleRequest())),
    );

    responses.forEach((response) => successOf(response));
    expect(mock.inFlightPeak).toBe(1);
  });

  it('frees the slot when a call fails', async () => {
    const { lab, mock } = await fx.connected({ lab: { config: { maxConcurrency: 1 } } });
    mock.failNext({ status: 400 });

    expectFailure(await lab.post(DECIDE, sampleRequest()), 'bad_request');
    successOf(await lab.post(DECIDE, sampleRequest()));

    expect(lab.lab.state.limiter.active).toBe(0);
    expect(lab.lab.state.limiter.queued).toBe(0);
  });
});

describe('POST /api/decide: cancellation', () => {
  const settled = (pending: Promise<unknown>) =>
    pending.then(
      () => 'answered',
      () => 'aborted',
    );

  it('abandons the call to the service when the browser disconnects', async () => {
    const { lab, mock } = await fx.connected({ mock: { latencyMs: 10_000 } });
    const controller = new AbortController();
    const pending = settled(lab.post(DECIDE, sampleRequest(), { signal: controller.signal }));

    await vi.waitFor(() => expect(mock.inFlight).toBe(1));
    controller.abort();

    expect(await pending).toBe('aborted');
    await vi.waitFor(() => expect(mock.inFlight).toBe(0));
    expect(mock.calls).toHaveLength(1);
    expect(lab.sleeps).toEqual([]);
  });

  it('drops a queued request the browser gave up on before it reached the service', async () => {
    const { lab, mock } = await fx.connected({
      lab: { config: { maxConcurrency: 1 } },
      mock: { latencyMs: 10_000 },
    });
    const { limiter } = lab.lab.state;
    const first = new AbortController();
    const second = new AbortController();
    const firstPending = settled(lab.post(DECIDE, sampleRequest(), { signal: first.signal }));
    await vi.waitFor(() => expect(mock.inFlight).toBe(1));
    const secondPending = settled(lab.post(DECIDE, sampleRequest(), { signal: second.signal }));
    await vi.waitFor(() => expect(limiter.queued).toBe(1));

    second.abort();
    await secondPending;

    await vi.waitFor(() => expect(limiter.queued).toBe(0));
    expect(mock.calls).toHaveLength(1);

    first.abort();
    await firstPending;
    await vi.waitFor(() => expect(mock.inFlight).toBe(0));
    mock.setLatency(0);
    successOf(await lab.post(DECIDE, sampleRequest()));
    expect(limiter.active).toBe(0);
  });

  it('stops everything in flight when the app is closed', async () => {
    const { lab, mock } = await fx.connected({ mock: { latencyMs: 10_000 } });
    const pending = settled(lab.post(DECIDE, sampleRequest()));
    await vi.waitFor(() => expect(mock.inFlight).toBe(1));

    await lab.lab.close();

    await pending;
    await vi.waitFor(() => expect(mock.inFlight).toBe(0));
  });
});
