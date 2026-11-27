import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOCK_CHAT_PATH, startMockLlm, type MockLlm, type MockLlmOptions } from './llm-mock';

type Json = Record<string, unknown>;

interface Reply {
  status: number;
  headers: Headers;
  text: string;
  json: Json;
}

interface PostOptions {
  /** Defaults to the mock's API key; null sends no credentials. */
  auth?: Record<string, string> | null;
  path?: string;
  method?: string;
  rawBody?: string;
  signal?: AbortSignal;
}

interface ErrorBody {
  code: string | null;
  message: string;
  param?: string | null;
  type?: string;
}

interface Choice {
  finish_reason: string;
  message: { role: string; content: string | null; refusal: string | null };
}

const running: MockLlm[] = [];

afterEach(async () => {
  await Promise.all(running.splice(0).map((mock) => mock.close()));
});

async function start(options?: MockLlmOptions): Promise<MockLlm> {
  const mock = await startMockLlm(options);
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

async function post(mock: MockLlm, body: unknown, options: PostOptions = {}): Promise<Reply> {
  const auth: Record<string, string> =
    options.auth === undefined ? { 'api-key': 'test-key' } : (options.auth ?? {});
  const method = options.method ?? 'POST';
  const response = await fetch(`${mock.url}${options.path ?? MOCK_CHAT_PATH}`, {
    method,
    headers: { 'content-type': 'application/json', ...auth },
    ...(method === 'GET' ? {} : { body: options.rawBody ?? JSON.stringify(body) }),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, text, json: parseJson(text) };
}

const chat = (extra: Json = {}): Json => ({
  model: 'chat-dev',
  messages: [{ role: 'user', content: 'hello' }],
  ...extra,
});

const errorOf = (reply: Reply): ErrorBody => reply.json.error as ErrorBody;

function choiceOf(reply: Reply): Choice {
  const choice = (reply.json.choices as Choice[] | undefined)?.[0];
  if (!choice) throw new Error(`The reply has no choice: ${reply.text}`);
  return choice;
}

const usageOf = (reply: Reply): Record<string, number> =>
  reply.json.usage as Record<string, number>;

const outcomeOf = (pending: Promise<unknown>): Promise<string> =>
  pending.then(
    () => 'answered',
    (error: unknown) => (error instanceof Error ? error.name : String(error)),
  );

const SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['fraud', 'legit'] },
    score: { type: 'number', minimum: 0 },
    flags: { type: 'array', items: { type: 'string' } },
    note: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    nested: {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
      required: ['ok'],
      additionalProperties: false,
    },
  },
  required: ['verdict', 'score', 'flags', 'note', 'nested'],
  additionalProperties: false,
};

const structured = (schema: unknown, strict: boolean | 'omitted' = true): Json =>
  chat({
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'verdict', schema, ...(strict === 'omitted' ? {} : { strict }) },
    },
  });

