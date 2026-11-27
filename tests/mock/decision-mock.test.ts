import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DECISION_API_PATH,
  LIMITS,
  checkAnswersAgainstRequest,
  parseDecisionResponse,
  type DecisionRequest,
} from '@shared/index';
import { GIF_BYTES, makeJpegHeader, makePng, toBase64 } from '../helpers/images';
import {
  startMockDecision,
  type MockCall,
  type MockDecision,
  type MockOptions,
} from './decision-mock';

type Json = Record<string, unknown>;

interface Reply {
  status: number;
  headers: Headers;
  text: string;
  json: Json;
}

interface Detail {
  type: string;
  loc: (string | number)[];
  msg: string;
}

interface PostOptions {
  /** Defaults to the mock's API key; null sends no credentials. */
  auth?: Record<string, string> | null;
  headers?: Record<string, string>;
  path?: string;
  rawBody?: string;
  signal?: AbortSignal;
  redirect?: RequestInit['redirect'];
}

const running: MockDecision[] = [];

afterEach(async () => {
  await Promise.all(running.splice(0).map((mock) => mock.close()));
});

async function start(options?: MockOptions): Promise<MockDecision> {
  const mock = await startMockDecision(options);
  running.push(mock);
  return mock;
}

function parseJson(text: string): Json {
  try {
    return JSON.parse(text) as Json;
  } catch {
    return {};
  }
}

async function post(mock: MockDecision, body: unknown, options: PostOptions = {}): Promise<Reply> {
  const auth: Record<string, string> =
    options.auth === undefined ? { 'api-key': 'test-key' } : (options.auth ?? {});
  const response = await fetch(`${mock.url}${options.path ?? DECISION_API_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...auth, ...options.headers },
    body: options.rawBody ?? JSON.stringify(body),
    signal: options.signal,
    redirect: options.redirect,
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, text, json: parseJson(text) };
}

const detailOf = (reply: Reply): Detail[] => reply.json.detail as Detail[];
const locsOf = (reply: Reply): Detail['loc'][] => detailOf(reply).map((detail) => detail.loc);

function answerOf(reply: Reply, name: string): Json {
  const answer = (reply.json.answers as Record<string, Json | undefined>)[name];
  if (!answer) throw new Error(`The reply has no answer for "${name}".`);
  return answer;
}

function lastCall(mock: MockDecision): MockCall {
  const call = mock.calls.at(-1);
  if (!call) throw new Error('The mock has seen no calls.');
  return call;
}

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

async function elapsedMs(run: () => Promise<unknown>): Promise<number> {
  const startedAt = performance.now();
  await run();
  return performance.now() - startedAt;
}

const QUESTIONS: DecisionRequest['questions'] = {
  risky: { type: 'noul', instructions: 'Is this order risky?' },
  action: {
    type: 'choice',
    instructions: 'What should happen to the order?',
    criteria: { ship: 'Ship it', review: 'Send to manual review', cancel: 'Cancel it' },
  },
  severity: {
    type: 'score',
    instructions: 'How severe is the risk?',
    criteria: ['None', 'Low', 'Medium', 'High'],
  },
};

const wire = (overrides: Json = {}): Json => ({
  model: 'decision-dev',
  state: { order: { id: 'A-100', amount: 1200 } },
  questions: QUESTIONS,
  ...overrides,
});

describe('routing', () => {
  it('answers only POST on the Decision path', async () => {
    const mock = await start();

    const wrongMethod = await fetch(`${mock.url}${DECISION_API_PATH}`);
    expect(wrongMethod.status).toBe(404);

    const wrongPath = await post(mock, wire(), { path: '/providers/microsoft/v1/other' });
    expect(wrongPath.status).toBe(404);
    expect(wrongPath.json).toEqual({ detail: 'Not Found' });
  });

  it('tolerates a query string on the Decision path', async () => {
    const mock = await start();
    const reply = await post(mock, wire(), { path: `${DECISION_API_PATH}?api-version=preview` });
    expect(reply.status).toBe(200);
  });

  it('listens on loopback, on the requested port when one is given', async () => {
    const probe = await startMockDecision();
    const { port } = new URL(probe.url);
    await probe.close();

    const mock = await start({ port: Number(port) });
    expect(mock.url).toBe(`http://127.0.0.1:${port}`);
  });

  it('can be closed twice', async () => {
    const mock = await startMockDecision();
    await mock.close();
    await expect(mock.close()).resolves.toBeUndefined();
  });
});

