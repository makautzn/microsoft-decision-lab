import { describe, expect, it } from 'vitest';
import { SavedRunSchema, type Question } from '../../shared/index';
import { makeSavedRun } from '../helpers/savedRun';
import { FAILURE_MARKERS, classifyRow, readChatReply } from '../../web/src/tabs/hybrid/llmReply';

const questions: Record<string, Question> = {
  fraud: { type: 'noul', instructions: 'Is this order fraudulent?' },
  route: {
    type: 'choice',
    criteria: { release: 'Ship as normal.', review: null, hold: 'Do not ship yet.' },
  },
  risk: { type: 'score', criteria: ['Low', 'Medium', 'High'] },
};

const good = {
  fraud: { answer: true, confidence: 0.8 },
  route: { choice: 'review', confidence: 0.6 },
  risk: { level: 2, confidence: 0.9 },
};

function reply(
  body: unknown,
  overrides: Partial<Parameters<typeof readChatReply>[0]> = {},
): Parameters<typeof readChatReply>[0] {
  return {
    text: JSON.stringify(body),
    json: body,
    finishReason: 'stop',
    warnings: [],
    ...overrides,
  };
}

const only = (question: Question, body: unknown) =>
  readChatReply(reply({ q: body }), { q: question });

describe('reading a chat-model reply', () => {
  it('maps each answer type into the saved-run shapes', () => {
    const reading = readChatReply(reply(good), questions);
    expect(reading).toEqual({
      ok: true,
      answers: {
        fraud: { type: 'noul', probability: 0.8 },
        route: {
          type: 'choice',
          choice: 'review',
          confidence: 0.6,
          probabilities: { release: 0, review: 1, hold: 0 },
        },
        risk: {
          type: 'score',
          score: 2,
          confidence: 0.9,
          levels: [
            { index: 0, label: 'Low', probability: 0 },
            { index: 1, label: 'Medium', probability: 0 },
            { index: 2, label: 'High', probability: 1 },
          ],
        },
      },
    });
  });

  it('keeps the order of the task, whatever order the reply used', () => {
    const reading = readChatReply(
      reply({ risk: good.risk, fraud: good.fraud, route: good.route }),
      questions,
    );
    expect(reading.ok && Object.keys(reading.answers)).toEqual(['fraud', 'route', 'risk']);
  });

  it('reads the text when the server could not parse it', () => {
    const reading = readChatReply(
      { text: JSON.stringify(good), json: null, finishReason: 'stop', warnings: [] },
      questions,
    );
    expect(reading.ok).toBe(true);
  });

  describe('the confidence of a yes or no answer', () => {
    const noul: Question = { type: 'noul' };
    const probability = (answer: boolean, confidence: unknown): number | null => {
      const reading = only(noul, { answer, confidence });
      const found = reading.ok ? reading.answers.q : undefined;
      return found?.type === 'noul' ? found.probability : null;
    };

    it('is the probability of yes for a yes and the rest for a no', () => {
      expect(probability(true, 0.8)).toBe(0.8);
      expect(probability(false, 0.8)).toBe(0.2);
      expect(probability(false, 0.9)).toBe(0.1);
    });

    it('is never below a coin flip, because the model chose that answer', () => {
      expect(probability(true, 0.2)).toBe(0.5);
      expect(probability(false, 0.2)).toBe(0.5);
      expect(probability(false, -3)).toBe(0.5);
    });

    it('is never above certainty', () => {
      expect(probability(true, 7)).toBe(1);
      expect(probability(false, 7)).toBe(0);
    });

    it('counts a missing confidence as certain', () => {
      expect(probability(true, undefined)).toBe(1);
      expect(probability(false, null)).toBe(0);
      const reading = readChatReply(reply({ q: { answer: false } }), { q: noul });
      expect(reading.ok && reading.answers.q).toEqual({ type: 'noul', probability: 0 });
    });

    it('rejects a confidence that is not a number', () => {
      const reading = only(noul, { answer: true, confidence: 'high' });
      expect(reading).toMatchObject({ ok: false, kind: 'invalid' });
      expect(!reading.ok && reading.message).toContain('"q"');
    });
  });

  describe('a choice answer', () => {
    const choice: Question = { type: 'choice', criteria: { release: 'Ship.', Review: null } };

    it('matches an option exactly, then ignoring case and spaces', () => {
      expect(only(choice, { choice: 'release', confidence: 0.5 })).toMatchObject({ ok: true });
      const loose = only(choice, { choice: '  review ', confidence: 0.5 });
      expect(loose.ok && loose.answers.q).toMatchObject({
        choice: 'Review',
        probabilities: { release: 0, Review: 1 },
      });
    });

    it('rejects a name that is not an option, rather than picking the nearest', () => {
      const reading = only(choice, { choice: 'refund', confidence: 0.5 });
      expect(reading).toMatchObject({ ok: false, kind: 'invalid' });
      expect(!reading.ok && reading.message).toContain('"refund"');
    });

    it('clamps the confidence to 0 to 1 and keeps a missing one missing', () => {
      const high = only(choice, { choice: 'release', confidence: 4 });
      expect(high.ok && high.answers.q).toMatchObject({ confidence: 1 });
      const none = only(choice, { choice: 'release' });
      expect(none.ok && none.answers.q).toMatchObject({ confidence: null });
    });
  });

  describe('a score answer', () => {
    const score: Question = { type: 'score', criteria: ['Low', ' ', 'High'] };

    it('is a whole level with a one-hot spread, and a blank level description has no label', () => {
      const reading = only(score, { level: 1, confidence: 0.4 });
      expect(reading.ok && reading.answers.q).toMatchObject({
        type: 'score',
        score: 1,
        confidence: 0.4,
        levels: [
          { index: 0, label: 'Low', probability: 0 },
          { index: 1, label: null, probability: 1 },
          { index: 2, label: 'High', probability: 0 },
        ],
      });
    });

    it('rejects a level outside the levels and one that is not whole', () => {
      for (const level of [3, -1, 1.5, '2', null]) {
        expect(only(score, { level, confidence: 0.5 })).toMatchObject({
          ok: false,
          kind: 'invalid',
        });
      }
    });
  });

  describe('a reply that cannot be used', () => {
    it('is invalid when the text is not JSON', () => {
      const reading = readChatReply(
        { text: 'Sure, here is my answer: yes', json: null, finishReason: 'stop', warnings: [] },
        questions,
      );
      expect(reading).toMatchObject({ ok: false, kind: 'invalid' });
      expect(!reading.ok && reading.message).toBe(
        `${FAILURE_MARKERS.invalid}: it is not valid JSON.`,
      );
    });

    it('is invalid when the JSON is not an object', () => {
      expect(readChatReply(reply([1, 2]), questions)).toMatchObject({ ok: false, kind: 'invalid' });
      expect(readChatReply(reply('yes'), questions)).toMatchObject({ ok: false, kind: 'invalid' });
    });

    it('is invalid when a question has no answer, and names the question', () => {
      const reading = readChatReply(reply({ fraud: good.fraud, route: good.route }), questions);
      expect(reading).toMatchObject({ ok: false, kind: 'invalid' });
      expect(!reading.ok && reading.message).toContain('"risk"');
    });

    it('is invalid when an answer has the wrong type', () => {
      const reading = readChatReply(
        reply({ ...good, fraud: { answer: 'yes', confidence: 0.9 } }),
        questions,
      );
      expect(reading).toMatchObject({ ok: false, kind: 'invalid' });
      expect(!reading.ok && reading.message).toContain('"fraud"');
      expect(readChatReply(reply({ ...good, fraud: true }), questions)).toMatchObject({
        ok: false,
        kind: 'invalid',
      });
    });

    it('is truncated when the reply stopped at the token limit, even if what arrived parses', () => {
      const reading = readChatReply(reply(good, { finishReason: 'length' }), questions);
      expect(reading).toMatchObject({ ok: false, kind: 'truncated' });
      expect(!reading.ok && reading.message.startsWith(FAILURE_MARKERS.truncated)).toBe(true);
      const empty = readChatReply(
        { text: '', json: null, finishReason: 'length', warnings: [] },
        questions,
      );
      expect(empty).toMatchObject({ ok: false, kind: 'truncated' });
    });

    it('is a refusal when there is no text, and carries what the service said', () => {
      const reading = readChatReply(
        {
          text: '',
          json: null,
          finishReason: 'stop',
          warnings: ['The chat model refused to answer: "I cannot help."'],
        },
        questions,
      );
      expect(reading).toMatchObject({ ok: false, kind: 'refused' });
      expect(!reading.ok && reading.message).toContain('I cannot help.');
      expect(!reading.ok && reading.message.startsWith(FAILURE_MARKERS.refused)).toBe(true);
    });

    it('is a refusal, with a reason, when the reply is simply empty', () => {
      const reading = readChatReply(
        { text: '  ', json: null, finishReason: 'stop', warnings: [] },
        questions,
      );
      expect(reading).toMatchObject({ ok: false, kind: 'refused' });
      expect(!reading.ok && reading.message).toContain('empty');
    });
  });
});

