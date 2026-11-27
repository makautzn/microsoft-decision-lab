import { createHash } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  DECISION_API_PATH,
  LIMITS,
  base64ToBytes,
  detectImageFormat,
  imageBudget,
  readImageSize,
} from '@shared/index';
import type { DecisionRequest } from '@shared/index';

export interface MockOptions {
  port?: number;
  /** Accepted `model` values. */
  deployments?: string[];
  apiKeys?: string[];
  bearerTokens?: string[];
  latencyMs?: number;
  responseModel?: string;
  questionKey?: 'instructions' | 'question' | 'either';
}

export interface MockCall {
  method: string;
  path: string;
  /** Lower-case header names. */
  headers: Record<string, string>;
  rawBody: string;
  body: unknown;
}

/** A number answers a noul question; an object is returned as the wire answer. */
export type AnswerSpec = number | Record<string, unknown>;

export interface FailPlan {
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

export interface MockDecision {
  /** Resource root, without the API path. */
  url: string;
  calls: MockCall[];
  readonly inFlight: number;
  readonly inFlightPeak: number;
  setLatency(ms: number): void;
  failNext(plan: FailPlan): void;
  redirectNext(location: string): void;
  answer(question: string, spec: AnswerSpec): void;
  reset(): void;
  close(): Promise<void>;
}

interface FastApiDetail {
  type: string;
  loc: (string | number)[];
  msg: string;
}

const TOKENS_PER_IMAGE = 256;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const round = (value: number, digits: number): number => Number(value.toFixed(digits));

/** Deterministic number in [0, 1) derived from a string. */
function unit(seed: string): number {
  return createHash('sha256').update(seed).digest().readUInt32BE(0) / 2 ** 32;
}

function normalise(weights: number[]): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => round(weight / total, 6));
}

const questionText = (question: Record<string, unknown>): string => {
  const text = question.instructions ?? question.question;
  return typeof text === 'string' ? text : '';
};

function buildAnswer(seed: string, question: Record<string, unknown>): Record<string, unknown> {
  switch (question.type) {
    case 'choice': {
      const options = Object.keys(question.criteria as Record<string, unknown>);
      const values = normalise(options.map((option) => 0.05 + unit(`${seed}|option|${option}`)));
      let best = 0;
      values.forEach((value, index) => {
        if (value > (values[best] ?? 0)) best = index;
      });
      return {
        type: 'choice',
        choice: options[best],
        probabilities: Object.fromEntries(options.map((option, index) => [option, values[index]])),
      };
    }
    case 'score': {
      const levels = question.criteria as string[];
      const values = normalise(
        levels.map((_level, index) => 0.05 + unit(`${seed}|level|${index}`)),
      );
      const score = values.reduce((sum, value, index) => sum + value * index, 0);
      return {
        type: 'score',
        score: round(score, 4),
        legend: Object.fromEntries(levels.map((label, index) => [String(index), label])),
        probabilities: Object.fromEntries(values.map((value, index) => [String(index), value])),
      };
    }
    default:
      return { type: 'noul', noul: round(0.03 + 0.94 * unit(`${seed}|noul`), 4) };
  }
}

