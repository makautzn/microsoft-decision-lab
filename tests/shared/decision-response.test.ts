import { describe, expect, it } from 'vitest';
import {
  answerHeadline,
  checkAnswersAgainstRequest,
  choiceMargin,
  normalizedScore,
  parseDecisionResponse,
  rankedOptions,
  topProbability,
  type ChoiceAnswer,
  type DecisionRequest,
  type DecisionResult,
  type ScoreAnswer,
} from '@shared/index';

const response = {
  model: 'microsoft-decision-1.1',
  answers: {
    is_urgent: { type: 'noul', noul: 0.93 },
    topic: {
      type: 'choice',
      choice: 'billing',
      probabilities: { billing: 0.8, delivery: 0.15, cannot_tell: 0.05 },
    },
    anger: {
      type: 'score',
      score: 1.7,
      legend: { '0': 'Calm', '1': 'Annoyed', '2': 'Upset', '3': 'Furious' },
      probabilities: { '0': 0.05, '1': 0.35, '2': 0.5, '3': 0.1 },
    },
  },
  usage: { input_tokens: 142, output_tokens: 0, total_tokens: 142 },
};

function ok(raw: unknown): DecisionResult {
  const outcome = parseDecisionResponse(raw);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.result;
}

describe('parseDecisionResponse', () => {
  it('reads all three answer types and the usage block', () => {
    const outcome = parseDecisionResponse(response);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.warnings).toEqual([]);
    expect(outcome.result.model).toBe('microsoft-decision-1.1');
    expect(outcome.result.usage).toEqual({ inputTokens: 142, outputTokens: 0, totalTokens: 142 });
    expect(outcome.result.answers.is_urgent).toEqual({ type: 'noul', probability: 0.93 });
    expect(outcome.result.answers.topic).toMatchObject({
      type: 'choice',
      choice: 'billing',
      confidence: 0.8,
    });
    expect(outcome.result.answers.anger).toMatchObject({ type: 'score', score: 1.7 });
  });

  it('turns score legends and probabilities into ordered levels', () => {
    const anger = ok(response).answers.anger as ScoreAnswer;
    expect(anger.levels.map((level) => level.index)).toEqual([0, 1, 2, 3]);
    expect(anger.levels[2]).toEqual({ index: 2, label: 'Upset', probability: 0.5 });
  });

  it('accepts probability as an alias of noul', () => {
    expect(ok({ answers: { q: { type: 'noul', probability: 0.2 } } }).answers.q).toEqual({
      type: 'noul',
      probability: 0.2,
    });
  });

  it('infers the answer type when the service leaves it out', () => {
    const result = ok({
      answers: { a: { noul: 0.5 }, b: { choice: 'x', probabilities: { x: 1 } }, c: { score: 1 } },
    });
    expect(Object.values(result.answers).map((answer) => answer.type)).toEqual([
      'noul',
      'choice',
      'score',
    ]);
  });

  it('refuses a noul value that looks like a percentage', () => {
    const outcome = parseDecisionResponse({ answers: { q: { type: 'noul', noul: 93 } } });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toContain('percentages');
  });

  it('clamps tiny floating point overshoot instead of failing', () => {
    expect(ok({ answers: { q: { type: 'noul', noul: 1.0000001 } } }).answers.q).toEqual({
      type: 'noul',
      probability: 1,
    });
  });

  it('warns, but still answers, when choice probabilities do not add up', () => {
    const outcome = parseDecisionResponse({
      answers: { c: { type: 'choice', choice: 'a', probabilities: { a: 0.5, b: 0.2 } } },
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.warnings.join(' ')).toContain('sum to 0.700');
  });

  it('tolerates rounding in choice probabilities', () => {
    const outcome = parseDecisionResponse({
      answers: { c: { type: 'choice', choice: 'a', probabilities: { a: 0.61, b: 0.4 } } },
      usage: { input_tokens: 1, output_tokens: 0 },
    });
    expect(outcome.warnings).toEqual([]);
  });

  it('warns when a choice has no probabilities', () => {
    const outcome = parseDecisionResponse({ answers: { c: { type: 'choice', choice: 'a' } } });
    expect(outcome.ok && outcome.result.answers.c).toMatchObject({
      confidence: null,
      probabilities: {},
    });
    expect(outcome.warnings.join(' ')).toContain('no per-option probabilities');
  });

  it('warns about a score outside the level range', () => {
    const outcome = parseDecisionResponse({
      answers: { s: { type: 'score', score: 5, legend: { '0': 'a', '1': 'b' } } },
    });
    expect(outcome.warnings.join(' ')).toContain('outside the level range');
  });

  it('reads the usage names other services use', () => {
    const result = ok({
      answers: { q: { type: 'noul', noul: 0.1 } },
      usage: { prompt_tokens: 10, completion_tokens: 2 },
    });
    expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 2, totalTokens: 12 });
  });

  it('keeps a result when usage is absent and says so', () => {
    const outcome = parseDecisionResponse({ answers: { q: { type: 'noul', noul: 0.1 } } });
    expect(outcome.ok && outcome.result.usage).toBeNull();
    expect(outcome.warnings.join(' ')).toContain('no token usage');
  });

  it.each([
    ['null', null],
    ['a string', 'ok'],
    ['no answers', { model: 'm' }],
    ['empty answers', { answers: {} }],
    ['an answer that is not an object', { answers: { q: 0.5 } }],
    ['an unknown answer type', { answers: { q: { type: 'ranking', value: 1 } } }],
    ['a noul answer without a number', { answers: { q: { type: 'noul' } } }],
    [
      'a choice answer without the chosen option',
      { answers: { q: { type: 'choice', probabilities: { a: 1 } } } },
    ],
    ['a score answer without a score', { answers: { q: { type: 'score' } } }],
  ])('fails clearly for %s', (_label, raw) => {
    const outcome = parseDecisionResponse(raw);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason.length).toBeGreaterThan(10);
  });
});

