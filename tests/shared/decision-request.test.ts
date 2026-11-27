import { describe, expect, it } from 'vitest';
import {
  checkDecisionRequest,
  checkDecisionRequestJson,
  emptyQuestion,
  validateQuestionNames,
  type RequestCheck,
} from '@shared/index';

const codes = (check: RequestCheck): string[] => check.issues.map((issue) => issue.code);
const issueFor = (check: RequestCheck, code: string) =>
  check.issues.find((issue) => issue.code === code);

const combined = {
  state:
    'Customer wrote: "I was charged twice for the same shipment and nobody has replied for three days."',
  questions: {
    is_urgent: { type: 'noul', instructions: 'Does the customer need an answer today?' },
    topic: {
      type: 'choice',
      instructions: 'What is the main topic?',
      criteria: {
        billing: 'Charges and invoices',
        delivery: 'Where a parcel is',
        cannot_tell: 'Not enough information',
      },
    },
    anger: {
      type: 'score',
      instructions: 'How upset is the customer?',
      criteria: ['Calm', 'Annoyed', 'Upset', 'Furious'],
    },
  },
};

describe('checkDecisionRequest: accepted requests', () => {
  it('accepts the three question types together', () => {
    const check = checkDecisionRequest(combined);
    expect(check.valid).toBe(true);
    expect(check.request?.questions.topic?.type).toBe('choice');
    expect(check.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
  });

  it('accepts structured and array state', () => {
    const questions = { ok: { type: 'noul', instructions: 'Is it fine?' } };
    expect(
      checkDecisionRequest({ state: { weight_kg: 12, route: ['A', 'B'] }, questions }).valid,
    ).toBe(true);
    expect(checkDecisionRequest({ state: [{ step: 1 }, { step: 2 }], questions }).valid).toBe(true);
  });

  it('accepts a noul question that only describes when it is true and false', () => {
    const check = checkDecisionRequest({
      state: 'x',
      questions: {
        q: {
          type: 'noul',
          criteria: { true: 'The parcel is damaged', false: 'The parcel is intact' },
        },
      },
    });
    expect(check.valid).toBe(true);
  });

  it('reports information and warnings without invalidating the request', () => {
    const check = checkDecisionRequest({
      state: 'x',
      questions: {
        pick: { type: 'choice', instructions: 'Pick one', criteria: { a: 'A', b: 'B' } },
      },
    });
    expect(check.valid).toBe(true);
    expect(codes(check)).toContain('question.choice.no_abstention');
  });
});

describe('checkDecisionRequest: pasted JSON tidy-up', () => {
  it('drops a top-level model and says so', () => {
    const check = checkDecisionRequest({ model: 'my-deployment', ...combined });
    expect(check.valid).toBe(true);
    expect(check.request).not.toHaveProperty('model');
    expect(issueFor(check, 'request.model_ignored')?.severity).toBe('info');
  });

  it('renames question to instructions', () => {
    const check = checkDecisionRequest({
      state: 'x',
      questions: { q: { type: 'noul', question: 'Is it urgent?' } },
    });
    expect(check.valid).toBe(true);
    expect(check.request?.questions.q).toEqual({ type: 'noul', instructions: 'Is it urgent?' });
    expect(issueFor(check, 'question.key_renamed')?.path).toBe('questions.q');
  });

  it('does not guess when both question and instructions are present', () => {
    const check = checkDecisionRequest({
      state: 'x',
      questions: { q: { type: 'noul', instructions: 'A', question: 'B' } },
    });
    expect(check.valid).toBe(false);
    expect(issueFor(check, 'schema.unknown_field')?.message).toContain('"question"');
  });
});

describe('checkDecisionRequest: shape problems get friendly messages', () => {
  it('names an unknown question type', () => {
    const check = checkDecisionRequest({
      state: 'x',
      questions: { q: { type: 'rank', instructions: 'Rank them' } },
    });
    expect(check.valid).toBe(false);
    expect(check.request).toBeNull();
    const issue = issueFor(check, 'schema.question_type');
    expect(issue?.path).toBe('questions.q.type');
    expect(issue?.message).toContain('noul, choice or score');
  });

  it('catches a misspelt field instead of silently ignoring it', () => {
    const check = checkDecisionRequest({
      state: 'x',
      questions: { q: { type: 'choice', instructions: 'Pick', critera: { a: 'A' } } },
    });
    expect(check.valid).toBe(false);
    const issue = issueFor(check, 'schema.unknown_field');
    expect(issue?.message).toContain('"critera"');
    expect(issue?.path).toBe('questions.q');
  });

  it('rejects a state that is not text, a list or an object', () => {
    const check = checkDecisionRequest({ state: 42, questions: combined.questions });
    expect(check.valid).toBe(false);
    expect(codes(check)).toContain('schema.state');
  });

  it('rejects a request with no questions object', () => {
    const check = checkDecisionRequest({ state: 'x' });
    expect(check.valid).toBe(false);
    expect(check.issues.some((issue) => issue.path === 'questions')).toBe(true);
  });

  it('rejects input that is not an object', () => {
    expect(checkDecisionRequest('hello').valid).toBe(false);
    expect(checkDecisionRequest(null).valid).toBe(false);
  });

  it('rejects a score that is not an array of levels', () => {
    const check = checkDecisionRequest({
      state: 'x',
      questions: { s: { type: 'score', criteria: { low: 'Low' } } },
    });
    expect(check.valid).toBe(false);
  });
});

describe('checkDecisionRequest: meaning problems', () => {
  it('flags an empty state', () => {
    expect(codes(checkDecisionRequest({ state: '   ', questions: combined.questions }))).toContain(
      'state.empty',
    );
    expect(codes(checkDecisionRequest({ state: {}, questions: combined.questions }))).toContain(
      'state.empty',
    );
    expect(codes(checkDecisionRequest({ state: [], questions: combined.questions }))).toContain(
      'state.empty',
    );
  });

  it('flags a request with no questions', () => {
    const check = checkDecisionRequest({ state: 'x', questions: {} });
    expect(check.valid).toBe(false);
    expect(codes(check)).toContain('questions.empty');
  });

  it('flags a blank question name', () => {
    const check = checkDecisionRequest({
      state: 'x',
      questions: { '': { type: 'noul', instructions: 'Is it fine?' } },
    });
    expect(codes(check)).toContain('question.name.empty');
  });

  it('flags a noul question with nothing to decide, and its draft from the editor', () => {
    const empty = { state: 'x', questions: { q: { type: 'noul' } } };
    expect(codes(checkDecisionRequest(empty))).toContain('question.noul.empty');
    const draft = { state: 'x', questions: { q: emptyQuestion('noul') } };
    expect(checkDecisionRequest(draft).valid).toBe(false);
  });

  it('notes a noul question that describes only one side', () => {
    const check = checkDecisionRequest({
      state: 'x',
      questions: { q: { type: 'noul', criteria: { true: 'Damaged' } } },
    });
    expect(check.valid).toBe(true);
    expect(issueFor(check, 'question.noul.one_sided')?.message).toContain('true');
  });

  it('flags choice questions without usable options', () => {
    const none = checkDecisionRequest({
      state: 'x',
      questions: { c: { type: 'choice', criteria: {} } },
    });
    expect(codes(none)).toContain('question.choice.no_options');
    const blank = checkDecisionRequest({
      state: 'x',
      questions: { c: { type: 'choice', criteria: { '': 'x', b: 'y' } } },
    });
    expect(codes(blank)).toContain('question.choice.empty_option');
  });

  it('suggests an abstention option once, and only when it is missing', () => {
    const without = checkDecisionRequest({
      state: 'x',
      questions: { c: { type: 'choice', instructions: 'p', criteria: { a: 'A', b: 'B' } } },
    });
    expect(issueFor(without, 'question.choice.no_abstention')?.fix).toContain('cannot_tell');
    const withIt = checkDecisionRequest({
      state: 'x',
      questions: { c: { type: 'choice', instructions: 'p', criteria: { a: 'A', unsure: null } } },
    });
    expect(codes(withIt)).not.toContain('question.choice.no_abstention');
  });

  it('warns that integer option names cannot be reordered', () => {
    const check = checkDecisionRequest({
      state: 'x',
      questions: { c: { type: 'choice', instructions: 'p', criteria: { '1': 'A', '2': 'B' } } },
    });
    expect(codes(check)).toContain('question.choice.numeric_options');
  });

  it('notes a single option and undescribed options', () => {
    const check = checkDecisionRequest({
      state: 'x',
      questions: { c: { type: 'choice', criteria: { a: null } } },
    });
    expect(codes(check)).toEqual(
      expect.arrayContaining(['question.choice.single_option', 'question.choice.undescribed']),
    );
  });

  it('warns about too many options', () => {
    const criteria = Object.fromEntries(
      Array.from({ length: 256 }, (_, index) => [`o${index}`, null]),
    );
    const check = checkDecisionRequest({
      state: 'x',
      questions: { c: { type: 'choice', instructions: 'p', criteria } },
    });
    expect(issueFor(check, 'question.choice.too_many_options')?.severity).toBe('warning');
    expect(check.valid).toBe(true);
  });

  it('flags score questions without usable levels', () => {
    expect(
      codes(
        checkDecisionRequest({ state: 'x', questions: { s: { type: 'score', criteria: [] } } }),
      ),
    ).toContain('question.score.no_levels');
    expect(
      codes(
        checkDecisionRequest({
          state: 'x',
          questions: { s: { type: 'score', criteria: ['Low', ' '] } },
        }),
      ),
    ).toContain('question.score.empty_level');
  });

  it('warns about repeated and too many levels, and notes a single level', () => {
    const repeated = checkDecisionRequest({
      state: 'x',
      questions: { s: { type: 'score', criteria: ['Low', 'low ', 'High'] } },
    });
    expect(issueFor(repeated, 'question.score.duplicate_levels')?.severity).toBe('warning');
    const many = checkDecisionRequest({
      state: 'x',
      questions: {
        s: { type: 'score', criteria: Array.from({ length: 11 }, (_, index) => `Level ${index}`) },
      },
    });
    expect(codes(many)).toContain('question.score.too_many_levels');
    const single = checkDecisionRequest({
      state: 'x',
      questions: { s: { type: 'score', criteria: ['Only'] } },
    });
    expect(codes(single)).toContain('question.score.single_level');
  });

  it('lists errors before warnings before information', () => {
    const check = checkDecisionRequest({
      state: ' ',
      questions: { c: { type: 'choice', criteria: { a: 'A', b: 'B' } } },
    });
    const order = check.issues.map((issue) => issue.severity);
    expect(order).toEqual(
      [...order].sort(
        (a, b) => ['error', 'warning', 'info'].indexOf(a) - ['error', 'warning', 'info'].indexOf(b),
      ),
    );
    expect(order[0]).toBe('error');
  });
});

describe('checkDecisionRequestJson', () => {
  it('reports a syntax error with the parser message', () => {
    const check = checkDecisionRequestJson('{"state": ');
    expect(check.valid).toBe(false);
    expect(check.issues[0]?.code).toBe('json.syntax');
  });

  it('validates parsed JSON the same way as an object', () => {
    expect(checkDecisionRequestJson(JSON.stringify(combined)).valid).toBe(true);
  });
});

describe('validateQuestionNames', () => {
  it('flags empty and duplicate names, ignoring surrounding spaces', () => {
    const issues = validateQuestionNames(['risk', ' ', 'risk ', 'other']);
    expect(issues.map((issue) => issue.code)).toEqual([
      'question.name.empty',
      'question.name.duplicate',
    ]);
  });

  it('flags the reserved name __proto__ and accepts other names that look special', () => {
    expect(validateQuestionNames(['__proto__']).map((issue) => issue.code)).toEqual([
      'question.name.reserved',
    ]);
    expect(
      validateQuestionNames(['constructor', 'toString', 'hasOwnProperty', '__proto']).length,
    ).toBe(0);
  });
});

describe('checkDecisionRequest: the reserved key __proto__', () => {
  // JSON.parse creates an own "__proto__" property, which is how it arrives from pasted JSON or a request body.
  const parse = (text: string): unknown => JSON.parse(text) as unknown;

  it('rejects it as a question name instead of silently dropping the question', () => {
    const check = checkDecisionRequest(
      parse('{"state":"x","questions":{"__proto__":{"type":"noul","instructions":"Is it?"}}}'),
    );
    expect(check.valid).toBe(false);
    expect(check.request).toBeNull();
    expect(codes(check)).toEqual(['question.name.reserved']);
    expect(issueFor(check, 'question.name.reserved')?.message).toContain('"__proto__" is reserved');
  });

  it('rejects it as an option name and as an image name', () => {
    const option = checkDecisionRequest(
      parse(
        '{"state":"x","questions":{"q":{"type":"choice","criteria":{"__proto__":"a","b":"b"}}}}',
      ),
    );
    expect(codes(option)).toEqual(['question.choice.reserved_option']);
    expect(issueFor(option, 'question.choice.reserved_option')?.path).toBe('questions.q.criteria');
    const asset = checkDecisionRequest(
      parse(
        '{"state":"x","questions":{"q":{"type":"noul","instructions":"i"}},"assets":{"__proto__":{}}}',
      ),
    );
    expect(codes(asset)).toEqual(['asset.name.reserved']);
  });

  it('keeps other issues in the same answer, and does not touch ordinary requests', () => {
    const check = checkDecisionRequest(
      parse(
        '{"model":"m","state":"x","questions":{"__proto__":{"type":"noul","instructions":"Is it?"}}}',
      ),
    );
    expect(codes(check)).toEqual(['question.name.reserved', 'request.model_ignored']);
    expect(checkDecisionRequest(combined).valid).toBe(true);
  });

  it('keeps a request with a "question" alias and an unusual name intact through normalisation', () => {
    const check = checkDecisionRequest({
      state: 'x',
      questions: { constructor: { type: 'noul', question: 'Is it?' } },
    });
    expect(check.valid).toBe(true);
    expect(check.request?.questions.constructor).toMatchObject({ instructions: 'Is it?' });
  });
});

describe('emptyQuestion', () => {
  it('gives editors a starting point for each type', () => {
    expect(emptyQuestion('choice')).toMatchObject({
      type: 'choice',
      criteria: { option_a: null, option_b: null },
    });
    expect(emptyQuestion('score')).toMatchObject({
      type: 'score',
      criteria: ['Low', 'Medium', 'High'],
    });
  });
});
