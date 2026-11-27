import {
  stateForRecord,
  type DatasetRecord,
  type DecisionState,
  type EvalTask,
  type LlmFormat,
  type LlmMessage,
  type LlmRequest,
  type Question,
} from '@shared/index';
import { formatInteger } from '../../format';

/**
 * What the chat model is asked. The questions and the case text are the ones Decision gets, so the two models
 * see the same information. The reply format is a strict JSON schema with one object per question.
 */

export type JsonSchema = Record<string, unknown>;

export const CHAT_SCHEMA_NAME = 'chat_model_answers';
export const CONFIDENCE_KEY = 'confidence';
/** The property that holds each question type's answer. */
export const ANSWER_KEY = { noul: 'answer', choice: 'choice', score: 'level' } as const;

export const MAX_SYSTEM_PROMPT_LENGTH = 4000;
export const MIN_REPLY_TOKENS = 16;
export const MAX_REPLY_TOKENS = 32_000;

export const DEFAULT_SYSTEM_PROMPT = [
  'You answer questions about one case at a time.',
  'Read the case and answer every question in the format you are given.',
  'Give a confidence between 0 and 1 with each answer.',
  'Use only what the case says.',
].join(' ');

const CONFIDENCE_DESCRIPTION = 'How confident you are in this answer, from 0 to 1.';

const objectSchema = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

// Strict structured output rejects minimum and maximum, so the schema describes the 0 to 1 range in words and the reader clamps.
function questionSchema(question: Question): JsonSchema {
  const confidence: JsonSchema = { type: 'number', description: CONFIDENCE_DESCRIPTION };
  switch (question.type) {
    case 'noul':
      return objectSchema({
        [ANSWER_KEY.noul]: { type: 'boolean', description: 'True or false.' },
        [CONFIDENCE_KEY]: confidence,
      });
    case 'choice': {
      const options = Object.keys(question.criteria);
      return objectSchema({
        [ANSWER_KEY.choice]:
          options.length > 0
            ? { type: 'string', enum: options, description: 'The one option that fits best.' }
            : { type: 'string' },
        [CONFIDENCE_KEY]: confidence,
      });
    }
    case 'score': {
      const count = question.criteria.length;
      return objectSchema({
        [ANSWER_KEY.score]:
          count > 0
            ? {
                type: 'integer',
                enum: Array.from({ length: count }, (_unused, index) => index),
                description: `The level that fits best, from 0 to ${count - 1}.`,
              }
            : { type: 'integer' },
        [CONFIDENCE_KEY]: confidence,
      });
    }
  }
}

/** One object property per question, every property required and nothing else allowed. */
export function buildAnswerSchema(questions: Readonly<Record<string, Question>>): JsonSchema {
  const properties: Record<string, JsonSchema> = {};
  for (const [name, question] of Object.entries(questions))
    properties[name] = questionSchema(question);
  return objectSchema(properties);
}

export function buildChatFormat(questions: Readonly<Record<string, Question>>): LlmFormat {
  return { type: 'json_schema', name: CHAT_SCHEMA_NAME, schema: buildAnswerSchema(questions) };
}

const present = (text: string | null | undefined): text is string =>
  typeof text === 'string' && text.trim() !== '';

function describeQuestion(name: string, question: Question): string {
  const lines: string[] = [];
  switch (question.type) {
    case 'noul':
      lines.push(`Question "${name}" (true or false)`);
      break;
    case 'choice':
      lines.push(`Question "${name}" (choose one option)`);
      break;
    case 'score':
      lines.push(`Question "${name}" (choose one level)`);
      break;
  }
  if (present(question.instructions)) lines.push(question.instructions.trim());
  switch (question.type) {
    case 'noul':
      if (present(question.criteria?.true))
        lines.push(`True when: ${question.criteria.true.trim()}`);
      if (present(question.criteria?.false))
        lines.push(`False when: ${question.criteria.false.trim()}`);
      break;
    case 'choice': {
      const options = Object.entries(question.criteria);
      if (options.length > 0) {
        lines.push('Options:');
        for (const [option, description] of options) {
          lines.push(present(description) ? `- ${option}: ${description.trim()}` : `- ${option}`);
        }
      }
      break;
    }
    case 'score':
      if (question.criteria.length > 0) {
        lines.push('Levels:');
        question.criteria.forEach((description, index) => {
          lines.push(present(description) ? `- ${index}: ${description.trim()}` : `- ${index}`);
        });
      }
      break;
  }
  return lines.join('\n');
}