describe('mock chat service: routing and credentials', () => {
  it('answers POST /openai/v1/chat/completions and records exactly what it was sent', async () => {
    const mock = await start();
    const body = chat({ max_completion_tokens: 50 });

    const reply = await post(mock, body);

    expect(reply.status).toBe(200);
    expect(mock.calls).toHaveLength(1);
    const call = mock.calls[0];
    expect(call?.method).toBe('POST');
    expect(call?.path).toBe(MOCK_CHAT_PATH);
    expect(call?.headers['api-key']).toBe('test-key');
    expect(call?.headers['content-type']).toBe('application/json');
    expect(call?.rawBody).toBe(JSON.stringify(body));
    expect(call?.body).toEqual(body);
  });

  it('ignores a query string on the path', async () => {
    const mock = await start();

    const reply = await post(mock, chat(), { path: `${MOCK_CHAT_PATH}?api-version=preview` });

    expect(reply.status).toBe(200);
  });

  const NOT_FOUND: [name: string, options: PostOptions][] = [
    ['the wrong method', { method: 'GET' }],
    ['the pre-v1 path', { path: '/openai/chat/completions' }],
    ['a trailing slash', { path: `${MOCK_CHAT_PATH}/` }],
    ['the Decision path', { path: '/providers/microsoft/v1/systemone' }],
    ['the root', { path: '/' }],
  ];

  it.each(NOT_FOUND)('answers 404 for %s, and still records the call', async (_name, options) => {
    const mock = await start();

    const reply = await post(mock, chat(), options);

    expect(reply.status).toBe(404);
    expect(mock.calls).toHaveLength(1);
  });

  const ACCEPTED: [name: string, auth: Record<string, string>][] = [
    ['an api-key header', { 'api-key': 'test-key' }],
    ['a Bearer token', { authorization: 'Bearer fake-entra-token' }],
  ];

  it.each(ACCEPTED)('accepts %s', async (_name, auth) => {
    const mock = await start();

    expect((await post(mock, chat(), { auth })).status).toBe(200);
  });

  const REFUSED: [name: string, auth: Record<string, string> | null][] = [
    ['no credentials', null],
    ['a wrong key', { 'api-key': 'nope' }],
    ['a wrong Bearer token', { authorization: 'Bearer nope' }],
    ['a token in the key header', { 'api-key': 'fake-entra-token' }],
    ['a key as a Bearer token', { authorization: 'Bearer test-key' }],
  ];

  it.each(REFUSED)('answers 401 for %s', async (_name, auth) => {
    const mock = await start();

    const reply = await post(mock, chat(), { auth });

    expect(reply.status).toBe(401);
    expect(errorOf(reply).code).toBe('401');
  });

  it('accepts only the keys and tokens it was given', async () => {
    const mock = await start({ apiKeys: ['k1', 'k2'], bearerTokens: ['t1'] });
    const accepted: Record<string, string>[] = [
      { 'api-key': 'k1' },
      { 'api-key': 'k2' },
      { authorization: 'Bearer t1' },
    ];
    const refused: Record<string, string>[] = [
      { 'api-key': 'test-key' },
      { authorization: 'Bearer fake-entra-token' },
    ];

    for (const auth of accepted) expect((await post(mock, chat(), { auth })).status).toBe(200);
    for (const auth of refused) expect((await post(mock, chat(), { auth })).status).toBe(401);
  });

  it('answers 404 DeploymentNotFound for a model it does not serve', async () => {
    const mock = await start({ deployments: ['a', 'b'] });

    for (const model of ['a', 'b']) expect((await post(mock, chat({ model }))).status).toBe(200);
    for (const body of [chat({ model: 'chat-dev' }), { messages: chat().messages }]) {
      const reply = await post(mock, body);
      expect(reply.status).toBe(404);
      expect(errorOf(reply).code).toBe('DeploymentNotFound');
    }
  });

  it('checks the credentials, then the model, then the rest of the request', async () => {
    const mock = await start();

    const unauthorised = await post(mock, chat({ model: 'nope' }), { auth: null });
    const wrongModel = await post(mock, chat({ model: 'nope', messages: [] }));
    const badMessages = await post(mock, chat({ messages: [] }));

    expect([unauthorised.status, wrongModel.status, badMessages.status]).toEqual([401, 404, 400]);
    expect(mock.calls).toHaveLength(3);
  });
});

