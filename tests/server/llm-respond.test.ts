import { describe, expect, it, vi } from 'vitest';
import { LLM_ROUTES, type LlmStatus, type LlmSuccess, type ValidationIssue } from '@shared/index';
import { MOCK_CHAT_PATH, type MockLlm } from '../mock/llm-mock';
import {
  FRAUD_SCHEMA,
  expectFailure,
  labFixture,
  sampleChat,
  successOf,
  type LabResponse,
} from './helpers';

const fx = labFixture();
const RESPOND = LLM_ROUTES.respond;

const ok = (response: LabResponse): LlmSuccess => successOf<LlmSuccess>(response);
const wireBody = (mock: MockLlm, call = 0): Record<string, unknown> =>
  (mock.calls[call]?.body ?? {}) as Record<string, unknown>;
const structured = (extra: Record<string, unknown> = {}) =>
  sampleChat({
    format: { type: 'json_schema', name: 'fraud_verdict', schema: FRAUD_SCHEMA },
    ...extra,
  });
const reply = (message: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  id: 'chatcmpl-1',
  model: 'gpt-mock',
  choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', ...message } }],
  ...extra,
});

describe('an explicit Responses API endpoint', () => {
  const endpoint = 'https://chat.services.ai.azure.com/openai/v1/responses';
  const env = { LLM_ENDPOINT: endpoint, LLM_DEPLOYMENT: 'gpt-6-luna', LLM_API_KEY: 'test-key' };

  it('uses the configured route and deployment, sends a non-stored structured request, and reads assistant output only', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        model: 'chat-version',
        status: 'completed',
        output: [
          { type: 'reasoning', summary: [{ type: 'summary_text', text: 'Not the answer' }] },
          {
            type: 'message',
            role: 'assistant',
            content: [
              { type: 'output_text', text: '{"fraud":' },
              { type: 'output_text', text: 'true}' },
            ],
          },
        ],
        usage: { input_tokens: 82, output_tokens: 16, total_tokens: 98 },
      }),
    );
    const lab = await fx.lab({ env, deps: { fetchImpl } });
    const status = successOf<LlmStatus>(await lab.get(LLM_ROUTES.connection));
    expect(status).toMatchObject({ source: 'env', endpoint, warnings: [] });
    const messages = [
      { role: 'system', content: 'Use the schema.' },
      { role: 'user', content: 'Check the booking.' },
    ];
    const result = ok(await lab.post(RESPOND, structured({ messages, maxOutputTokens: 500 })));
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe(endpoint);
    expect(JSON.parse(String(init?.body))).toEqual({
      model: env.LLM_DEPLOYMENT,
      input: messages,
      store: false,
      max_output_tokens: 500,
      text: {
        format: { type: 'json_schema', name: 'fraud_verdict', schema: FRAUD_SCHEMA, strict: true },
      },
    });
    expect(result).toMatchObject({
      text: '{"fraud":true}',
      json: { fraud: true },
      model: { deployment: env.LLM_DEPLOYMENT, responseModel: 'chat-version' },
      finishReason: 'stop',
      usage: { inputTokens: 82, outputTokens: 16, totalTokens: 98 },
      warnings: [],
    });
  });

  it('reports truncated replies and does not treat a failed generation as an empty success', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          status: 'incomplete',
          incomplete_details: { reason: 'max_output_tokens' },
          output: [],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ status: 'failed', error: { message: 'Generation failed' }, output: [] }),
      );
    const lab = await fx.lab({ env, deps: { fetchImpl } });
    expect(ok(await lab.post(RESPOND, sampleChat()))).toMatchObject({
      finishReason: 'length',
      warnings: [expect.stringMatching(/token limit/)],
    });
    expectFailure(await lab.post(RESPOND, sampleChat()), 'upstream_error');
  });
});