function validateQuestions(questions: Record<string, unknown>, keyMode: string): FastApiDetail[] {
  const details: FastApiDetail[] = [];
  for (const [name, question] of Object.entries(questions)) {
    const at = ['questions', name];
    if (!isRecord(question)) {
      details.push({ type: 'model_type', loc: at, msg: 'Input should be a valid object' });
      continue;
    }
    const { type } = question;
    if (type !== 'noul' && type !== 'choice' && type !== 'score') {
      details.push({
        type: 'literal_error',
        loc: [...at, 'type'],
        msg: "Input should be 'noul', 'choice' or 'score'",
      });
      continue;
    }

    for (const key of ['instructions', 'question'] as const) {
      if (question[key] === undefined) continue;
      const forbidden = keyMode !== 'either' && keyMode !== key;
      if (forbidden)
        details.push({
          type: 'extra_forbidden',
          loc: [...at, key],
          msg: 'Extra inputs are not permitted',
        });
      else if (typeof question[key] !== 'string') {
        details.push({
          type: 'string_type',
          loc: [...at, key],
          msg: 'Input should be a valid string',
        });
      }
    }

    if (type === 'choice') {
      const { criteria } = question;
      if (!isRecord(criteria)) {
        details.push({
          type: 'dict_type',
          loc: [...at, 'criteria'],
          msg: 'A choice question needs its options as an object',
        });
      } else {
        const count = Object.keys(criteria).length;
        if (count < LIMITS.choiceOptions.min) {
          details.push({
            type: 'too_short',
            loc: [...at, 'criteria'],
            msg: 'A choice question needs at least one option',
          });
        } else if (count > LIMITS.choiceOptions.max) {
          details.push({
            type: 'too_long',
            loc: [...at, 'criteria'],
            msg: `At most ${LIMITS.choiceOptions.max} options are allowed`,
          });
        }
      }
    } else if (type === 'score') {
      const { criteria } = question;
      if (!Array.isArray(criteria) || criteria.some((level) => typeof level !== 'string')) {
        details.push({
          type: 'list_type',
          loc: [...at, 'criteria'],
          msg: 'A score question needs its levels as a list of strings',
        });
      } else if (criteria.length < LIMITS.scoreLevels.min) {
        details.push({
          type: 'too_short',
          loc: [...at, 'criteria'],
          msg: 'A score question needs at least one level',
        });
      } else if (criteria.length > LIMITS.scoreLevels.max) {
        details.push({
          type: 'too_long',
          loc: [...at, 'criteria'],
          msg: `At most ${LIMITS.scoreLevels.max} levels are allowed`,
        });
      }
    }
  }
  return details;
}