describe('mock chat service: checking the request', () => {
  const BAD: [name: string, body: unknown, param: string | null][] = [
    ['an unknown field', chat({ stream: true }), null],
    ['the older max_tokens field', chat({ max_tokens: 10 }), null],
    ['no messages', chat({ messages: [] }), 'messages'],
    ['messages that are not a list', chat({ messages: 'hi' }), 'messages'],
    ['an unknown role', chat({ messages: [{ role: 'tool', content: 'x' }] }), 'messages'],
    ['a message without content', chat({ messages: [{ role: 'user' }] }), 'messages'],
    ['a zero output limit', chat({ max_completion_tokens: 0 }), 'max_completion_tokens'],
    ['a fractional output limit', chat({ max_completion_tokens: 1.5 }), 'max_completion_tokens'],
    ['a text output limit', chat({ max_completion_tokens: '5' }), 'max_completion_tokens'],
    ['a temperature above 2', chat({ temperature: 3 }), 'temperature'],
    ['a negative temperature', chat({ temperature: -0.5 }), 'temperature'],
    ['a text temperature', chat({ temperature: 'hot' }), 'temperature'],
    [
      'an unknown response format',
      chat({ response_format: { type: 'xml' } }),
      'response_format.type',
    ],
    ['a response format that is text', chat({ response_format: 'json' }), 'response_format.type'],
    [
      'a json_schema format without a name',
      chat({ response_format: { type: 'json_schema', json_schema: { schema: {} } } }),
      'response_format.json_schema',
    ],
    [
      'a json_schema format without a schema',
      chat({ response_format: { type: 'json_schema', json_schema: { name: 'x' } } }),
      'response_format.json_schema',
    ],
  ];

  it.each(BAD)('answers 400 for %s', async (_name, body, param) => {
    const mock = await start();

    const reply = await post(mock, body);

    expect(reply.status).toBe(400);
    expect(errorOf(reply).type).toBe('invalid_request_error');
    expect(errorOf(reply).param).toBe(param);
  });

  it.each([
    ['an array', '[1]'],
    ['a string', '"text"'],
    ['text that is not JSON', '{oops'],
  ])('answers 400 for a body that is %s', async (_name, rawBody) => {
    const mock = await start();

    expect((await post(mock, undefined, { rawBody })).status).toBe(400);
  });

  it.each([
    ['the smallest output limit', chat({ max_completion_tokens: 1 })],
    ['a temperature of 0', chat({ temperature: 0 })],
    ['a temperature of 2', chat({ temperature: 2 })],
    ['a developer message', chat({ messages: [{ role: 'developer', content: 'x' }] })],
    [
      'content in parts',
      chat({ messages: [{ role: 'user', content: [{ type: 'text', text: 'x' }] }] }),
    ],
    [
      'a whole conversation',
      chat({
        messages: [
          { role: 'system', content: 'a' },
          { role: 'user', content: 'b' },
          { role: 'assistant', content: 'c' },
          { role: 'user', content: 'd' },
        ],
      }),
    ],
    ['a text response format', chat({ response_format: { type: 'text' } })],
  ])('accepts %s', async (_name, body) => {
    const mock = await start();

    expect((await post(mock, body)).status).toBe(200);
  });

  describe('strict structured output', () => {
    const closed = (properties: Json, required = Object.keys(properties)): Json => ({
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    });
    const open = (properties: Json): Json => ({ type: 'object', properties });

    it('accepts a schema that closes every object and requires every property', async () => {
      const mock = await start();

      expect((await post(mock, structured(SCHEMA))).status).toBe(200);
    });

    it.each([
      ['the root object is not closed', open({ a: { type: 'string' } })],
      ['a property is not required', closed({ amount: { type: 'number' } }, [])],
      ['a nested object is not closed', closed({ inner: open({ a: { type: 'string' } }) })],
      ['array items are not closed', closed({ list: { type: 'array', items: open({}) } })],
      [
        'a variant of anyOf is not closed',
        closed({ choice: { anyOf: [open({ a: { type: 'string' } }), { type: 'null' }] } }),
      ],
    ])('answers 400 invalid_json_schema when %s', async (_name, schema) => {
      const mock = await start();

      const reply = await post(mock, structured(schema));

      expect(reply.status).toBe(400);
      expect(errorOf(reply)).toMatchObject({
        code: 'invalid_json_schema',
        param: 'response_format',
      });
    });

    it('names the property that is not required', async () => {
      const mock = await start();

      const reply = await post(mock, structured(closed({ amount: { type: 'number' } }, [])));

      expect(errorOf(reply).message).toContain('amount');
    });

    it('does not insist on any of it when strict is false or left out', async () => {
      const mock = await start();
      const loose = open({ a: { type: 'string' } });

      expect((await post(mock, structured(loose, false))).status).toBe(200);
      expect((await post(mock, structured(loose, 'omitted'))).status).toBe(200);
    });
  });
});