describe('POST /api/llm/respond: the request to the service', () => {
  it('sends one chat completion to the v1 path with only the fields it needs', async () => {
    const { lab, mock } = await fx.llmConnected();

    ok(await lab.post(RESPOND, sampleChat()));

    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]?.method).toBe('POST');
    expect(mock.calls[0]?.path).toBe(MOCK_CHAT_PATH);
    expect(wireBody(mock)).toEqual({
      model: 'chat-dev',
      messages: [{ role: 'user', content: 'Is order A-1001 likely to be fraudulent?' }],
      max_completion_tokens: 4096,
    });
  });

  it('identifies itself and asks for JSON', async () => {
    const { lab, mock } = await fx.llmConnected();

    ok(await lab.post(RESPOND, sampleChat()));

    const headers = mock.calls[0]?.headers ?? {};
    expect(headers['content-type']).toBe('application/json');
    expect(headers.accept).toBe('application/json');
    expect(headers['user-agent']).toMatch(/^microsoft-decision-lab\//);
  });

  it('keeps every message in order with its role', async () => {
    const { lab, mock } = await fx.llmConnected();
    const messages = [
      { role: 'system', content: 'You are a fraud analyst.' },
      { role: 'user', content: 'Order A-1001?' },
      { role: 'assistant', content: 'It looks unusual.' },
      { role: 'user', content: 'Why?' },
    ];

    ok(await lab.post(RESPOND, { messages }));

    expect(wireBody(mock).messages).toEqual(messages);
  });

  it('uses the output limit of the request and no max_tokens', async () => {
    const { lab, mock } = await fx.llmConnected();

    ok(await lab.post(RESPOND, sampleChat({ maxOutputTokens: 1500 })));

    expect(wireBody(mock).max_completion_tokens).toBe(1500);
    expect(wireBody(mock)).not.toHaveProperty('max_tokens');
  });

  it('sends no temperature unless the request has one', async () => {
    const { lab, mock } = await fx.llmConnected();

    ok(await lab.post(RESPOND, sampleChat()));

    expect(wireBody(mock)).not.toHaveProperty('temperature');
  });

  it.each([0, 0.2, 2])('sends a temperature of %s when the request asks for it', async (value) => {
    const { lab, mock } = await fx.llmConnected();

    ok(await lab.post(RESPOND, sampleChat({ temperature: value })));

    expect(wireBody(mock).temperature).toBe(value);
  });

  it.each([16, 32_000])('accepts an output limit of %i', async (value) => {
    const { lab, mock } = await fx.llmConnected();

    ok(await lab.post(RESPOND, sampleChat({ maxOutputTokens: value })));

    expect(wireBody(mock).max_completion_tokens).toBe(value);
  });

  it('accepts the most messages the contract allows', async () => {
    const { lab, mock } = await fx.llmConnected();
    const messages = Array.from({ length: 40 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `Message ${index}`,
    }));

    ok(await lab.post(RESPOND, { messages }));

    expect(wireBody(mock).messages).toHaveLength(40);
  });

  it('keeps the label to itself', async () => {
    const { lab, mock } = await fx.llmConnected();

    ok(await lab.post(RESPOND, sampleChat({ meta: { label: 'Hybrid explanation' } })));

    expect(wireBody(mock)).not.toHaveProperty('meta');
    expect(mock.calls[0]?.rawBody).not.toContain('Hybrid explanation');
  });

  it('asks for strict structured output when the format is json_schema', async () => {
    const { lab, mock } = await fx.llmConnected();

    ok(await lab.post(RESPOND, structured()));

    expect(wireBody(mock).response_format).toEqual({
      type: 'json_schema',
      json_schema: { name: 'fraud_verdict', strict: true, schema: FRAUD_SCHEMA },
    });
  });

  it.each([{ format: undefined }, { format: { type: 'text' } }])(
    'sends no response_format for plain text (%j)',
    async ({ format }) => {
      const { lab, mock } = await fx.llmConnected();

      ok(await lab.post(RESPOND, sampleChat({ format })));

      expect(wireBody(mock)).not.toHaveProperty('response_format');
    },
  );
});

