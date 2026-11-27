import {
  RESPONSES_PATH,
  labError,
  truncate,
  type LabError,
  type LlmFormat,
  type LlmRequest,
  type Usage,
} from '@shared/index';
import { callDecision, type CallDecisionOptions, type FailedResponse } from './decision-client';

/** Reasoning models spend part of this budget on thinking, so the default leaves room for both. */
export const DEFAULT_MAX_OUTPUT_TOKENS = 4096;

type ChatBody = Record<string, unknown>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

const numberOf = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** The wire body. A temperature is sent only when asked for: several chat models reject any. */
export function toChatBody(request: LlmRequest, deployment: string): ChatBody {
  const body: ChatBody = {
    model: deployment,
    messages: request.messages.map(({ role, content }) => ({ role, content })),
    max_completion_tokens: request.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
  };
  if (request.format?.type === 'json_schema') {
    body.response_format = {
      type: 'json_schema',
      json_schema: { name: request.format.name, strict: true, schema: request.format.schema },
    };
  }
  if (request.temperature !== undefined) body.temperature = request.temperature;
  return body;
}

function toResponsesBody(request: LlmRequest, deployment: string): ChatBody {
  const body: ChatBody = {
    model: deployment,
    input: request.messages,
    max_output_tokens: request.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    store: false,
  };
  if (request.format?.type === 'json_schema') {
    body.text = { format: { ...request.format, strict: true } };
  }
  if (request.temperature !== undefined) body.temperature = request.temperature;
  return body;
}

export interface ChatReply {
  text: string;
  /** The parsed text when the format was `json_schema` and it was valid JSON; otherwise null. */
  json: unknown;
  usage: Usage | null;
  finishReason: string | null;
  responseModel: string | null;
  warnings: string[];
}

export type ChatParse = { ok: true; reply: ChatReply } | { ok: false; error: LabError };

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part: unknown) => (isRecord(part) ? textOf(part.text) : '')).join('');
}

function usageOf(raw: unknown): Usage | null {
  if (!isRecord(raw)) return null;
  const inputTokens = numberOf(raw.input_tokens) ?? numberOf(raw.prompt_tokens);
  if (inputTokens === undefined) return null;
  const outputTokens = numberOf(raw.output_tokens) ?? numberOf(raw.completion_tokens) ?? 0;
  return {
    inputTokens,
    outputTokens,
    totalTokens: numberOf(raw.total_tokens) ?? inputTokens + outputTokens,
  };
}

/** Reads a Chat Completions reply. Odd but legitimate replies (refusals, empty text) are not errors. */
export function parseChatReply(raw: unknown, format: LlmFormat | undefined): ChatParse {
  const choice =
    isRecord(raw) && Array.isArray(raw.choices) ? (raw.choices[0] as unknown) : undefined;
  const message = isRecord(choice) ? choice.message : undefined;
  if (!isRecord(raw) || !isRecord(choice) || !isRecord(message)) {
    return {
      ok: false,
      error: labError(
        'invalid_response',
        'The chat model answered, but not in the Chat Completions shape the lab expects.',
        {
          hint: 'Check that the deployment is a chat model and that the endpoint is the resource endpoint.',
          detail: truncate(JSON.stringify(raw) ?? '', 1000),
        },
      ),
    };
  }

  return finishReply(
    raw,
    format,
    contentText(message.content),
    textOf(message.refusal).trim(),
    textOf(choice.finish_reason) || null,
  );
}

function parseResponsesReply(raw: unknown, format: LlmFormat | undefined): ChatParse {
  if (isRecord(raw) && (raw.status === 'failed' || raw.status === 'cancelled' || raw.error)) {
    return {
      ok: false,
      error: labError('upstream_error', 'The chat service did not complete the response.', {
        detail: truncate(
          isRecord(raw.error) ? textOf(raw.error.message) : textOf(raw.status),
          1000,
        ),
      }),
    };
  }
  if (
    !isRecord(raw) ||
    !Array.isArray(raw.output) ||
    (raw.status !== 'completed' && raw.status !== 'incomplete')
  ) {
    return {
      ok: false,
      error: labError(
        'invalid_response',
        'Expected a completed or incomplete Responses API reply with an output array.',
      ),
    };
  }
  const texts: string[] = [];
  const refusals: string[] = [];
  for (const item of raw.output) {
    if (
      !isRecord(item) ||
      item.type !== 'message' ||
      item.role !== 'assistant' ||
      !Array.isArray(item.content)
    )
      continue;
    for (const part of item.content) {
      if (!isRecord(part)) continue;
      if (part.type === 'output_text') texts.push(textOf(part.text));
      if (part.type === 'refusal') refusals.push(textOf(part.refusal));
    }
  }
  const reason = isRecord(raw.incomplete_details) ? textOf(raw.incomplete_details.reason) : '';
  const finishReason =
    raw.status === 'completed'
      ? 'stop'
      : reason === 'max_output_tokens'
        ? 'length'
        : reason || 'incomplete';
  return finishReply(raw, format, texts.join(''), refusals.join(' ').trim(), finishReason);
}