function validateImages(
  body: Record<string, unknown>,
  questions: DecisionRequest['questions'],
): FastApiDetail[] {
  const details: FastApiDetail[] = [];
  const { assets } = body;
  if (assets !== undefined && !isRecord(assets)) {
    return [{ type: 'dict_type', loc: ['assets'], msg: 'Input should be a valid object' }];
  }
  const declared = assets ?? {};

  for (const [name, asset] of Object.entries(declared)) {
    const at = ['assets', name];
    if (!isRecord(asset) || asset.type !== 'image') {
      details.push({ type: 'literal_error', loc: [...at, 'type'], msg: "Input should be 'image'" });
      continue;
    }
    if (asset.format !== 'png' && asset.format !== 'jpeg') {
      details.push({
        type: 'literal_error',
        loc: [...at, 'format'],
        msg: "Input should be 'png' or 'jpeg'",
      });
      continue;
    }
    const bytes = typeof asset.data_base64 === 'string' ? base64ToBytes(asset.data_base64) : null;
    if (!bytes) {
      details.push({
        type: 'value_error',
        loc: [...at, 'data_base64'],
        msg: 'Invalid base64-encoded image data',
      });
      continue;
    }
    const detected = detectImageFormat(bytes);
    if (!detected) {
      details.push({
        type: 'value_error',
        loc: [...at, 'data_base64'],
        msg: 'Unsupported image format: only PNG and JPEG are accepted',
      });
      continue;
    }
    if (detected !== asset.format) {
      details.push({
        type: 'value_error',
        loc: [...at, 'format'],
        msg: `The image bytes are ${detected}, not ${String(asset.format)}`,
      });
    }
    const size = readImageSize(bytes, detected);
    const { min, max } = LIMITS.imageSidePx;
    if (!size) {
      details.push({
        type: 'value_error',
        loc: [...at, 'data_base64'],
        msg: 'The image dimensions could not be read',
      });
    } else if ([size.width, size.height].some((side) => side < min || side > max)) {
      details.push({
        type: 'value_error',
        loc: [...at, 'data_base64'],
        msg: `The image is ${size.width}x${size.height} px; each side must be between ${min} and ${max} px`,
      });
    }
  }

  // A live deployment takes a reference to an image that is not attached and reads it as plain text.
  const request = { state: body.state as DecisionRequest['state'], questions };
  for (const budget of imageBudget(request)) {
    if (budget.over) {
      details.push({
        type: 'value_error',
        loc: ['questions', budget.question],
        msg: `The question renders ${budget.rendered} images; at most ${budget.limit} are allowed`,
      });
    }
  }
  return details;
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

export async function startMockDecision(options: MockOptions = {}): Promise<MockDecision> {
  const deployments = options.deployments ?? ['decision-dev'];
  const apiKeys = options.apiKeys ?? ['test-key'];
  const bearerTokens = options.bearerTokens ?? ['fake-entra-token'];
  const responseModel = options.responseModel ?? 'microsoft-decision-1.1';
  const keyMode = options.questionKey ?? 'either';
  const initialLatencyMs = options.latencyMs ?? 0;

  const calls: MockCall[] = [];
  const plans: { plan: FailPlan; remaining: number }[] = [];
  const overrides = new Map<string, AnswerSpec>();
  let latencyMs = initialLatencyMs;
  let inFlight = 0;
  let inFlightPeak = 0;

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

    if (req.method !== 'POST' || path.split('?')[0] !== DECISION_API_PATH) {
      reply(404, { detail: 'Not Found' });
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
        plan.body === undefined ? { detail: 'Injected failure' } : plan.body,
        plan.headers,
      );
      return;
    }

    if (!authorised(headers)) {
      reply(401, {
        error: { code: '401', message: 'Access denied: missing or invalid credentials.' },
      });
      return;
    }
    if (!isRecord(body)) {
      reply(400, { detail: 'The request body must be a JSON object.' });
      return;
    }
    if (body.state === undefined || body.state === null) {
      reply(400, { detail: 'The request needs a "state".' });
      return;
    }
    if (!isRecord(body.questions) || Object.keys(body.questions).length === 0) {
      reply(400, { detail: 'The request needs at least one question.' });
      return;
    }
    if (typeof body.model !== 'string' || !deployments.includes(body.model)) {
      reply(422, {
        detail: [
          {
            type: 'value_error',
            loc: ['body', 'model'],
            msg: 'The model is not a known deployment.',
          },
        ],
      });
      return;
    }

    const problems = validateQuestions(body.questions, keyMode);
    if (problems.length === 0) {
      problems.push(...validateImages(body, body.questions as DecisionRequest['questions']));
    }
    if (problems.length > 0) {
      reply(422, {
        detail: problems.map((problem) => ({ ...problem, loc: ['body', ...problem.loc] })),
      });
      return;
    }

    const stateJson = JSON.stringify(body.state);
    const answers: Record<string, unknown> = {};
    for (const [name, question] of Object.entries(
      body.questions as Record<string, Record<string, unknown>>,
    )) {
      const override = overrides.get(name);
      if (override !== undefined) {
        answers[name] = typeof override === 'number' ? { type: 'noul', noul: override } : override;
        continue;
      }
      answers[name] = buildAnswer(
        `${stateJson}\u0000${name}\u0000${questionText(question)}`,
        question,
      );
    }

    const imageCount = isRecord(body.assets) ? Object.keys(body.assets).length : 0;
    const inputTokens = Math.ceil(rawBody.length / 4) + TOKENS_PER_IMAGE * imageCount;
    reply(200, {
      model: responseModel,
      answers,
      usage: { input_tokens: inputTokens, output_tokens: 0, total_tokens: inputTokens },
    });
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(() => send(res, 500, { detail: 'Mock failure' }));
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
    redirectNext(location) {
      plans.push({ plan: { status: 302, body: '', headers: { location } }, remaining: 1 });
    },
    answer(question, spec) {
      overrides.set(question, spec);
    },
    reset() {
      calls.length = 0;
      plans.length = 0;
      overrides.clear();
      latencyMs = initialLatencyMs;
      inFlightPeak = inFlight;
    },
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
