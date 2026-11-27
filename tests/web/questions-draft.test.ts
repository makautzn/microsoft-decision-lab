import { describe, expect, it } from 'vitest';
import type { DecisionRequest } from '@shared/index';
import {
  addAbstentionOption,
  addLevel,
  addOption,
  addQuestion,
  blankDraft,
  canShuffleOptions,
  countIssues,
  draftToRequest,
  duplicateQuestion,
  isBlankDraft,
  moveLevel,
  moveOption,
  moveQuestion,
  removeLevel,
  removeOption,
  removeQuestion,
  requestIssues,
  requestToDraft,
  setQuestionType,
  setStateMode,
  setStateText,
  shuffleOptions,
  stateIssues,
  updateLevel,
  updateOption,
  updateQuestion,
  type Draft,
  type DraftQuestion,
} from '../../web/src/questions/draft';
import { STARTER_REQUEST } from '../../web/src/tabs/playground/starter';

function question(draft: Draft, name: string): DraftQuestion {
  const found = draft.questions.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`No question named ${name}`);
  return found;
}

function codes(draft: Draft): string[] {
  return draftToRequest(draft).issues.map((issue) => issue.code);
}

function withState(text: string): Draft {
  return { ...blankDraft(), stateText: text };
}

/** A draft with one question of each kind, built through the same operations the editor uses. */
function basicDraft(): Draft {
  let draft = withState('Order 1 arrived damaged.');
  draft = addQuestion(draft, 'noul').draft;
  draft = updateQuestion(draft, question(draft, 'check').id, {
    instructions: 'Is the claim plausible?',
  });
  return draft;
}

describe('draft <-> request', () => {
  it('round-trips the starter request without changing it or raising any issue', () => {
    const check = draftToRequest(requestToDraft(STARTER_REQUEST));
    expect(check.request).toEqual(STARTER_REQUEST);
    expect(check.issues).toEqual([]);
    expect(check.valid).toBe(true);
  });

  it('shows a structured state as pretty JSON and a text state as text', () => {
    const structured = requestToDraft({
      state: { order: { id: 7 } },
      questions: { q: { type: 'noul', instructions: 'x' } },
    });
    expect(structured.stateMode).toBe('json');
    expect(structured.stateJson).toBe('{\n  "order": {\n    "id": 7\n  }\n}');
    expect(structured.stateText).toBe('');
    const text = requestToDraft({
      state: 'plain',
      questions: { q: { type: 'noul', instructions: 'x' } },
    });
    expect(text.stateMode).toBe('text');
    expect(text.stateText).toBe('plain');
    expect(text.stateJson).toBe('');
  });

  it('sends only what was typed', () => {
    let draft = basicDraft();
    draft = updateQuestion(draft, question(draft, 'check').id, {
      whenTrue: '   ',
      whenFalse: 'No problem.',
    });
    const { request } = draftToRequest(draft);
    expect(request?.questions.check).toEqual({
      type: 'noul',
      instructions: 'Is the claim plausible?',
      criteria: { false: 'No problem.' },
    });
    expect(request?.assets).toBeUndefined();
  });

  it('reports a blank draft as missing a state and questions', () => {
    const check = draftToRequest(blankDraft());
    expect(check.valid).toBe(false);
    expect(check.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['state.empty', 'questions.empty']),
    );
    expect(isBlankDraft(blankDraft())).toBe(true);
    expect(isBlankDraft(withState('x'))).toBe(false);
  });

  it('flags a yes/no question with neither instructions nor criteria', () => {
    let draft = addQuestion(withState('x'), 'noul').draft;
    draft = updateQuestion(draft, question(draft, 'check').id, { instructions: '   ' });
    const check = draftToRequest(draft);
    expect(check.valid).toBe(false);
    expect(check.issues.find((issue) => issue.code === 'question.noul.empty')?.questionId).toBe(
      question(draft, 'check').id,
    );
  });
});