describe('POST /api/llm/respond: signing in', () => {
  it('sends the API key in the api-key header', async () => {
    const { lab, mock } = await fx.llmConnected();

    ok(await lab.post(RESPOND, sampleChat()));

    const headers = mock.calls[0]?.headers ?? {};
    expect(headers['api-key']).toBe('test-key');
    expect(headers).not.toHaveProperty('authorization');
  });

  it('sends an Entra ID token as a bearer token', async () => {
    const getToken = vi.fn(async (_scope: string) => ({
      token: 'fake-entra-token',
      expiresOnTimestamp: Date.now() + 3_600_000,
    }));
    const { lab, mock } = await fx.llmConnected({
      auth: { kind: 'entra' },
      lab: { deps: { credentialFactory: () => ({ getToken }) } },
    });

    ok(await lab.post(RESPOND, sampleChat()));

    const headers = mock.calls[0]?.headers ?? {};
    expect(headers.authorization).toBe('Bearer fake-entra-token');
    expect(headers).not.toHaveProperty('api-key');
  });
});

describe('POST /api/llm/respond: the answer', () => {
  it('returns the text with usage, both model names, timing and the finish reason', async () => {
    const { lab, mock } = await fx.llmConnected({ mock: { responseModel: 'gpt-4.1-2025-04-14' } });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    const promptTokens = Math.ceil((mock.calls[0]?.rawBody.length ?? 0) / 4);
    expect(body).toEqual({
      ok: true,
      text: 'ok',
      json: null,
      usage: { inputTokens: promptTokens, outputTokens: 1, totalTokens: promptTokens + 1 },
      timing: {
        upstreamMs: expect.any(Number),
        totalMs: expect.any(Number),
        attempts: 1,
        queuedMs: 0,
      },
      model: { deployment: 'chat-dev', responseModel: 'gpt-4.1-2025-04-14' },
      finishReason: 'stop',
      warnings: [],
    });
    expect(body.timing.totalMs).toBeGreaterThanOrEqual(body.timing.upstreamMs ?? Infinity);
  });

  it('passes the text through untouched', async () => {
    const { lab, mock } = await fx.llmConnected();
    const text = '  Line one\n\nLine two with “quotes”, an emoji 🚚 and <tags>  ';
    mock.replyNext({ content: text });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.text).toBe(text);
    expect(body.json).toBeNull();
  });

  it('does not read the text as JSON when the format is plain text', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ content: '{"fraudulent":true}' });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.json).toBeNull();
    expect(body.warnings).toEqual([]);
  });

  it('parses a structured reply into json and keeps the text', async () => {
    const { lab, mock } = await fx.llmConnected();
    const verdict = { fraudulent: false, confidence: 0.12, reason: 'Known customer' };
    mock.replyNext({ content: JSON.stringify(verdict) });

    const body = ok(await lab.post(RESPOND, structured()));

    expect(body.json).toEqual(verdict);
    expect(body.text).toBe(JSON.stringify(verdict));
    expect(body.warnings).toEqual([]);
  });

  it('reads a structured reply that is not an object', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ content: '[1, 2, 3]' });

    const body = ok(await lab.post(RESPOND, structured()));

    expect(body.json).toEqual([1, 2, 3]);
  });

  it('reports the model named in the reply, not the deployment', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ model: 'gpt-5-mini-2025-08-07' });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.model).toEqual({ deployment: 'chat-dev', responseModel: 'gpt-5-mini-2025-08-07' });
  });

  it('reports a null response model when the reply names none', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({
      raw: { choices: [{ index: 0, finish_reason: 'stop', message: { content: 'hi' } }] },
    });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.model).toEqual({ deployment: 'chat-dev', responseModel: null });
    expect(body.text).toBe('hi');
  });

  it('joins a reply that arrives in parts', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({
      raw: reply({
        content: [
          { type: 'text', text: 'Hello ' },
          { type: 'text', text: 'world' },
        ],
      }),
    });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.text).toBe('Hello world');
  });

  it('maps the token counts the service reports', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 } });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.usage).toEqual({ inputTokens: 11, outputTokens: 7, totalTokens: 18 });
  });

  it('adds the counts up when the service leaves out the total', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({
      raw: reply({ content: 'hi' }, { usage: { prompt_tokens: 11, completion_tokens: 7 } }),
    });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.usage).toEqual({ inputTokens: 11, outputTokens: 7, totalTokens: 18 });
  });

  it('reports null usage when the service sends none', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ usage: null });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.usage).toBeNull();
    expect(body.text).toBe('ok');
  });
});