describe('mock chat service: replies', () => {
  it('answers "ok" in the shape of a chat completion', async () => {
    const mock = await start();

    const reply = await post(mock, chat());

    expect(reply.headers.get('content-type')).toContain('application/json');
    expect(reply.json).toMatchObject({ object: 'chat.completion', model: 'gpt-mock-2025-01-01' });
    expect(choiceOf(reply)).toEqual({
      index: 0,
      finish_reason: 'stop',
      message: { role: 'assistant', content: 'ok', refusal: null },
    });
  });

  it('reports usage from the size of the request and of the reply', async () => {
    const mock = await start();

    const reply = await post(mock, chat());

    const promptTokens = Math.ceil((mock.calls[0]?.rawBody.length ?? 0) / 4);
    expect(usageOf(reply)).toEqual({
      prompt_tokens: promptTokens,
      completion_tokens: 1,
      total_tokens: promptTokens + 1,
    });
  });

  it('reports the model it was told to', async () => {
    const mock = await start({ responseModel: 'gpt-5-mini-2025-08-07' });

    expect((await post(mock, chat())).json.model).toBe('gpt-5-mini-2025-08-07');
  });

  it('answers a json_schema request with JSON that fits the schema', async () => {
    const mock = await start();

    const reply = await post(mock, structured(SCHEMA));

    expect(JSON.parse(choiceOf(reply).message.content ?? '')).toEqual({
      verdict: 'fraud',
      score: 0,
      flags: ['sample'],
      note: 'sample',
      nested: { ok: true },
    });
  });

  it('answers what it was scripted to, one scripted reply per successful call', async () => {
    const mock = await start();
    mock.replyNext({ content: 'first' });
    mock.replyNext({ content: 'second', finishReason: 'length', model: 'other-model' });

    const first = await post(mock, chat());
    const invalid = await post(mock, chat({ messages: [] }));
    const second = await post(mock, chat());
    const third = await post(mock, chat());

    expect(choiceOf(first).message.content).toBe('first');
    expect(invalid.status).toBe(400);
    expect(choiceOf(second).message.content).toBe('second');
    expect(choiceOf(second).finish_reason).toBe('length');
    expect(second.json.model).toBe('other-model');
    expect(choiceOf(third).message.content).toBe('ok');
  });

  it('scripts a refusal as an empty message with the refusal text', async () => {
    const mock = await start();
    mock.replyNext({ refusal: 'I cannot help with that.' });

    expect(choiceOf(await post(mock, chat())).message).toEqual({
      role: 'assistant',
      content: null,
      refusal: 'I cannot help with that.',
    });
  });

  it('scripts empty content, and content that is null', async () => {
    const mock = await start();
    mock.replyNext({ content: '' });
    mock.replyNext({ content: null });

    expect(choiceOf(await post(mock, chat())).message.content).toBe('');
    expect(choiceOf(await post(mock, chat())).message.content).toBeNull();
  });

  it('merges scripted usage over the counted usage, or leaves usage out', async () => {
    const mock = await start();
    mock.replyNext({ usage: { total_tokens: 99 } });
    mock.replyNext({ usage: null });

    const merged = await post(mock, chat());
    const left = await post(mock, chat());

    expect(usageOf(merged)).toMatchObject({ total_tokens: 99 });
    expect(usageOf(merged).prompt_tokens).toBeGreaterThan(0);
    expect(left.json).not.toHaveProperty('usage');
  });

  it('sends a scripted raw body as the whole answer, as JSON or as plain text', async () => {
    const mock = await start();
    mock.replyNext({ raw: { choices: [] } });
    mock.replyNext({ raw: 'not json at all' });

    const json = await post(mock, chat());
    const text = await post(mock, chat());

    expect(json.json).toEqual({ choices: [] });
    expect(text.headers.get('content-type')).toContain('text/plain');
    expect(text.text).toBe('not json at all');
  });
});

describe('mock chat service: parameters a model may not accept', () => {
  it('answers 400 for a temperature when it behaves like a reasoning model', async () => {
    const mock = await start({ rejectTemperature: true });

    const reply = await post(mock, chat({ temperature: 0.2 }));

    expect(reply.status).toBe(400);
    expect(errorOf(reply)).toMatchObject({ code: 'unsupported_value', param: 'temperature' });
    expect((await post(mock, chat())).status).toBe(200);
  });

  it('answers 400 for max_completion_tokens when it behaves like an older deployment', async () => {
    const mock = await start({ rejectMaxCompletionTokens: true });

    const reply = await post(mock, chat({ max_completion_tokens: 100 }));

    expect(reply.status).toBe(400);
    expect(errorOf(reply).param).toBeNull();
    expect(errorOf(reply).message).toContain('max_completion_tokens');
    expect((await post(mock, chat())).status).toBe(200);
  });

  it('names max_completion_tokens first when both are sent and both are refused', async () => {
    const mock = await start({ rejectTemperature: true, rejectMaxCompletionTokens: true });

    const reply = await post(mock, chat({ temperature: 0.2, max_completion_tokens: 100 }));

    expect(errorOf(reply).message).toContain('max_completion_tokens');
    expect((await post(mock, chat({ temperature: 0.2 }))).status).toBe(400);
  });
});