function finishReply(
  raw: Record<string, unknown>,
  format: LlmFormat | undefined,
  content: string,
  refusal: string,
  finishReason: string | null,
): ChatParse {
  const warnings: string[] = [];
  const text = refusal ? '' : content;
  const empty = text.trim() === '';

  if (refusal) {
    warnings.push(`The chat model refused to answer: "${truncate(refusal, 300)}".`);
  } else if (finishReason === 'length') {
    warnings.push(
      empty
        ? 'The chat model reached its output token limit before it wrote a reply. Reasoning models spend that limit on thinking first, so allow more tokens.'
        : 'The reply was cut off at the output token limit.',
    );
  } else if (empty) {
    warnings.push('The chat model returned an empty reply.');
  }
  if (finishReason === 'content_filter') {
    warnings.push('The service content filter stopped or changed this reply.');
  }

  let json: unknown = null;
  if (format?.type === 'json_schema' && !empty) {
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      warnings.push(
        'The reply is not valid JSON, so it could not be read as the requested structure.',
      );
    }
  }

  return {
    ok: true,
    reply: {
      text,
      json,
      usage: usageOf(raw.usage),
      finishReason,
      responseModel: textOf(raw.model) || null,
      warnings,
    },
  };
}

interface ErrorInfo {
  code: string;
  innerCode: string;
  param: string;
  message: string;
}

/** The fields of an OpenAI/Azure style `{ error: { code, message, param, innererror } }` body. */
function readErrorInfo(text: string): ErrorInfo {
  const body = parseJson(text);
  const error: Record<string, unknown> = isRecord(body) && isRecord(body.error) ? body.error : {};
  const inner: Record<string, unknown> = isRecord(error.innererror) ? error.innererror : {};
  return {
    code: textOf(error.code).toLowerCase(),
    innerCode: textOf(inner.code).toLowerCase(),
    param: textOf(error.param).toLowerCase(),
    message: textOf(error.message),
  };
}

const isContentFilter = (info: ErrorInfo): boolean =>
  info.code === 'content_filter' ||
  info.innerCode === 'responsibleaipolicyviolation' ||
  /content management policy|content filter/i.test(info.message);

const isSchemaProblem = (info: ErrorInfo): boolean =>
  info.code === 'invalid_json_schema' ||
  info.param.startsWith('response_format') ||
  info.param.startsWith('text.format') ||
  /json_schema|response_format|additionalproperties/i.test(info.message);

const isTooLong = (info: ErrorInfo): boolean =>
  info.code === 'context_length_exceeded' ||
  /maximum context length|context length|too many tokens/i.test(info.message);

const FORBIDDEN_HINT =
  'Assign the Cognitive Services OpenAI User role on the chat resource (changes take up to 5 minutes to apply), or check its key access and network settings.';

/** Replaces the Decision flavoured copy of the shared mapping with chat model wording where it differs. */
export function chatFailure(error: LabError, response: FailedResponse | undefined): LabError {
  if (!response) return error;
  const info = readErrorInfo(response.text);
  switch (response.status) {
    case 403:
      return { ...error, hint: FORBIDDEN_HINT };
    case 404:
      return /deployment/i.test(`${info.code} ${info.message}`)
        ? {
            ...error,
            message: 'The chat deployment was not found (404).',
            hint: 'Use the deployment name exactly as Microsoft Foundry shows it; it is not always the model name.',
          }
        : {
            ...error,
            hint: 'Use the resource endpoint (https://<name>.openai.azure.com or https://<name>.services.ai.azure.com), not a project URL, and check the deployment name.',
          };
    case 400:
      if (isContentFilter(info)) {
        return {
          ...error,
          message: 'The service filtered this request (400).',
          hint: 'The content filter on the chat deployment blocked the prompt. Rephrase it, or review the filter settings in Microsoft Foundry.',
        };
      }
      if (isSchemaProblem(info)) {
        return {
          ...error,
          message: 'The service rejected the JSON schema for the reply (400).',
          hint: 'Structured output needs "additionalProperties": false on every object and every property listed in "required".',
        };
      }
      if (isTooLong(info)) {
        return {
          ...error,
          message: 'The request is longer than the chat model accepts (400).',
          hint: 'Shorten the prompt or the state it includes, then try again.',
        };
      }
      return {
        ...error,
        message: 'The chat model rejected the request (400).',
        hint: 'Check that the deployment is a chat model. The details say what the service objected to.',
      };
    default:
      return error;
  }
}