describe('POST /api/llm/respond: replies that are not the usual shape', () => {
  it('keeps the text and warns when structured output is not valid JSON', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ content: 'The order looks fraudulent.' });

    const body = ok(await lab.post(RESPOND, structured()));

    expect(body.text).toBe('The order looks fraudulent.');
    expect(body.json).toBeNull();
    expect(body.warnings).toHaveLength(1);
  });

  it.each([[''], [null], ['   ']])('warns once about an empty reply (%j)', async (content) => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ content });

    const body = ok(await lab.post(RESPOND, structured()));

    expect(body.text).toBe(content ?? '');
    expect(body.json).toBeNull();
    expect(body.warnings).toHaveLength(1);
  });

  it('warns about an empty reply in plain text too', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ content: '' });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.text).toBe('');
    expect(body.warnings).toHaveLength(1);
  });

  it('counts a refusal as an answer without text and names it in a warning', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ refusal: 'I cannot help with that request.' });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.ok).toBe(true);
    expect(body.text).toBe('');
    expect(body.json).toBeNull();
    expect(body.warnings).toHaveLength(1);
    expect(body.warnings[0]).toContain('I cannot help with that request.');
  });

  it('adds no JSON warning on top of a refusal to a structured request', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ refusal: 'I cannot help with that request.' });

    const body = ok(await lab.post(RESPOND, structured()));

    expect(body.text).toBe('');
    expect(body.json).toBeNull();
    expect(body.warnings).toHaveLength(1);
  });

  it('warns when the reply was cut off at the token limit', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ content: 'The order looks fra', finishReason: 'length' });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.text).toBe('The order looks fra');
    expect(body.finishReason).toBe('length');
    expect(body.warnings).toHaveLength(1);
  });

  it('explains an empty reply that used the whole token limit differently', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ content: '', finishReason: 'length' });
    mock.replyNext({ content: '' });

    const exhausted = ok(await lab.post(RESPOND, sampleChat()));
    const plain = ok(await lab.post(RESPOND, sampleChat()));

    expect(exhausted.warnings).toHaveLength(1);
    expect(plain.warnings).toHaveLength(1);
    expect(exhausted.warnings[0]).not.toBe(plain.warnings[0]);
  });

  it('warns twice when a structured reply is cut off inside the JSON', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ content: '{"fraudulent": tr', finishReason: 'length' });

    const body = ok(await lab.post(RESPOND, structured()));

    expect(body.json).toBeNull();
    expect(body.warnings).toHaveLength(2);
  });

  it('passes on a content filter stop as a warning', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ content: 'Partial', finishReason: 'content_filter' });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(body.ok).toBe(true);
    expect(body.text).toBe('Partial');
    expect(body.finishReason).toBe('content_filter');
    expect(body.warnings).toHaveLength(1);
  });

  it.each([
    ['an object that is not a chat completion', { hello: 'world' }],
    ['no choices', { id: 'x', model: 'm', choices: [] }],
    ['a choice without a message', { model: 'm', choices: [{ index: 0, finish_reason: 'stop' }] }],
    ['a list', [1, 2, 3]],
  ])('rejects %s as invalid_response and keeps it for the details', async (_name, raw) => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ raw });

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'invalid_response');

    expect(error.attempts).toBe(1);
    expect(error.detail).toBe(JSON.stringify(raw));
    expect(lab.sleeps).toEqual([]);
  });

  it('rejects a success status with a body that is not JSON', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.replyNext({ raw: 'The service is warming up' });

    const error = expectFailure(await lab.post(RESPOND, sampleChat()), 'invalid_response');

    expect(error.status).toBe(200);
    expect(error.attempts).toBe(1);
  });
});

