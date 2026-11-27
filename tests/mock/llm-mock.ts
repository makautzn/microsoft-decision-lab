import http from 'node:http';
import type { AddressInfo } from 'node:net';

/** Written out here rather than imported from the server, so a change to the path under test is noticed. */
export const MOCK_CHAT_PATH = '/openai/v1/chat/completions';

export interface MockLlmOptions {
  port?: number;
  /** Accepted `model` values. */
  deployments?: string[];
  apiKeys?: string[];
  bearerTokens?: string[];
  latencyMs?: number;
  responseModel?: string;
  /** Behave like a reasoning model: a request that carries a temperature gets a 400. */
  rejectTemperature?: boolean;
  /** Behave like an older deployment: a request that carries max_completion_tokens gets a 400. */
  rejectMaxCompletionTokens?: boolean;
}

export interface MockLlmCall {
  method: string;
  path: string;
  /** Lower-case header names. */
  headers: Record<string, string>;
  rawBody: string;
  body: unknown;
}

export interface LlmReplySpec {
  /** The message text; the default is "ok", or a sample that fits the schema for json_schema. */
  content?: string | null;
  refusal?: string | null;
  finishReason?: string;
  /** Counts as the service would report them; null leaves `usage` out of the reply. */
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null;
  model?: string;
  /** Sent as the whole 200 body instead of a generated one; a string is sent as plain text. */
  raw?: unknown;
}

export interface LlmFailPlan {
  status?: number;
  /** A string is sent as is (text/plain); anything else as JSON. */
  body?: unknown;
  headers?: Record<string, string>;
  /** How many calls the plan applies to. Default 1. */
  times?: number;
  /** Drop the socket without answering. */
  destroy?: boolean;
  /** Never answer. */
  hang?: boolean;
}

export interface MockLlm {
  /** Resource root, without the API path. */
  url: string;
  calls: MockLlmCall[];
  readonly inFlight: number;
  readonly inFlightPeak: number;
  setLatency(ms: number): void;
  failNext(plan: LlmFailPlan): void;
  /** Shapes the next successful reply. */
  replyNext(spec: LlmReplySpec): void;
  reset(): void;
  close(): Promise<void>;
}

interface Rejection {
  status: number;
  body: unknown;
}