describe('question names', () => {
  it('attaches a blank name to its own question and leaves the question out of the request', () => {
    let draft = basicDraft();
    draft = addQuestion(draft, 'choice').draft;
    const blank = question(draft, 'category');
    draft = updateQuestion(draft, blank.id, { name: '  ' });
    const check = draftToRequest(draft);
    const issue = check.issues.find((candidate) => candidate.code === 'question.name.empty');
    expect(issue?.questionId).toBe(blank.id);
    expect(Object.keys(check.request?.questions ?? {})).toEqual(['check']);
    expect(check.valid).toBe(false);
  });

  it('keeps the first of two equal names and reports the second', () => {
    let draft = basicDraft();
    draft = addQuestion(draft, 'noul').draft;
    const second = draft.questions[1];
    if (!second) throw new Error('expected a second question');
    draft = updateQuestion(draft, second.id, {
      name: ' check ',
      instructions: 'A different question.',
    });
    const check = draftToRequest(draft);
    const issue = check.issues.find((candidate) => candidate.code === 'question.name.duplicate');
    expect(issue?.questionId).toBe(second.id);
    expect(check.request?.questions.check).toMatchObject({
      instructions: 'Is the claim plausible?',
    });
  });

  it('does not also complain about missing questions when every question was skipped', () => {
    let draft = addQuestion(withState('x'), 'noul').draft;
    draft = updateQuestion(draft, question(draft, 'check').id, { name: '' });
    expect(codes(draft)).not.toContain('questions.empty');
    expect(codes(draft)).toContain('question.name.empty');
  });

  it('reports the reserved name __proto__ and leaves the question out, while other special-looking names work', () => {
    let draft = addQuestion(withState('x'), 'noul').draft;
    draft = updateQuestion(draft, question(draft, 'check').id, {
      name: '__proto__',
      instructions: 'Is it?',
    });
    draft = addQuestion(draft, 'noul').draft;
    const second = draft.questions[1];
    if (!second) throw new Error('expected a second question');
    draft = updateQuestion(draft, second.id, { name: 'constructor', instructions: 'Is it?' });
    const check = draftToRequest(draft);
    const reserved = check.issues.find((issue) => issue.code === 'question.name.reserved');
    expect(reserved?.questionId).toBe(draft.questions[0]?.id);
    expect(check.valid).toBe(false);
    expect(Object.keys(check.request?.questions ?? {})).toEqual(['constructor']);
  });

  it('reports a reserved option name on its question and leaves the option out', () => {
    let draft = addQuestion(withState('x'), 'choice').draft;
    const choice = question(draft, 'category');
    draft = updateOption(draft, choice.id, choice.options[0]?.id ?? '', { name: '__proto__' });
    const check = draftToRequest(draft);
    expect(
      check.issues.find((issue) => issue.code === 'question.choice.reserved_option')?.questionId,
    ).toBe(choice.id);
    expect(
      Object.keys((check.request?.questions.category as { criteria: object }).criteria),
    ).toEqual(['option_b']);
    expect(check.valid).toBe(false);
  });

  it('gives each new question a name no other question has', () => {
    let draft = blankDraft();
    for (let n = 0; n < 3; n += 1) draft = addQuestion(draft, 'noul').draft;
    draft = addQuestion(draft, 'score').draft;
    expect(draft.questions.map((candidate) => candidate.name)).toEqual([
      'check',
      'check_2',
      'check_3',
      'rating',
    ]);
  });

  it('attaches issues to the question with the longest matching name when names contain dots', () => {
    let draft = blankDraft();
    draft = { ...draft, stateText: 'x' };
    draft = addQuestion(draft, 'choice').draft;
    draft = addQuestion(draft, 'choice').draft;
    const [outer, inner] = draft.questions;
    if (!outer || !inner) throw new Error('expected two questions');
    draft = updateQuestion(draft, outer.id, { name: 'a' });
    draft = updateQuestion(draft, inner.id, { name: 'a.b' });
    draft = removeOption(
      removeOption(draft, inner.id, inner.options[0]?.id ?? ''),
      inner.id,
      inner.options[1]?.id ?? '',
    );
    const noOptions = draftToRequest(draft).issues.find(
      (issue) => issue.code === 'question.choice.no_options',
    );
    expect(noOptions?.questionId).toBe(inner.id);
  });
});