describe('checkAnswersAgainstRequest', () => {
  const request: Pick<DecisionRequest, 'questions'> = {
    questions: {
      topic: { type: 'choice', criteria: { billing: null, delivery: null } },
      anger: { type: 'score', criteria: ['Calm', 'Upset'] },
      is_urgent: { type: 'noul', instructions: 'Urgent?' },
    },
  };

  it('is quiet when the response matches the request', () => {
    const result = ok({
      answers: {
        topic: {
          type: 'choice',
          choice: 'billing',
          probabilities: { billing: 0.9, delivery: 0.1 },
        },
        anger: { type: 'score', score: 0.4 },
        is_urgent: { type: 'noul', noul: 0.3 },
      },
    });
    expect(checkAnswersAgainstRequest(request, result)).toEqual([]);
  });

  it('reports missing, extra, mistyped and out-of-range answers', () => {
    const result = ok({
      answers: {
        topic: { type: 'choice', choice: 'refund', probabilities: { refund: 0.7, billing: 0.3 } },
        anger: { type: 'noul', noul: 0.3 },
        surprise: { type: 'noul', noul: 0.3 },
      },
    });
    const warnings = checkAnswersAgainstRequest(request, result).join('\n');
    expect(warnings).toContain('No answer was returned for question "is_urgent"');
    expect(warnings).toContain('selected option "refund" was not one of the options sent');
    expect(warnings).toContain('probabilities include options that were not sent: refund');
    expect(warnings).toContain('is a score question but the answer is noul');
    expect(warnings).toContain('unknown question "surprise"');
  });

  it('checks the score against the number of levels sent', () => {
    const result = ok({
      answers: {
        anger: { type: 'score', score: 3 },
        topic: { type: 'choice', choice: 'billing' },
        is_urgent: { type: 'noul', noul: 0 },
      },
    });
    expect(checkAnswersAgainstRequest(request, result).join('\n')).toContain(
      'score 3 is outside 0 to 1 for 2 levels',
    );
  });
});

describe('answer helpers', () => {
  const choice = ok(response).answers.topic as ChoiceAnswer;
  const score = ok(response).answers.anger as ScoreAnswer;

  it('ranks options by probability', () => {
    expect(rankedOptions(choice).map((entry) => entry.option)).toEqual([
      'billing',
      'delivery',
      'cannot_tell',
    ]);
  });

  it('reports the top probability and the margin to the runner-up', () => {
    expect(topProbability(choice)).toBe(0.8);
    expect(choiceMargin(choice)).toBeCloseTo(0.65);
    expect(choiceMargin({ ...choice, probabilities: { billing: 1 } })).toBeNull();
  });

  it('falls back to the reported confidence when the chosen option has no probability', () => {
    expect(
      topProbability({ type: 'choice', choice: 'x', confidence: 0.4, probabilities: {} }),
    ).toBe(0.4);
  });

  it('rescales a score to 0..1 using the level count when known', () => {
    expect(normalizedScore(score)).toBeCloseTo(1.7 / 3);
    expect(normalizedScore(score, 4)).toBeCloseTo(1.7 / 3);
    expect(normalizedScore({ ...score, score: 7 }, 4)).toBe(1);
    expect(normalizedScore({ type: 'score', score: 0, confidence: null, levels: [] })).toBeNull();
    expect(normalizedScore(score, 1)).toBeNull();
  });

  it('writes a short headline for each type', () => {
    expect(answerHeadline({ type: 'noul', probability: 0.934 })).toBe('93.4% true');
    expect(answerHeadline(choice)).toBe('billing (80.0%)');
    expect(answerHeadline(score)).toBe('score 1.70');
  });
});