const DROPPABLE = ['temperature', 'max_completion_tokens'] as const;
type Droppable = (typeof DROPPABLE)[number];

const DROPPED_WARNING: Record<Droppable, string> = {
  temperature: 'This chat model does not accept a temperature, so the lab asked again without one.',
  max_completion_tokens:
    'This chat deployment does not accept max_completion_tokens, so the lab asked again without an output token limit.',
};

const UNSUPPORTED_CODES = new Set([
  'unsupported_parameter',
  'unsupported_value',
  'unknown_parameter',
]);
const COMPLAINT =
  'unsupported|unrecognized|unknown|not supported|does not support|only the default';
const NAMES = DROPPABLE.join('|');
const COMPLAINT_ANYWHERE = new RegExp(COMPLAINT, 'i');
const NAMED_AFTER = new RegExp(`(?:${COMPLAINT})[^.]*?\\b(${NAMES})\\b`, 'i');
const NAMED_BEFORE = new RegExp(`\\b(${NAMES})\\b[^.]*?(?:${COMPLAINT})`, 'i');

/** Which parameter we sent a 400 complained about, when it is one the lab can do without. */
function unsupportedParameter(info: ErrorInfo, sent: ChatBody): Droppable | undefined {
  const named = (name: string): Droppable | undefined =>
    DROPPABLE.find((candidate) => candidate === name.toLowerCase() && candidate in sent);
  if (info.param) {
    const complaint = UNSUPPORTED_CODES.has(info.code) || COMPLAINT_ANYWHERE.test(info.message);
    return complaint ? named(info.param) : undefined;
  }
  const match = NAMED_AFTER.exec(info.message) ?? NAMED_BEFORE.exec(info.message);
  return match?.[1] ? named(match[1]) : undefined;
}

export type CallChatOptions = Omit<CallDecisionOptions, 'body' | 'serviceLabel'> & {
  deployment: string;
  request: LlmRequest;
};

export type ChatOutcome =
  | { ok: true; reply: ChatReply; attempts: number; upstreamMs: number }
  | { ok: false; error: LabError; attempts: number; upstreamMs: number };

/**
 * Sends one chat completion. When the service answers 400 because it does not accept the temperature or
 * the output limit, asks again without that parameter, at most once each. `attempts` and `upstreamMs`
 * add up over all calls made. Never throws.
 */
export async function callChat(options: CallChatOptions): Promise<ChatOutcome> {
  const { deployment, request, ...transport } = options;
  const responses = transport.url.endsWith(RESPONSES_PATH);
  const body = responses ? toResponsesBody(request, deployment) : toChatBody(request, deployment);
  const warnings: string[] = [];
  let attempts = 0;
  let upstreamMs = 0;

  for (;;) {
    const outcome = await callDecision({ ...transport, body, serviceLabel: 'chat model' });
    attempts += outcome.attempts;
    upstreamMs += outcome.upstreamMs;

    if (outcome.ok) {
      const parsed = responses
        ? parseResponsesReply(outcome.raw, request.format)
        : parseChatReply(outcome.raw, request.format);
      if (!parsed.ok) {
        return { ok: false, error: { ...parsed.error, attempts }, attempts, upstreamMs };
      }
      const reply = { ...parsed.reply, warnings: [...warnings, ...parsed.reply.warnings] };
      return { ok: true, reply, attempts, upstreamMs };
    }

    const parameter =
      outcome.response?.status === 400
        ? unsupportedParameter(readErrorInfo(outcome.response.text), body)
        : undefined;
    if (parameter) {
      delete body[parameter];
      warnings.push(DROPPED_WARNING[parameter]);
      continue;
    }
    return {
      ok: false,
      error: { ...chatFailure(outcome.error, outcome.response), attempts },
      attempts,
      upstreamMs,
    };
  }
}