describe('authentication', () => {
  const rejected: { label: string; auth: Record<string, string> | null }[] = [
    { label: 'no credentials', auth: null },
    { label: 'a wrong api key', auth: { 'api-key': 'nope' } },
    { label: 'a wrong bearer token', auth: { authorization: 'Bearer nope' } },
    { label: 'a bearer token sent as an api key', auth: { 'api-key': 'fake-entra-token' } },
    { label: 'an api key sent as a bearer token', auth: { authorization: 'Bearer test-key' } },
  ];

  it.each(rejected)('answers $label with 401', async ({ auth }) => {
    const mock = await start();
    expect((await post(mock, wire(), { auth })).status).toBe(401);
  });

  it('accepts an api key or a bearer token', async () => {
    const mock = await start();
    const accepted: Record<string, string>[] = [
      { 'api-key': 'test-key' },
      { authorization: 'Bearer fake-entra-token' },
      { authorization: 'bearer fake-entra-token' },
    ];
    for (const auth of accepted) {
      expect((await post(mock, wire(), { auth })).status).toBe(200);
    }
  });

  it('uses the configured keys, tokens and deployments', async () => {
    const mock = await start({
      apiKeys: ['k1', 'k2'],
      bearerTokens: ['t1'],
      deployments: ['prod'],
    });
    const body = wire({ model: 'prod' });

    expect((await post(mock, body, { auth: { 'api-key': 'k2' } })).status).toBe(200);
    expect((await post(mock, body, { auth: { authorization: 'Bearer t1' } })).status).toBe(200);
    expect((await post(mock, body, { auth: { 'api-key': 'test-key' } })).status).toBe(401);
    expect((await post(mock, wire(), { auth: { 'api-key': 'k1' } })).status).toBe(422);
  });
});

describe('model', () => {
  it('rejects an unknown deployment with a FastAPI-style 422', async () => {
    const mock = await start();
    const reply = await post(mock, wire({ model: 'other' }));

    expect(reply.status).toBe(422);
    expect(detailOf(reply)).toEqual([
      { type: 'value_error', loc: ['body', 'model'], msg: expect.any(String) },
    ]);
  });

  it('rejects a missing model the same way', async () => {
    const mock = await start();
    const reply = await post(mock, wire({ model: undefined }));

    expect(reply.status).toBe(422);
    expect(locsOf(reply)).toEqual([['body', 'model']]);
  });

  it('accepts every configured deployment', async () => {
    const mock = await start({ deployments: ['one', 'two'] });
    expect((await post(mock, wire({ model: 'one' }))).status).toBe(200);
    expect((await post(mock, wire({ model: 'two' }))).status).toBe(200);
    expect((await post(mock, wire({ model: 'decision-dev' }))).status).toBe(422);
  });

  it('reports the configured response model', async () => {
    const standard = await start();
    expect((await post(standard, wire())).json.model).toBe('microsoft-decision-1.1');

    const custom = await start({ responseModel: 'custom-model-9' });
    expect((await post(custom, wire())).json.model).toBe('custom-model-9');
  });
});