/** The questions as a task description: the same instructions and criteria Decision receives. */
export function describeQuestions(questions: Readonly<Record<string, Question>>): string {
  return Object.entries(questions)
    .map(([name, question]) => describeQuestion(name, question))
    .join('\n\n');
}

/** The case text. A text state is sent as written; a list or an object is sent as indented JSON. */
export function renderState(state: DecisionState): string {
  return typeof state === 'string' ? state : JSON.stringify(state, null, 2);
}

export function buildUserMessage(
  questions: Readonly<Record<string, Question>>,
  state: DecisionState,
): string {
  return [
    'Answer each question about the case below.',
    describeQuestions(questions),
    `Case:\n${renderState(state)}`,
  ]
    .filter((block) => block !== '')
    .join('\n\n');
}

export interface ChatPromptSettings {
  /** Sent as the system message. Blank sends no system message. */
  systemPrompt: string;
  /** Left to the server's default when null or missing. */
  maxOutputTokens?: number | null;
  /** The run's name, sent as the request's label. */
  label?: string;
}

const MAX_LABEL_LENGTH = 200;

export function buildLlmRequest(
  task: Pick<EvalTask, 'questions'>,
  state: DecisionState,
  settings: ChatPromptSettings,
): LlmRequest {
  const system = settings.systemPrompt.trim();
  const messages: LlmMessage[] = [];
  if (system !== '') messages.push({ role: 'system', content: system });
  messages.push({ role: 'user', content: buildUserMessage(task.questions, state) });
  const label = settings.label?.trim().slice(0, MAX_LABEL_LENGTH) ?? '';
  return {
    messages,
    format: buildChatFormat(task.questions),
    ...(settings.maxOutputTokens != null ? { maxOutputTokens: settings.maxOutputTokens } : {}),
    ...(label !== '' ? { meta: { label } } : {}),
  };
}

export type RequestPreview = { ok: true; request: LlmRequest } | { ok: false; problem: string };

/** The exact request one record would send, or why none can be built for it. */
export function previewRequest(
  task: Pick<EvalTask, 'questions' | 'stateMode' | 'stateTemplate' | 'stateFields'>,
  record: DatasetRecord,
  settings: ChatPromptSettings,
): RequestPreview {
  const { state, missing } = stateForRecord(task, record);
  if (missing.length > 0) {
    const columns = missing.map((name) => `"${name}"`).join(', ');
    return {
      ok: false,
      problem: `The record has no column ${columns}, so no request can be built.`,
    };
  }
  if (typeof state === 'string' && state.trim() === '') {
    return {
      ok: false,
      problem: 'The state comes out empty for this record, so no request can be built.',
    };
  }
  return { ok: true, request: buildLlmRequest(task, state, settings) };
}

export type ReplyTokensReading =
  { ok: true; value: number | null } | { ok: false; message: string };

/** Reads the optional reply length typed under Advanced. Blank means the server's default. */
export function readReplyTokens(text: string): ReplyTokensReading {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: true, value: null };
  const value = Number(trimmed.replaceAll(',', ''));
  if (!Number.isInteger(value) || value < MIN_REPLY_TOKENS || value > MAX_REPLY_TOKENS) {
    return {
      ok: false,
      message: `Enter a whole number from ${MIN_REPLY_TOKENS} to ${formatInteger(MAX_REPLY_TOKENS)}, or leave it blank.`,
    };
  }
  return { ok: true, value };
}