describe('choice and score rules', () => {
  it('reports duplicate option names on the question and sends the first description', () => {
    let draft = addQuestion(withState('x'), 'choice').draft;
    const choice = question(draft, 'category');
    const first = choice.options[0];
    const second = choice.options[1];
    if (!first || !second) throw new Error('expected two options');
    draft = updateOption(draft, choice.id, first.id, {
      name: 'refund',
      description: 'Wants money back.',
    });
    draft = updateOption(draft, choice.id, second.id, {
      name: ' refund ',
      description: 'Something else.',
    });
    const check = draftToRequest(draft);
    const issue = check.issues.find(
      (candidate) => candidate.code === 'question.choice.duplicate_option',
    );
    expect(issue).toMatchObject({ severity: 'error', questionId: choice.id });
    expect(check.request?.questions.category).toMatchObject({
      criteria: { refund: 'Wants money back.' },
    });
    expect(check.valid).toBe(false);
  });

  it('lets the shared validator report a blank option name', () => {
    let draft = addQuestion(withState('x'), 'choice').draft;
    const choice = question(draft, 'category');
    draft = updateOption(draft, choice.id, choice.options[0]?.id ?? '', { name: '' });
    const issue = draftToRequest(draft).issues.find(
      (candidate) => candidate.code === 'question.choice.empty_option',
    );
    expect(issue?.questionId).toBe(choice.id);
  });

  it('sends a blank option description as null', () => {
    const draft = addQuestion(withState('x'), 'choice').draft;
    expect(draftToRequest(draft).request?.questions.category).toMatchObject({
      criteria: { option_a: null, option_b: null },
    });
  });

  it('suggests an option that lets the model decline, until one exists', () => {
    const draft = addQuestion(withState('x'), 'choice').draft;
    expect(codes(draft)).toContain('question.choice.no_abstention');
    const choice = question(draft, 'category');
    const added = addAbstentionOption(draft, choice.id);
    expect(added.id).not.toBeNull();
    expect(question(added.draft, 'category').options.map((option) => option.name)).toEqual([
      'option_a',
      'option_b',
      'cannot_tell',
    ]);
    expect(codes(added.draft)).not.toContain('question.choice.no_abstention');
    const again = addAbstentionOption(added.draft, choice.id);
    expect(again.id).toBeNull();
    expect(again.draft).toBe(added.draft);
  });

  it('flags a score with a blank level and one with no levels', () => {
    let draft = addQuestion(withState('x'), 'score').draft;
    const score = question(draft, 'rating');
    draft = updateLevel(draft, score.id, score.levels[0]?.id ?? '', ' ');
    expect(codes(draft)).toContain('question.score.empty_level');
    for (const level of score.levels) draft = removeLevel(draft, score.id, level.id);
    expect(codes(draft)).toContain('question.score.no_levels');
  });

  it('trims level text and keeps their order', () => {
    let draft = addQuestion(withState('x'), 'score').draft;
    const score = question(draft, 'rating');
    draft = updateLevel(draft, score.id, score.levels[0]?.id ?? '', '  None  ');
    draft = moveLevel(draft, score.id, score.levels[2]?.id ?? '', -1);
    expect(draftToRequest(draft).request?.questions.rating).toMatchObject({
      criteria: ['None', 'High', 'Medium'],
    });
  });
});