/** The only fields the lab is meant to send; anything else gets the 400 a real deployment gives. */
const KNOWN_FIELDS = new Set([
  'model',
  'messages',
  'max_completion_tokens',
  'response_format',
  'temperature',
]);
const ROLES = new Set(['system', 'user', 'assistant', 'developer']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const invalid = (message: string, param: string | null, code: string | null = null): Rejection => ({
  status: 400,
  body: { error: { message, type: 'invalid_request_error', param, code } },
});

/** Structured output in strict mode: every object closes its properties and requires all of them. */
function strictSchemaProblem(schema: unknown, path = 'root'): string | null {
  if (!isRecord(schema)) return null;
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  if (types.includes('object') || isRecord(schema.properties)) {
    if (schema.additionalProperties !== false) {
      return `'additionalProperties' is required to be supplied and to be false (at ${path}).`;
    }
    const required = Array.isArray(schema.required) ? schema.required : [];
    const missing = Object.keys(isRecord(schema.properties) ? schema.properties : {}).filter(
      (key) => !required.includes(key),
    );
    if (missing.length > 0) {
      return `'required' is required to list every property; missing ${missing.join(', ')} (at ${path}).`;
    }
  }
  const children: [string, unknown][] = [];
  if (isRecord(schema.properties)) {
    for (const [key, child] of Object.entries(schema.properties)) {
      children.push([`${path}.${key}`, child]);
    }
  }
  if (schema.items !== undefined) children.push([`${path}[]`, schema.items]);
  for (const keyword of ['anyOf', 'oneOf', 'allOf'] as const) {
    const variants = schema[keyword];
    if (Array.isArray(variants)) variants.forEach((child) => children.push([path, child]));
  }
  for (const [childPath, child] of children) {
    const problem = strictSchemaProblem(child, childPath);
    if (problem) return problem;
  }
  return null;
}

/** A value that satisfies the schema, so a json_schema reply is parseable without scripting it. */
function sampleFor(schema: unknown, depth = 0): unknown {
  if (!isRecord(schema) || depth > 8) return null;
  if ('const' in schema) return schema.const;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
  for (const keyword of ['anyOf', 'oneOf'] as const) {
    const variants = schema[keyword];
    if (Array.isArray(variants) && variants.length > 0) {
      const pick = variants.find((variant) => !(isRecord(variant) && variant.type === 'null'));
      return sampleFor(pick ?? variants[0], depth + 1);
    }
  }
  const type = Array.isArray(schema.type)
    ? (schema.type.find((candidate) => candidate !== 'null') ?? 'null')
    : schema.type;
  switch (type) {
    case 'object':
      return Object.fromEntries(
        Object.entries(isRecord(schema.properties) ? schema.properties : {}).map(([key, child]) => [
          key,
          sampleFor(child, depth + 1),
        ]),
      );
    case 'array':
      return [sampleFor(schema.items, depth + 1)];
    case 'integer':
    case 'number':
      return typeof schema.minimum === 'number' ? schema.minimum : 1;
    case 'boolean':
      return true;
    case 'null':
      return null;
    default:
      return 'sample';
  }
}

function validate(body: Record<string, unknown>, options: MockLlmOptions): Rejection | null {
  for (const key of Object.keys(body)) {
    if (!KNOWN_FIELDS.has(key)) {
      return invalid(`Unrecognized request argument supplied: ${key}`, null);
    }
  }

  const { messages } = body;
  const validMessages =
    Array.isArray(messages) &&
    messages.length > 0 &&
    messages.every(
      (message: unknown) =>
        isRecord(message) &&
        typeof message.role === 'string' &&
        ROLES.has(message.role) &&
        (typeof message.content === 'string' || Array.isArray(message.content)),
    );
  if (!validMessages) {
    return invalid(
      "'messages' must be a non-empty array of { role, content } objects.",
      'messages',
    );
  }

  if (options.rejectMaxCompletionTokens && body.max_completion_tokens !== undefined) {
    return invalid('Unrecognized request argument supplied: max_completion_tokens', null);
  }
  const limit = body.max_completion_tokens;
  if (limit !== undefined && !(Number.isInteger(limit) && (limit as number) > 0)) {
    return invalid(
      "Invalid type for 'max_completion_tokens': expected a positive integer.",
      'max_completion_tokens',
      'invalid_type',
    );
  }

  if (body.temperature !== undefined) {
    if (options.rejectTemperature) {
      return invalid(
        `Unsupported value: 'temperature' does not support ${String(body.temperature)} with this model. Only the default (1) value is supported.`,
        'temperature',
        'unsupported_value',
      );
    }
    const { temperature } = body;
    if (typeof temperature !== 'number' || temperature < 0 || temperature > 2) {
      return invalid(
        "Invalid 'temperature': expected a number between 0 and 2.",
        'temperature',
        'invalid_value',
      );
    }
  }

  const format = body.response_format;
  if (format !== undefined) {
    if (
      !isRecord(format) ||
      !['text', 'json_object', 'json_schema'].includes(String(format.type))
    ) {
      return invalid("Invalid 'response_format.type'.", 'response_format.type', 'invalid_value');
    }
    if (format.type === 'json_schema') {
      const spec = format.json_schema;
      if (!isRecord(spec) || typeof spec.name !== 'string' || !isRecord(spec.schema)) {
        return invalid(
          "'response_format.json_schema' needs a name and a schema.",
          'response_format.json_schema',
          'invalid_json_schema',
        );
      }
      const problem = spec.strict === true ? strictSchemaProblem(spec.schema) : null;
      if (problem) {
        return invalid(
          `Invalid schema for response_format '${spec.name}': ${problem}`,
          'response_format',
          'invalid_json_schema',
        );
      }
    }
  }
  return null;
}

function lowerCaseHeaders(raw: http.IncomingHttpHeaders): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (value !== undefined)
      headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  }
  return headers;
}