describe('mock chat service: planned failures', () => {
  it('fails with a 500 and a JSON error unless told otherwise', async () => {
    const mock = await start();
    mock.failNext({});

    const reply = await post(mock, chat());

    expect(reply.status).toBe(500);
    expect(errorOf(reply).code).toBe('InternalServerError');
    expect((await post(mock, chat())).status).toBe(200);
  });

  it('fails with the given status, body and headers, before it looks at the credentials', async () => {
    const mock = await start();
    mock.failNext({
      status: 429,
      body: { error: { code: '429', message: 'Slow down' } },
      headers: { 'retry-after': '2' },
    });

    const reply = await post(mock, chat(), { auth: null });

    expect(reply.status).toBe(429);
    expect(reply.headers.get('retry-after')).toBe('2');
    expect(errorOf(reply).message).toBe('Slow down');
  });

  it('sends a text body as plain text', async () => {
    const mock = await start();
    mock.failNext({ status: 502, body: 'Bad gateway' });

    const reply = await post(mock, chat());

    expect(reply.status).toBe(502);
    expect(reply.headers.get('content-type')).toContain('text/plain');
    expect(reply.text).toBe('Bad gateway');
  });

  it('fails as many calls as asked, then plans in the order they were made', async () => {
    const mock = await start();
    mock.failNext({ status: 503, times: 2 });
    mock.failNext({ status: 429 });

    const statuses: number[] = [];
    for (let attempt = 0; attempt < 5; attempt++) statuses.push((await post(mock, chat())).status);

    expect(statuses).toEqual([503, 503, 429, 200, 200]);
  });

  it('does not use up a scripted reply on a call that fails', async () => {
    const mock = await start();
    mock.replyNext({ content: 'scripted' });
    mock.failNext({ status: 500 });

    expect((await post(mock, chat())).status).toBe(500);
    expect(choiceOf(await post(mock, chat())).message.content).toBe('scripted');
  });

  it('drops the connection without answering', async () => {
    const mock = await start();
    mock.failNext({ destroy: true });

    expect(await outcomeOf(post(mock, chat()))).toBe('TypeError');
    await vi.waitFor(() => expect(mock.inFlight).toBe(0));
    expect((await post(mock, chat())).status).toBe(200);
  });

  it('never answers a hang, and stops counting it once the client gives up', async () => {
    const mock = await start();
    mock.failNext({ hang: true });

    const outcome = await outcomeOf(post(mock, chat(), { signal: AbortSignal.timeout(150) }));

    expect(outcome).toBe('TimeoutError');
    await vi.waitFor(() => expect(mock.inFlight).toBe(0));
    expect(mock.calls).toHaveLength(1);
  });
});

describe('mock chat service: timing and bookkeeping', () => {
  it('takes as long as its latency, which can change between calls', async () => {
    const mock = await start({ latencyMs: 80 });

    let startedAt = performance.now();
    await post(mock, chat());
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(70);

    mock.setLatency(250);
    startedAt = performance.now();
    await post(mock, chat());
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(240);
  });

  it('counts the calls in flight, and the most there have been at once', async () => {
    const mock = await start({ latencyMs: 300 });

    const pending = Promise.all([post(mock, chat()), post(mock, chat()), post(mock, chat())]);
    await vi.waitFor(() => expect(mock.inFlight).toBe(3));
    await pending;

    expect(mock.inFlight).toBe(0);
    expect(mock.inFlightPeak).toBe(3);
  });

  it('forgets calls, plans, scripted replies and the latency it was given on reset', async () => {
    const mock = await start({ latencyMs: 5 });
    mock.setLatency(500);
    mock.failNext({ status: 500, times: 3 });
    mock.replyNext({ content: 'scripted' });
    mock.reset();

    const startedAt = performance.now();
    const reply = await post(mock, chat());

    expect(performance.now() - startedAt).toBeLessThan(400);
    expect(choiceOf(reply).message.content).toBe('ok');
    expect(mock.calls).toHaveLength(1);
    expect(mock.inFlightPeak).toBe(1);
  });

  it('can be closed more than once', async () => {
    const mock = await start();
    await post(mock, chat());

    await mock.close();
    await expect(mock.close()).resolves.toBeUndefined();
  });
});