describe('state', () => {
  const noul = (draft: Draft): Draft => {
    const added = addQuestion(draft, 'noul');
    return updateQuestion(added.draft, added.id, { instructions: 'Is it?' });
  };

  it('accepts JSON objects, arrays and strings', () => {
    const draft = setStateMode(noul(blankDraft()), 'json');
    expect(draftToRequest(setStateText(draft, '{"a":1}')).request?.state).toEqual({ a: 1 });
    expect(draftToRequest(setStateText(draft, '[1,2]')).request?.state).toEqual([1, 2]);
    expect(draftToRequest(setStateText(draft, '"hello"')).request?.state).toBe('hello');
  });

  it('reports invalid JSON on the state and still checks the questions', () => {
    let draft = setStateText(setStateMode(noul(blankDraft()), 'json'), '{"a":');
    draft = addQuestion(draft, 'choice').draft;
    draft = updateQuestion(draft, question(draft, 'category').id, { name: '' });
    const check = draftToRequest(draft);
    expect(check.request).toBeNull();
    expect(check.valid).toBe(false);
    expect(stateIssues(check.issues).map((issue) => issue.code)).toEqual(['state.json_syntax']);
    expect(check.issues.map((issue) => issue.code)).toContain('question.name.empty');
  });

  it('treats blank JSON as an empty state and a bare number as the wrong kind of state', () => {
    const draft = setStateMode(noul(blankDraft()), 'json');
    expect(codes(draft)).toContain('state.empty');
    expect(codes(setStateText(draft, '5'))).toContain('schema.state');
  });

  it('keeps the text and the JSON buffers apart', () => {
    let draft = setStateText(blankDraft(), 'typed as text');
    draft = setStateText(setStateMode(draft, 'json'), '{"a":1}');
    draft = setStateMode(draft, 'text');
    expect(draft.stateText).toBe('typed as text');
    expect(draft.stateJson).toBe('{"a":1}');
  });

  it('separates state issues from the rest', () => {
    const check = draftToRequest(blankDraft());
    expect(stateIssues(check.issues).map((issue) => issue.code)).toEqual(['state.empty']);
    expect(requestIssues(check.issues).map((issue) => issue.code)).toEqual(['questions.empty']);
    expect(countIssues(check.issues)).toEqual({ errors: 2, warnings: 0, infos: 0 });
  });
});

describe("switching a question's type", () => {
  it('keeps everything typed for the other types', () => {
    let draft = addQuestion(withState('x'), 'choice').draft;
    const choice = question(draft, 'category');
    draft = updateOption(draft, choice.id, choice.options[0]?.id ?? '', { name: 'refund' });
    draft = updateQuestion(draft, choice.id, {
      instructions: 'What do they want?',
      whenTrue: 'Yes.',
    });
    draft = setQuestionType(draft, choice.id, 'noul');
    expect(draftToRequest(draft).request?.questions.category).toEqual({
      type: 'noul',
      instructions: 'What do they want?',
      criteria: { true: 'Yes.' },
    });
    draft = setQuestionType(draft, choice.id, 'choice');
    expect(draftToRequest(draft).request?.questions.category).toMatchObject({
      type: 'choice',
      criteria: { refund: null, option_b: null },
    });
  });
});