describe('request checks', () => {
  const malformed: { label: string; body: unknown; rawBody?: string }[] = [
    { label: 'malformed JSON', body: null, rawBody: '{nope' },
    { label: 'a JSON array', body: [] },
    { label: 'a missing state', body: wire({ state: undefined }) },
    { label: 'a null state', body: wire({ state: null }) },
    { label: 'missing questions', body: wire({ questions: undefined }) },
    { label: 'no questions', body: wire({ questions: {} }) },
    { label: 'questions as an array', body: wire({ questions: [] }) },
  ];

  it.each(malformed)('answers $label with 400', async ({ body, rawBody }) => {
    const mock = await start();
    expect((await post(mock, body, { rawBody })).status).toBe(400);
  });

  const tooManyOptions = Object.fromEntries(
    Array.from({ length: LIMITS.choiceOptions.max + 1 }, (_, index) => [`option_${index}`, null]),
  );
  const tooManyLevels = Array.from(
    { length: LIMITS.scoreLevels.max + 1 },
    (_, index) => `Level ${index}`,
  );
  const invalid: { label: string; question: unknown; type: string; field?: string }[] = [
    {
      label: 'an unknown question type',
      question: { type: 'regression', instructions: 'x' },
      type: 'literal_error',
      field: 'type',
    },
    { label: 'a question that is not an object', question: 'text', type: 'model_type' },
    {
      label: 'instructions that are not text',
      question: { type: 'noul', instructions: 5 },
      type: 'string_type',
      field: 'instructions',
    },
    {
      label: 'a choice without options',
      question: { type: 'choice', instructions: 'x' },
      type: 'dict_type',
      field: 'criteria',
    },
    {
      label: 'a choice with an empty option list',
      question: { type: 'choice', criteria: {} },
      type: 'too_short',
      field: 'criteria',
    },
    {
      label: 'a choice with too many options',
      question: { type: 'choice', criteria: tooManyOptions },
      type: 'too_long',
      field: 'criteria',
    },
    {
      label: 'a score whose levels are not text',
      question: { type: 'score', criteria: [1, 2] },
      type: 'list_type',
      field: 'criteria',
    },
    {
      label: 'a score without levels',
      question: { type: 'score', criteria: [] },
      type: 'too_short',
      field: 'criteria',
    },
    {
      label: 'a score with too many levels',
      question: { type: 'score', criteria: tooManyLevels },
      type: 'too_long',
      field: 'criteria',
    },
  ];

  it.each(invalid)('answers $label with 422', async ({ question, type, field }) => {
    const mock = await start();
    const reply = await post(mock, wire({ questions: { q: question } }));

    expect(reply.status).toBe(422);
    expect(detailOf(reply)).toEqual([
      {
        type,
        loc: field ? ['body', 'questions', 'q', field] : ['body', 'questions', 'q'],
        msg: expect.any(String),
      },
    ]);
  });

  it('checks the question key according to the configured variant', async () => {
    const withInstructions = wire({ questions: { q: { type: 'noul', instructions: 'Is it?' } } });
    const withQuestion = wire({ questions: { q: { type: 'noul', question: 'Is it?' } } });

    const either = await start();
    expect((await post(either, withInstructions)).status).toBe(200);
    expect((await post(either, withQuestion)).status).toBe(200);

    const instructionsOnly = await start({ questionKey: 'instructions' });
    expect((await post(instructionsOnly, withInstructions)).status).toBe(200);
    const rejectedQuestion = await post(instructionsOnly, withQuestion);
    expect(rejectedQuestion.status).toBe(422);
    expect(detailOf(rejectedQuestion)).toEqual([
      {
        type: 'extra_forbidden',
        loc: ['body', 'questions', 'q', 'question'],
        msg: expect.any(String),
      },
    ]);

    const questionOnly = await start({ questionKey: 'question' });
    expect((await post(questionOnly, withQuestion)).status).toBe(200);
    const rejectedInstructions = await post(questionOnly, withInstructions);
    expect(rejectedInstructions.status).toBe(422);
    expect(locsOf(rejectedInstructions)).toEqual([['body', 'questions', 'q', 'instructions']]);
  });
});