async function readBody(req: http.IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  try {
    for await (const chunk of req) chunks.push(chunk as Buffer);
  } catch {
    return null;
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function startMockLlm(options: MockLlmOptions = {}): Promise<MockLlm> {
  const deployments = options.deployments ?? ['chat-dev'];
  const apiKeys = options.apiKeys ?? ['test-key'];
  const bearerTokens = options.bearerTokens ?? ['fake-entra-token'];
  const responseModel = options.responseModel ?? 'gpt-mock-2025-01-01';
  const initialLatencyMs = options.latencyMs ?? 0;

  const calls: MockLlmCall[] = [];
  const plans: { plan: LlmFailPlan; remaining: number }[] = [];
  const replies: LlmReplySpec[] = [];
  let latencyMs = initialLatencyMs;
  let inFlight = 0;
  let inFlightPeak = 0;
  let served = 0;

  const send = (
    res: http.ServerResponse,
    status: number,
    body: unknown,
    headers: Record<string, string> = {},
  ): void => {
    if (res.headersSent || res.destroyed) return;
    const text = typeof body === 'string';
    res.writeHead(status, {
      'content-type': text ? 'text/plain; charset=utf-8' : 'application/json',
      ...headers,
    });
    res.end(text ? body : JSON.stringify(body));
  };

  const authorised = (headers: Record<string, string>): boolean => {
    const bearer = /^Bearer\s+(.+)$/i.exec(headers.authorization ?? '')?.[1];
    if (bearer !== undefined && bearerTokens.includes(bearer)) return true;
    const key = headers['api-key'];
    return key !== undefined && apiKeys.includes(key);
  };

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    inFlight++;
    inFlightPeak = Math.max(inFlightPeak, inFlight);
    let released = false;
    // A request stops counting as soon as it is answered, not when the socket closes, so the peak
    // never includes a request the client has already received a response for.
    const release = (): void => {
      if (released) return;
      released = true;
      inFlight--;
    };
    let closed = false;
    res.on('close', () => {
      closed = true;
      release();
    });
    const reply = (status: number, body: unknown, headers?: Record<string, string>): void => {
      release();
      send(res, status, body, headers);
    };

    const rawBody = await readBody(req);
    if (rawBody === null) return;

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      body = undefined;
    }
    const headers = lowerCaseHeaders(req.headers);
    const path = req.url ?? '';
    calls.push({ method: req.method ?? '', path, headers, rawBody, body });

    if (req.method !== 'POST' || path.split('?')[0] !== MOCK_CHAT_PATH) {
      reply(404, { error: { code: '404', message: 'Resource not found' } });
      return;
    }

    if (latencyMs > 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, latencyMs);
        res.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    if (closed) return;

    const next = plans[0];
    if (next) {
      next.remaining -= 1;
      if (next.remaining <= 0) plans.shift();
      const { plan } = next;
      if (plan.hang) return;
      if (plan.destroy) {
        req.socket.destroy();
        return;
      }
      reply(
        plan.status ?? 500,
        plan.body === undefined
          ? { error: { code: 'InternalServerError', message: 'Injected failure' } }
          : plan.body,
        plan.headers,
      );
      return;
    }

    if (!authorised(headers)) {
      reply(401, {
        error: {
          code: '401',
          message:
            'Access denied due to invalid subscription key or wrong API endpoint. Make sure to provide a valid key for an active subscription and use a correct regional API endpoint for your resource.',
        },
      });
      return;
    }
    if (!isRecord(body)) {
      reply(400, invalid('The request body must be a JSON object.', null).body);
      return;
    }
    if (typeof body.model !== 'string' || !deployments.includes(body.model)) {
      reply(404, {
        error: {
          code: 'DeploymentNotFound',
          message:
            'The API deployment for this resource does not exist. If you created the deployment within the last 5 minutes, please wait a moment and try again.',
        },
      });
      return;
    }
    const rejection = validate(body, options);
    if (rejection) {
      reply(rejection.status, rejection.body);
      return;
    }

    const spec = replies.shift() ?? {};
    if (spec.raw !== undefined) {
      reply(200, spec.raw);
      return;
    }

    const format = body.response_format;
    const schema =
      isRecord(format) && format.type === 'json_schema' && isRecord(format.json_schema)
        ? format.json_schema.schema
        : undefined;
    const content =
      spec.content !== undefined
        ? spec.content
        : spec.refusal
          ? null
          : schema
            ? JSON.stringify(sampleFor(schema))
            : 'ok';
    const promptTokens = Math.ceil(rawBody.length / 4);
    const completionTokens = Math.max(1, Math.ceil((content ?? '').length / 4));
    const usage =
      spec.usage === null
        ? undefined
        : {
            prompt_tokens: promptTokens,
            completion_tokens: completionTokens,
            total_tokens: promptTokens + completionTokens,
            ...spec.usage,
          };
    served += 1;
    reply(200, {
      id: `chatcmpl-mock-${served}`,
      object: 'chat.completion',
      created: 1_700_000_000,
      model: spec.model ?? responseModel,
      choices: [
        {
          index: 0,
          finish_reason: spec.finishReason ?? 'stop',
          message: { role: 'assistant', content, refusal: spec.refusal ?? null },
        },
      ],
      ...(usage ? { usage } : {}),
    });
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(() => send(res, 500, { error: { message: 'Mock failure' } }));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    get inFlight() {
      return inFlight;
    },
    get inFlightPeak() {
      return inFlightPeak;
    },
    setLatency(ms) {
      latencyMs = ms;
    },
    failNext(plan) {
      plans.push({ plan, remaining: Math.max(1, plan.times ?? 1) });
    },
    replyNext(spec) {
      replies.push(spec);
    },
    reset() {
      calls.length = 0;
      plans.length = 0;
      replies.length = 0;
      latencyMs = initialLatencyMs;
      inFlightPeak = inFlight;
    },
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
