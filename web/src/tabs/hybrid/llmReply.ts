import type { Answer, LlmSuccess, Question, SavedRunRow } from '@shared/index';
import { ANSWER_KEY, CONFIDENCE_KEY } from './llmPrompt';

/**
 * Turns the chat model's reply into the saved-run answer shapes, or says why it cannot be used. A reply that is
 * cut off, empty, refused or not in the requested structure is a failed row. It is never dropped or filled in.
 */

export type ReplyFailureKind = 'invalid' | 'refused' | 'truncated';

/**
 * Each unusable reply starts its message with one of these, so a saved run can be counted again later
 * (see `classifyRow`) without the file carrying anything beyond the standard row fields.
 */
export const FAILURE_MARKERS: Readonly<Record<ReplyFailureKind, string>> = {
  invalid: 'The reply could not be read',
  refused: 'No answer was given',
  truncated: 'The reply was cut off',
};

export type ReplyReading =
  | { ok: true; answers: Record<string, Answer> }
  | { ok: false; kind: ReplyFailureKind; message: string };

type ReplyInput = Pick<LlmSuccess, 'text' | 'json' | 'finishReason' | 'warnings'>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

// 1 - 0.9 is 0.09999999999999998 in floating point; a saved probability should read 0.1.
const tidy = (value: number): number => Math.round(value * 1e9) / 1e9;

const rejected = (kind: ReplyFailureKind, detail: string): ReplyReading => ({
  ok: false,
  kind,
  message: `${FAILURE_MARKERS[kind]}${detail}`,
});

const unreadable = (detail: string): ReplyReading => rejected('invalid', `: ${detail}`);

function parseText(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

type Reading<T> = { ok: true; value: T } | { ok: false; detail: string };

function readConfidence(name: string, value: unknown): Reading<number | null> {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { ok: false, detail: `the confidence for "${name}" is not a number.` };
  }
  return { ok: true, value };
}

function readOption(name: string, value: unknown, options: readonly string[]): Reading<string> {
  if (typeof value !== 'string')
    return { ok: false, detail: `the choice for "${name}" is missing or not text.` };
  const exact = options.find((option) => option === value);
  if (exact !== undefined) return { ok: true, value: exact };
  const wanted = value.trim().toLowerCase();
  const loose = options.find((option) => option.trim().toLowerCase() === wanted);
  if (loose !== undefined) return { ok: true, value: loose };
  return { ok: false, detail: `"${value}" is not one of the options for "${name}".` };
}

function readLevel(name: string, value: unknown, count: number): Reading<number> {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return { ok: false, detail: `the level for "${name}" is missing or not a whole number.` };
  }
  if (value < 0 || value >= count) {
    return {
      ok: false,
      detail: `level ${value} for "${name}" is outside 0 to ${Math.max(0, count - 1)}.`,
    };
  }
  return { ok: true, value };
}

function readAnswer(name: string, question: Question, raw: unknown): Reading<Answer> {
  if (!isRecord(raw))
    return { ok: false, detail: `the answer for "${name}" is missing or not an object.` };
  const confidence = readConfidence(name, raw[CONFIDENCE_KEY]);
  if (!confidence.ok) return confidence;

  switch (question.type) {
    case 'noul': {
      const answer = raw[ANSWER_KEY.noul];
      if (typeof answer !== 'boolean') {
        return { ok: false, detail: `the answer for "${name}" is not true or false.` };
      }
      // The model's own confidence in its answer, kept between a coin flip and certainty. No confidence means certain.
      const stated = confidence.value === null ? 1 : clamp(confidence.value, 0.5, 1);
      return { ok: true, value: { type: 'noul', probability: tidy(answer ? stated : 1 - stated) } };
    }
    case 'choice': {
      const options = Object.keys(question.criteria);
      const choice = readOption(name, raw[ANSWER_KEY.choice], options);
      if (!choice.ok) return choice;
      const probabilities: Record<string, number> = {};
      for (const option of options) probabilities[option] = option === choice.value ? 1 : 0;
      return {
        ok: true,
        value: {
          type: 'choice',
          choice: choice.value,
          confidence: confidence.value === null ? null : clamp(confidence.value, 0, 1),
          probabilities,
        },
      };
    }
    case 'score': {
      const count = question.criteria.length;
      const level = readLevel(name, raw[ANSWER_KEY.score], count);
      if (!level.ok) return level;
      return {
        ok: true,
        value: {
          type: 'score',
          score: level.value,
          confidence: confidence.value === null ? null : clamp(confidence.value, 0, 1),
          levels: question.criteria.map((description, index) => ({
            index,
            label: description.trim() === '' ? null : description,
            probability: index === level.value ? 1 : 0,
          })),
        },
      };
    }
  }
}

/**
 * Reads one reply against the task's questions. A reply that stopped at the token limit is not used even when
 * what arrived parses; an empty reply (a refusal or a filtered reply) says what the service reported.
 */
export function readChatReply(
  reply: ReplyInput,
  questions: Readonly<Record<string, Question>>,
): ReplyReading {
  if (reply.finishReason === 'length') {
    return rejected(
      'truncated',
      ' at the output token limit and was not used. Allow more reply tokens under Advanced.',
    );
  }
  if (reply.text.trim() === '') {
    const reason = reply.warnings.length > 0 ? reply.warnings.join(' ') : 'The reply was empty.';
    return rejected('refused', `. ${reason}`);
  }

  let value = reply.json;
  if (value === null || value === undefined) {
    const parsed = parseText(reply.text);
    if (!parsed.ok) return unreadable('it is not valid JSON.');
    value = parsed.value;
  }
  if (!isRecord(value)) return unreadable('it is not a JSON object.');

  const answers: Record<string, Answer> = {};
  for (const [name, question] of Object.entries(questions)) {
    if (!Object.hasOwn(value, name)) return unreadable(`it has no answer for "${name}".`);
    const answer = readAnswer(name, question, value[name]);
    if (!answer.ok) return unreadable(answer.detail);
    answers[name] = answer.value;
  }
  return { ok: true, answers };
}

export type RowOutcome = 'ok' | ReplyFailureKind | 'failed';

/**
 * How a chat-model row ended. A row with answers is `ok`. A row whose message starts with one of the
 * `FAILURE_MARKERS` (and has the `invalid_response` code) is an unusable reply of that kind. Any other failed
 * row never got a reply, for example a timeout or a rejected key.
 */
export function classifyRow(row: Pick<SavedRunRow, 'answers' | 'error'>): RowOutcome {
  if (row.answers) return 'ok';
  const error = row.error;
  if (error?.code !== 'invalid_response') return 'failed';
  for (const kind of ['truncated', 'refused', 'invalid'] as const) {
    if (error.message.startsWith(FAILURE_MARKERS[kind])) return kind;
  }
  return 'failed';
}