describe('answers', () => {
  it('are identical for identical requests', async () => {
    const mock = await start();
    const first = await post(mock, wire());
    const second = await post(mock, wire());

    expect(second.json.answers).toEqual(first.json.answers);
  });

  it('do not depend on which key holds the question text', async () => {
    const mock = await start();
    const instructions = await post(
      mock,
      wire({ questions: { risky: { type: 'noul', instructions: 'Is it risky?' } } }),
    );
    const question = await post(
      mock,
      wire({ questions: { risky: { type: 'noul', question: 'Is it risky?' } } }),
    );

    expect(question.json.answers).toEqual(instructions.json.answers);
  });

  it('change with the state, the question name and the question text', async () => {
    const mock = await start();
    const noul = async (state: string, name = 'risky', text = 'Is it risky?'): Promise<unknown> => {
      const reply = await post(
        mock,
        wire({ state, questions: { [name]: { type: 'noul', instructions: text } } }),
      );
      return answerOf(reply, name).noul;
    };

    const base = await noul('state one');
    expect(await noul('state two')).not.toBe(base);
    expect(await noul('state one', 'other_name')).not.toBe(base);
    expect(await noul('state one', 'risky', 'Something else?')).not.toBe(base);
  });

  it('use the answer shapes the lab expects', async () => {
    const mock = await start();
    const reply = await post(mock, wire());

    const risky = answerOf(reply, 'risky');
    expect(Object.keys(risky).sort()).toEqual(['noul', 'type']);
    expect(risky.type).toBe('noul');
    expect(risky.noul).toBeGreaterThanOrEqual(0.03);
    expect(risky.noul).toBeLessThanOrEqual(0.97);

    const action = answerOf(reply, 'action');
    expect(Object.keys(action).sort()).toEqual(['choice', 'probabilities', 'type']);
    const optionProbabilities = action.probabilities as Record<string, number>;
    expect(Object.keys(optionProbabilities)).toEqual(['ship', 'review', 'cancel']);
    expect(sum(Object.values(optionProbabilities))).toBeCloseTo(1, 4);
    const favourite = Object.entries(optionProbabilities).sort(([, a], [, b]) => b - a)[0]?.[0];
    expect(action.type).toBe('choice');
    expect(action.choice).toBe(favourite);

    const severity = answerOf(reply, 'severity');
    expect(Object.keys(severity).sort()).toEqual(['legend', 'probabilities', 'score', 'type']);
    expect(severity.type).toBe('score');
    expect(severity.legend).toEqual({ '0': 'None', '1': 'Low', '2': 'Medium', '3': 'High' });
    const levelProbabilities = severity.probabilities as Record<string, number>;
    expect(Object.keys(levelProbabilities)).toEqual(['0', '1', '2', '3']);
    expect(sum(Object.values(levelProbabilities))).toBeCloseTo(1, 4);
    const expectedIndex = sum(
      Object.entries(levelProbabilities).map(([index, probability]) => Number(index) * probability),
    );
    expect(severity.score).toBeCloseTo(expectedIndex, 3);
  });

  it('are accepted by the shared response parser for many states and question shapes', async () => {
    const mock = await start();
    const questions: DecisionRequest['questions'] = {
      ...QUESTIONS,
      with_criteria: {
        type: 'noul',
        instructions: 'True or false?',
        criteria: { true: 'Yes', false: 'No' },
      },
      single_option: { type: 'choice', criteria: { only: null } },
      single_level: { type: 'score', criteria: ['Only'] },
      many_options: {
        type: 'choice',
        instructions: 'Pick one',
        criteria: Object.fromEntries(
          Array.from({ length: LIMITS.choiceOptions.max }, (_, index) => [
            `option_${index}`,
            index % 2 === 0 ? null : `Option ${index}`,
          ]),
        ),
      },
      many_levels: {
        type: 'score',
        instructions: 'Rate it',
        criteria: Array.from({ length: LIMITS.scoreLevels.max }, (_, index) => `Level ${index}`),
      },
    };

    const problems: string[] = [];
    for (let index = 0; index < 25; index++) {
      const state = {
        order: {
          id: `A-${index}`,
          amount: index * 137,
          flags: Array.from({ length: index % 5 }, (_, n) => `flag${n}`),
        },
        note: index % 2 === 0 ? `Case ${index}` : `Ünïcödé ✓ ${index}`,
      };
      const reply = await post(mock, wire({ state, questions }));
      if (reply.status !== 200) {
        problems.push(`state ${index}: HTTP ${reply.status}`);
        continue;
      }

      const parsed = parseDecisionResponse(reply.json);
      if (!parsed.ok) {
        problems.push(`state ${index}: ${parsed.reason}`);
        continue;
      }
      problems.push(...parsed.warnings.map((warning) => `state ${index}: ${warning}`));
      problems.push(
        ...checkAnswersAgainstRequest({ questions }, parsed.result).map(
          (warning) => `state ${index}: ${warning}`,
        ),
      );
      const risky = parsed.result.answers.risky;
      if (risky?.type !== 'noul' || risky.probability < 0.03 || risky.probability > 0.97) {
        problems.push(`state ${index}: the noul answer is out of range`);
      }
    }

    expect(problems).toEqual([]);
  });

  it('can be overridden per question, until reset()', async () => {
    const mock = await start();
    const favouriteReview = {
      type: 'choice',
      choice: 'review',
      probabilities: { ship: 0.1, review: 0.8, cancel: 0.1 },
    };
    mock.answer('risky', 0.5);
    mock.answer('action', favouriteReview);

    const overridden = await post(mock, wire());
    expect(answerOf(overridden, 'risky')).toEqual({ type: 'noul', noul: 0.5 });
    expect(answerOf(overridden, 'action')).toEqual(favouriteReview);
    expect(answerOf(overridden, 'severity').type).toBe('score');

    mock.reset();
    const restored = await post(mock, wire());
    expect(answerOf(restored, 'risky').noul).not.toBe(0.5);
    expect(answerOf(restored, 'action')).not.toEqual(favouriteReview);
  });

  it('report input tokens from the body size, plus a fixed amount per image', async () => {
    const mock = await start();

    const plain = await post(mock, wire());
    const plainTokens = Math.ceil(lastCall(mock).rawBody.length / 4);
    expect(plain.json.usage).toEqual({
      input_tokens: plainTokens,
      output_tokens: 0,
      total_tokens: plainTokens,
    });

    const withImage = await post(
      mock,
      wire({
        state: 'The chart is image:chart',
        assets: {
          chart: { type: 'image', format: 'png', data_base64: toBase64(makePng(300, 300)) },
        },
      }),
    );
    const imageTokens = Math.ceil(lastCall(mock).rawBody.length / 4) + 256;
    expect(withImage.json.usage).toEqual({
      input_tokens: imageTokens,
      output_tokens: 0,
      total_tokens: imageTokens,
    });
  });
});