describe('shuffling options', () => {
  function choiceWith(names: string[]): { draft: Draft; id: string } {
    let draft = addQuestion(withState('x'), 'choice').draft;
    const id = question(draft, 'category').id;
    const options = question(draft, 'category').options.slice();
    for (const option of options) draft = removeOption(draft, id, option.id);
    for (const name of names) draft = addOption(draft, id, name).draft;
    return { draft, id };
  }
  const names = (draft: Draft): string[] =>
    question(draft, 'category').options.map((option) => option.name);

  it('always produces a different order of the same options', () => {
    const { draft, id } = choiceWith(['a', 'b']);
    for (let seed = 0; seed < 20; seed += 1) {
      const shuffled = shuffleOptions(draft, id, seed);
      expect(names(shuffled)).toEqual(['b', 'a']);
    }
    const four = choiceWith(['a', 'b', 'c', 'd']);
    const result = shuffleOptions(four.draft, four.id, 'seed');
    expect(names(result)).not.toEqual(['a', 'b', 'c', 'd']);
    expect(names(result).slice().sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(names(shuffleOptions(four.draft, four.id, 'seed'))).toEqual(names(result));
  });

  it('does nothing for numbered options or a single option, which would not change what is sent', () => {
    const numbered = choiceWith(['1', '2', '3']);
    expect(canShuffleOptions(question(numbered.draft, 'category'))).toBe(false);
    expect(shuffleOptions(numbered.draft, numbered.id, 1)).toBe(numbered.draft);
    const single = choiceWith(['only']);
    expect(shuffleOptions(single.draft, single.id, 1)).toBe(single.draft);
  });
});

describe('editing operations', () => {
  it('return the same draft when nothing changes', () => {
    const draft = addQuestion(basicDraft(), 'choice').draft;
    const first = draft.questions[0];
    const choice = question(draft, 'category');
    if (!first) throw new Error('expected a question');
    expect(updateQuestion(draft, first.id, { name: first.name })).toBe(draft);
    expect(updateQuestion(draft, 'missing', { name: 'x' })).toBe(draft);
    expect(moveQuestion(draft, first.id, -1)).toBe(draft);
    expect(moveQuestion(draft, choice.id, 1)).toBe(draft);
    expect(removeQuestion(draft, 'missing')).toBe(draft);
    expect(setQuestionType(draft, first.id, first.type)).toBe(draft);
    expect(setStateMode(draft, draft.stateMode)).toBe(draft);
    expect(setStateText(draft, draft.stateText)).toBe(draft);
    const option = choice.options[0];
    if (!option) throw new Error('expected an option');
    expect(updateOption(draft, choice.id, option.id, { name: option.name })).toBe(draft);
    expect(moveOption(draft, choice.id, option.id, -1)).toBe(draft);
    expect(removeOption(draft, choice.id, 'missing')).toBe(draft);
  });

  it('moves, removes and duplicates questions', () => {
    let draft = addQuestion(addQuestion(basicDraft(), 'choice').draft, 'score').draft;
    const order = (value: Draft): string[] => value.questions.map((candidate) => candidate.name);
    expect(order(draft)).toEqual(['check', 'category', 'rating']);
    draft = moveQuestion(draft, question(draft, 'rating').id, -1);
    expect(order(draft)).toEqual(['check', 'rating', 'category']);

    const copied = duplicateQuestion(draft, question(draft, 'category').id);
    draft = copied.draft;
    expect(order(draft)).toEqual(['check', 'rating', 'category', 'category_copy']);
    const original = question(draft, 'category');
    const copy = question(draft, 'category_copy');
    expect(copied.id).toBe(copy.id);
    expect(copy.options.map((option) => option.name)).toEqual(
      original.options.map((option) => option.name),
    );
    expect(
      copy.options.some((option) => original.options.some((other) => other.id === option.id)),
    ).toBe(false);
    expect(order(duplicateQuestion(draft, original.id).draft)).toContain('category_copy_2');

    draft = removeQuestion(draft, question(draft, 'rating').id);
    expect(order(draft)).toEqual(['check', 'category', 'category_copy']);
    expect(duplicateQuestion(draft, 'missing').id).toBeNull();
  });

  it('adds, moves and removes options and levels in place', () => {
    let draft = addQuestion(withState('x'), 'choice').draft;
    const id = question(draft, 'category').id;
    const added = addOption(draft, id, 'c', 'Third.');
    draft = moveOption(added.draft, id, added.id ?? '', -2);
    expect(question(draft, 'category').options.map((option) => option.name)).toEqual([
      'c',
      'option_a',
      'option_b',
    ]);
    draft = removeOption(draft, id, added.id ?? '');
    expect(question(draft, 'category').options.map((option) => option.name)).toEqual([
      'option_a',
      'option_b',
    ]);
    expect(addOption(draft, 'missing').id).toBeNull();

    const level = addLevel(draft, id, 'Extreme');
    expect(question(level.draft, 'category').levels.map((candidate) => candidate.text)).toEqual([
      'Low',
      'Medium',
      'High',
      'Extreme',
    ]);
    expect(addLevel(draft, 'missing').id).toBeNull();
  });
});

describe('request preview inputs', () => {
  it('produces a request that survives a JSON round trip', () => {
    const check = draftToRequest(requestToDraft(STARTER_REQUEST));
    const request = check.request as DecisionRequest;
    expect(JSON.parse(JSON.stringify(request))).toEqual(request);
  });
});