describe('POST /api/llm/respond: parameters the model does not accept', () => {
  it('asks again without the temperature when the model rejects one', async () => {
    const { lab, mock } = await fx.llmConnected({ mock: { rejectTemperature: true } });

    const body = ok(await lab.post(RESPOND, sampleChat({ temperature: 0.2 })));

    expect(mock.calls).toHaveLength(2);
    expect(wireBody(mock, 0).temperature).toBe(0.2);
    expect(wireBody(mock, 1)).not.toHaveProperty('temperature');
    expect(wireBody(mock, 1)).toMatchObject({ model: 'chat-dev', max_completion_tokens: 4096 });
    expect(body.text).toBe('ok');
    expect(body.warnings).toHaveLength(1);
    expect(body.timing.attempts).toBe(2);
    expect(lab.sleeps).toEqual([]);
  });

  it('has nothing to drop, and nothing to warn about, when no temperature was sent', async () => {
    const { lab, mock } = await fx.llmConnected({ mock: { rejectTemperature: true } });

    const body = ok(await lab.post(RESPOND, sampleChat()));

    expect(mock.calls).toHaveLength(1);
    expect(body.warnings).toEqual([]);
    expect(body.timing.attempts).toBe(1);
  });

  it('asks again without the output limit when the deployment rejects it', async () => {
    const { lab, mock } = await fx.llmConnected({ mock: { rejectMaxCompletionTokens: true } });

    const body = ok(await lab.post(RESPOND, sampleChat({ maxOutputTokens: 500 })));

    expect(mock.calls).toHaveLength(2);
    expect(wireBody(mock, 0).max_completion_tokens).toBe(500);
    expect(wireBody(mock, 1)).not.toHaveProperty('max_completion_tokens');
    expect(wireBody(mock, 1)).not.toHaveProperty('max_tokens');
    expect(body.warnings).toHaveLength(1);
    expect(body.timing.attempts).toBe(2);
  });

  it('drops both parameters, one at a time, when the deployment rejects both', async () => {
    const { lab, mock } = await fx.llmConnected({
      mock: { rejectTemperature: true, rejectMaxCompletionTokens: true },
    });

    const body = ok(await lab.post(RESPOND, sampleChat({ temperature: 0.5 })));

    expect(mock.calls).toHaveLength(3);
    expect(wireBody(mock, 2)).toEqual({ model: 'chat-dev', messages: wireBody(mock, 0).messages });
    expect(body.warnings).toHaveLength(2);
    expect(new Set(body.warnings).size).toBe(2);
    expect(body.timing.attempts).toBe(3);
  });

  it('keeps the warning with the structured result too', async () => {
    const { lab, mock } = await fx.llmConnected({ mock: { rejectTemperature: true } });

    const body = ok(await lab.post(RESPOND, structured({ temperature: 0 })));

    expect(body.json).toEqual({ fraudulent: true, confidence: 1, reason: 'sample' });
    expect(body.warnings).toHaveLength(1);
    expect(wireBody(mock, 1)).toHaveProperty('response_format');
  });

  it('asks only once for each parameter', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({
      status: 400,
      times: 5,
      body: {
        error: {
          message: "Unsupported value: 'temperature' does not support 0.2 with this model.",
          param: 'temperature',
          code: 'unsupported_value',
        },
      },
    });

    const error = expectFailure(
      await lab.post(RESPOND, sampleChat({ temperature: 0.2 })),
      'bad_request',
    );

    expect(mock.calls).toHaveLength(2);
    expect(error.attempts).toBe(2);
  });

  it('does not retry a 400 that is about something else', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({
      status: 400,
      body: { error: { message: 'The prompt is not acceptable.', code: 'invalid_prompt' } },
    });

    const error = expectFailure(
      await lab.post(RESPOND, sampleChat({ temperature: 0.2 })),
      'bad_request',
    );

    expect(mock.calls).toHaveLength(1);
    expect(error.attempts).toBe(1);
  });

  it('does not treat a complaint about max_tokens as one it can fix', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({
      status: 400,
      body: {
        error: {
          message:
            "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
          param: 'max_tokens',
          code: 'unsupported_parameter',
        },
      },
    });

    expectFailure(await lab.post(RESPOND, sampleChat()), 'bad_request');

    expect(mock.calls).toHaveLength(1);
  });

  it('recognises a complaint that names the parameter only in the message', async () => {
    const { lab, mock } = await fx.llmConnected();
    mock.failNext({
      status: 400,
      body: { error: { message: "Unrecognized request argument supplied: 'temperature'" } },
    });

    const body = ok(await lab.post(RESPOND, sampleChat({ temperature: 1 })));

    expect(mock.calls).toHaveLength(2);
    expect(wireBody(mock, 1)).not.toHaveProperty('temperature');
    expect(body.warnings).toHaveLength(1);
  });

  it('counts a transport retry and a parameter retry together', async () => {
    const { lab, mock } = await fx.llmConnected({ mock: { rejectTemperature: true } });
    mock.failNext({ status: 503 });

    const body = ok(await lab.post(RESPOND, sampleChat({ temperature: 0.2 })));

    expect(mock.calls).toHaveLength(3);
    expect(body.timing.attempts).toBe(3);
    expect(body.warnings).toHaveLength(1);
    expect(lab.sleeps).toEqual([8]);
  });
});