describe('images', () => {
  const chart = (bytes: Uint8Array, format = 'png'): Json =>
    wire({
      state: 'The chart is image:chart',
      assets: { chart: { type: 'image', format, data_base64: toBase64(bytes) } },
    });

  const accepted: { label: string; bytes: Uint8Array; format: string }[] = [
    { label: 'a mid-sized PNG', bytes: makePng(512, 512), format: 'png' },
    {
      label: 'a PNG at the minimum width',
      bytes: makePng(LIMITS.imageSidePx.min, 400),
      format: 'png',
    },
    {
      label: 'a PNG at the maximum height',
      bytes: makePng(400, LIMITS.imageSidePx.max),
      format: 'png',
    },
    { label: 'a JPEG', bytes: makeJpegHeader(512, 512), format: 'jpeg' },
  ];

  it.each(accepted)('accepts $label', async ({ bytes, format }) => {
    const mock = await start();
    expect((await post(mock, chart(bytes, format))).status).toBe(200);
  });

  const rejected: { label: string; bytes: Uint8Array; format: string; field: string }[] = [
    {
      label: 'a PNG narrower than the minimum',
      bytes: makePng(LIMITS.imageSidePx.min - 1, 400),
      format: 'png',
      field: 'data_base64',
    },
    {
      label: 'a PNG taller than the maximum',
      bytes: makePng(400, LIMITS.imageSidePx.max + 1),
      format: 'png',
      field: 'data_base64',
    },
    { label: 'a GIF', bytes: GIF_BYTES, format: 'png', field: 'data_base64' },
    {
      label: 'JPEG bytes declared as PNG',
      bytes: makeJpegHeader(512, 512),
      format: 'png',
      field: 'format',
    },
    {
      label: 'an unsupported declared format',
      bytes: makePng(512, 512),
      format: 'gif',
      field: 'format',
    },
  ];

  it.each(rejected)('rejects $label', async ({ bytes, format, field }) => {
    const mock = await start();
    const reply = await post(mock, chart(bytes, format));

    expect(reply.status).toBe(422);
    expect(locsOf(reply)).toEqual([['body', 'assets', 'chart', field]]);
  });

  it('rejects an asset that is not an image and data that is not base64', async () => {
    const mock = await start();
    const notAnImage = await post(
      mock,
      wire({
        state: 'image:chart',
        assets: { chart: { type: 'audio', format: 'png', data_base64: 'AAAA' } },
      }),
    );
    expect(notAnImage.status).toBe(422);
    expect(locsOf(notAnImage)).toEqual([['body', 'assets', 'chart', 'type']]);

    const notBase64 = await post(
      mock,
      wire({
        state: 'image:chart',
        assets: { chart: { type: 'image', format: 'png', data_base64: '***' } },
      }),
    );
    expect(notBase64.status).toBe(422);
    expect(locsOf(notBase64)).toEqual([['body', 'assets', 'chart', 'data_base64']]);
  });

  it('reads a reference to an image that was not attached as plain text, as a live deployment does', async () => {
    const mock = await start();
    const body = wire({ state: 'Look at image:ghost' });
    const reply = await post(mock, body);

    expect(reply.status).toBe(200);
    expect((reply.json.usage as Json).input_tokens).toBe(
      Math.ceil(JSON.stringify(body).length / 4),
    );
  });

  it('allows eight rendered occurrences per question and rejects nine', async () => {
    const mock = await start();
    const withRefs = (count: number): Json =>
      wire({
        state: Array.from({ length: count }, () => 'image:chart').join(' '),
        assets: {
          chart: { type: 'image', format: 'png', data_base64: toBase64(makePng(300, 300)) },
        },
      });

    expect((await post(mock, withRefs(LIMITS.imageOccurrencesPerQuestion))).status).toBe(200);

    const reply = await post(mock, withRefs(LIMITS.imageOccurrencesPerQuestion + 1));
    expect(reply.status).toBe(422);
    expect(locsOf(reply)).toEqual([
      ['body', 'questions', 'risky'],
      ['body', 'questions', 'action'],
      ['body', 'questions', 'severity'],
    ]);
  });
});