describe('telling the kinds of failed row apart', () => {
  const failed = (code: 'invalid_response' | 'timeout', message: string) => ({
    answers: null,
    error: { code, message },
  });

  it('counts a row with answers as ok', () => {
    expect(classifyRow({ answers: { fraud: { type: 'noul', probability: 0.5 } } })).toBe('ok');
  });

  it('recovers the kind of an unusable reply from the message every reader writes', () => {
    for (const kind of ['invalid', 'refused', 'truncated'] as const) {
      const text = readChatReply(
        kind === 'invalid'
          ? { text: 'x', json: null, finishReason: 'stop', warnings: [] }
          : kind === 'refused'
            ? { text: '', json: null, finishReason: 'stop', warnings: [] }
            : reply(good, { finishReason: 'length' }),
        questions,
      );
      expect(text.ok).toBe(false);
      if (!text.ok) expect(classifyRow(failed('invalid_response', text.message))).toBe(kind);
    }
  });

  it('calls any other failure a row that got no reply', () => {
    expect(classifyRow(failed('timeout', 'The request timed out.'))).toBe('failed');
    // The server uses this code too when the reply is not in the service's own shape.
    expect(
      classifyRow(failed('invalid_response', 'The service returned an unexpected shape.')),
    ).toBe('failed');
    expect(classifyRow({ answers: null })).toBe('failed');
  });

  it('survives saving and loading a run, because the message is a standard row field', () => {
    const run = makeSavedRun({
      rows: [
        {
          id: 'o1',
          record: { order_id: 'o1' },
          answers: null,
          error: { code: 'invalid_response', message: `${FAILURE_MARKERS.refused}. No text.` },
        },
      ],
    });
    const loaded = SavedRunSchema.parse(JSON.parse(JSON.stringify(run)));
    expect(loaded.rows[0] && classifyRow(loaded.rows[0])).toBe('refused');
  });
});