describe('POST /api/llm/respond: checking the request', () => {
  const tooMany = Array.from({ length: 41 }, () => ({ role: 'user', content: 'x' }));
  const BAD: [name: string, body: unknown, path: string][] = [
    ['no messages', {}, 'messages'],
    ['an empty message list', { messages: [] }, 'messages'],
    ['more than 40 messages', { messages: tooMany }, 'messages'],
    ['an unknown role', { messages: [{ role: 'tool', content: 'x' }] }, 'messages.0.role'],
    ['an empty message', { messages: [{ role: 'user', content: '' }] }, 'messages.0.content'],
    ['a message without content', { messages: [{ role: 'user' }] }, 'messages.0.content'],
    [
      'an unknown message field',
      { messages: [{ role: 'user', content: 'x', name: 'a' }] },
      'messages.0',
    ],
    ['a temperature above 2', sampleChat({ temperature: 2.5 }), 'temperature'],
    ['a negative temperature', sampleChat({ temperature: -0.1 }), 'temperature'],
    ['an output limit below 16', sampleChat({ maxOutputTokens: 15 }), 'maxOutputTokens'],
    ['an output limit above 32000', sampleChat({ maxOutputTokens: 32_001 }), 'maxOutputTokens'],
    ['a fractional output limit', sampleChat({ maxOutputTokens: 100.5 }), 'maxOutputTokens'],
    ['an unknown format', sampleChat({ format: { type: 'xml' } }), 'format'],
    [
      'a schema name with spaces',
      sampleChat({ format: { type: 'json_schema', name: 'bad name', schema: {} } }),
      'format.name',
    ],
    [
      'a json_schema format without a schema',
      sampleChat({ format: { type: 'json_schema', name: 'fraud' } }),
      'format.schema',
    ],
    ['an unknown field', sampleChat({ stream: true }), ''],
    ['an unknown label field', sampleChat({ meta: { tag: 'x' } }), 'meta'],
    ['a label that is too long', sampleChat({ meta: { label: 'x'.repeat(201) } }), 'meta.label'],
  ];

  it.each(BAD)('refuses %s without calling the service', async (_name, body, path) => {
    const { lab, mock } = await fx.llmConnected();

    const error = expectFailure(await lab.post(RESPOND, body), 'invalid_request');

    const issues: ValidationIssue[] = error.issues ?? [];
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((issue) => issue.severity === 'error')).toBe(true);
    expect(issues.every((issue) => issue.code.startsWith('schema.'))).toBe(true);
    expect(issues.some((issue) => issue.path === path || issue.path.startsWith(`${path}.`))).toBe(
      true,
    );
    expect(mock.calls).toHaveLength(0);
  });

  it('names an unknown field in the issue', async () => {
    const { lab } = await fx.llmConnected();

    const error = expectFailure(
      await lab.post(RESPOND, sampleChat({ stream: true })),
      'invalid_request',
    );

    expect(error.issues).toEqual([
      expect.objectContaining({ code: 'schema.unknown_field', path: '' }),
    ]);
  });

  it('refuses a body that is not an object', async () => {
    const { lab, mock } = await fx.llmConnected();

    const error = expectFailure(await lab.post(RESPOND, []), 'invalid_request');

    expect((error.issues ?? []).map((issue) => issue.code)).toEqual(['body.not_object']);
    expect(mock.calls).toHaveLength(0);
  });

  it('checks the request before it looks for a connection', async () => {
    const lab = await fx.lab();

    expectFailure(await lab.post(RESPOND, { messages: [] }), 'invalid_request');
    expectFailure(await lab.post(RESPOND, sampleChat()), 'not_configured');
  });
});