describe('failure injection', () => {
  it('fails the next call with the given status, body and headers, then recovers', async () => {
    const mock = await start();
    mock.failNext({
      status: 429,
      headers: { 'retry-after': '2', 'retry-after-ms': '1500' },
      body: { detail: 'Slow down' },
    });

    const limited = await post(mock, wire());
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('2');
    expect(limited.headers.get('retry-after-ms')).toBe('1500');
    expect(limited.json).toEqual({ detail: 'Slow down' });

    expect((await post(mock, wire())).status).toBe(200);
  });

  it('defaults to a 500 with a detail message', async () => {
    const mock = await start();
    mock.failNext({});

    const reply = await post(mock, wire());
    expect(reply.status).toBe(500);
    expect(reply.json).toEqual({ detail: 'Injected failure' });
  });

  it('sends a string body as plain text', async () => {
    const mock = await start();
    mock.failNext({ status: 503, body: 'Service Unavailable' });

    const reply = await post(mock, wire());
    expect(reply.status).toBe(503);
    expect(reply.text).toBe('Service Unavailable');
    expect(reply.headers.get('content-type')).toContain('text/plain');
  });

  it('applies a plan to as many calls as asked and queues plans in order', async () => {
    const mock = await start();
    mock.failNext({ status: 502, times: 2 });
    mock.failNext({ status: 504 });

    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt++) statuses.push((await post(mock, wire())).status);

    expect(statuses).toEqual([502, 502, 504, 200]);
  });

  it('applies a plan before authentication', async () => {
    const mock = await start();
    mock.failNext({ status: 503 });

    expect((await post(mock, wire(), { auth: null })).status).toBe(503);
    expect((await post(mock, wire(), { auth: null })).status).toBe(401);
  });

  it('drops the socket when asked to destroy, and recovers afterwards', async () => {
    const mock = await start();
    mock.failNext({ destroy: true });

    await expect(post(mock, wire())).rejects.toThrow();
    expect((await post(mock, wire())).status).toBe(200);
  });

  it('never answers a hanging call, and stops counting it once the client gives up', async () => {
    const mock = await start();
    mock.failNext({ hang: true });

    const failure = await post(mock, wire(), { signal: AbortSignal.timeout(150) }).catch(
      (error: unknown) => error,
    );
    expect((failure as Error).name).toBe('TimeoutError');

    await vi.waitFor(() => expect(mock.inFlight).toBe(0));
    expect((await post(mock, wire())).status).toBe(200);
  });

  it('answers a redirect with a Location header the client can refuse to follow', async () => {
    const mock = await start();
    mock.redirectNext('https://elsewhere.example/decision');

    const reply = await post(mock, wire(), { redirect: 'manual' });
    expect(reply.status).toBe(302);
    expect(reply.headers.get('location')).toBe('https://elsewhere.example/decision');
    expect((await post(mock, wire())).status).toBe(200);
  });

  it('closes promptly even while a request is hanging', async () => {
    const mock = await start();
    mock.failNext({ hang: true });

    const pending = post(mock, wire()).catch((error: unknown) => error);
    await vi.waitFor(() => expect(mock.calls).toHaveLength(1));
    await mock.close();

    expect(await pending).toBeInstanceOf(Error);
  });
});

describe('call log', () => {
  it('captures method, path, lower-case headers, the raw body and the parsed body', async () => {
    const mock = await start();
    const body = wire();
    await post(mock, body, { headers: { 'X-Trace-Id': 'abc-123' } });

    expect(mock.calls).toHaveLength(1);
    const call = lastCall(mock);
    expect(call.method).toBe('POST');
    expect(call.path).toBe(DECISION_API_PATH);
    expect(call.headers['x-trace-id']).toBe('abc-123');
    expect(call.headers['api-key']).toBe('test-key');
    expect(call.headers['content-type']).toBe('application/json');
    expect(call.rawBody).toBe(JSON.stringify(body));
    expect(call.body).toEqual(body);
  });

  it('also records calls that fail', async () => {
    const mock = await start();
    await post(mock, null, { rawBody: '{nope' });
    await post(mock, wire(), { auth: null });
    await fetch(`${mock.url}/elsewhere`);

    expect(mock.calls.map((call) => call.method)).toEqual(['POST', 'POST', 'GET']);
    expect(mock.calls[0]?.rawBody).toBe('{nope');
    expect(mock.calls[0]?.body).toBeUndefined();
    expect(mock.calls[2]?.path).toBe('/elsewhere');
  });
});

describe('concurrency and latency', () => {
  it('tracks how many requests are in flight at once', async () => {
    const mock = await start({ latencyMs: 400 });
    const replies = Array.from({ length: 6 }, () => post(mock, wire()));

    await vi.waitFor(() => expect(mock.inFlight).toBe(6));
    const settled = await Promise.all(replies);

    expect(settled.map((reply) => reply.status)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(mock.inFlightPeak).toBe(6);
    expect(mock.inFlight).toBe(0);
  });

  it('does not count a request that was already answered', async () => {
    const mock = await start();
    await post(mock, wire());
    await post(mock, wire());

    expect(mock.inFlightPeak).toBe(1);
    expect(mock.inFlight).toBe(0);
  });

  it('delays answers by the latency, and reset() restores the initial latency', async () => {
    const mock = await start({ latencyMs: 400 });
    mock.setLatency(0);
    await post(mock, wire());

    expect(await elapsedMs(() => post(mock, wire()))).toBeLessThan(300);

    mock.reset();
    expect(await elapsedMs(() => post(mock, wire()))).toBeGreaterThanOrEqual(350);
  });

  it('reset() clears the call log, pending failures, overrides and the peak', async () => {
    const mock = await start({ latencyMs: 60 });
    await Promise.all([post(mock, wire()), post(mock, wire())]);
    expect(mock.inFlightPeak).toBe(2);

    mock.failNext({ status: 503 });
    mock.answer('risky', 0.5);
    mock.reset();

    expect(mock.calls).toHaveLength(0);
    expect(mock.inFlightPeak).toBe(0);
    const reply = await post(mock, wire());
    expect(reply.status).toBe(200);
    expect(answerOf(reply, 'risky').noul).not.toBe(0.5);
  });
});
