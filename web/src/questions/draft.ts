import {
  checkDecisionRequest,
  createRng,
  hasErrors,
  isAbstentionOption,
  isReservedKey,
  sortIssues,
  validateQuestionNames,
  type DecisionRequest,
  type ImageAsset,
  type Question,
  type QuestionType,
  type ValidationIssue,
} from '@shared/index';

/**
 * The editable form of a request. It is looser than `DecisionRequest`: rows keep stable ids, blank rows
 * and duplicate names are representable, and every question carries the data of all three types so that
 * switching a question's type never loses what was typed.
 */

export interface DraftOption {
  id: string;
  name: string;
  description: string;
}

export interface DraftLevel {
  id: string;
  text: string;
}

export interface DraftQuestion {
  id: string;
  name: string;
  type: QuestionType;
  instructions: string;
  whenTrue: string;
  whenFalse: string;
  options: DraftOption[];
  levels: DraftLevel[];
}

export type StateMode = 'text' | 'json';

export interface Draft {
  stateMode: StateMode;
  /** The state typed as plain text. Kept separately from `stateJson` so toggling the mode loses nothing. */
  stateText: string;
  stateJson: string;
  questions: DraftQuestion[];
  assets: Record<string, ImageAsset>;
}

export type DraftIssue = ValidationIssue & {
  /** The question the issue belongs to. Issues without one concern the state, the assets or the request as a whole. */
  questionId?: string;
};

export interface DraftCheck {
  /** The request the draft would send. Null when the draft cannot be turned into a request at all. */
  request: DecisionRequest | null;
  issues: DraftIssue[];
  valid: boolean;
}

export interface IssueCounts {
  errors: number;
  warnings: number;
  infos: number;
}

let counter = 0;

export function makeId(prefix: string): string {
  counter += 1;
  return `${prefix}${counter}`;
}

export function newOption(name = '', description = ''): DraftOption {
  return { id: makeId('o'), name, description };
}

export function newLevel(text = ''): DraftLevel {
  return { id: makeId('l'), text };
}

export const DEFAULT_QUESTION_NAMES: Readonly<Record<QuestionType, string>> = {
  noul: 'check',
  choice: 'category',
  score: 'rating',
};

export const ABSTENTION_OPTION_NAME = 'cannot_tell';
export const ABSTENTION_OPTION_DESCRIPTION =
  'The situation does not contain enough information to choose.';

const DEFAULT_LEVELS = ['Low', 'Medium', 'High'] as const;

export function newQuestion(type: QuestionType, name: string): DraftQuestion {
  return {
    id: makeId('q'),
    name,
    type,
    instructions: '',
    whenTrue: '',
    whenFalse: '',
    options: [newOption('option_a'), newOption('option_b')],
    levels: DEFAULT_LEVELS.map((text) => newLevel(text)),
  };
}

export function blankDraft(): Draft {
  return { stateMode: 'text', stateText: '', stateJson: '', questions: [], assets: {} };
}

export function isBlankDraft(draft: Draft): boolean {
  return (
    draft.stateText.trim() === '' &&
    draft.stateJson.trim() === '' &&
    draft.questions.length === 0 &&
    Object.keys(draft.assets).length === 0
  );
}

/** The state text of whichever mode is active. */
export function activeStateText(draft: Draft): string {
  return draft.stateMode === 'json' ? draft.stateJson : draft.stateText;
}

function hasText(value: string): boolean {
  return value.trim() !== '';
}

export function uniqueName(base: string, taken: Iterable<string>): string {
  const names = new Set(taken);
  if (!names.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}_${n}`;
    if (!names.has(candidate)) return candidate;
  }
}

function takenNames(draft: Draft): string[] {
  return draft.questions.map((question) => question.name.trim());
}

// ---------------------------------------------------------------------------------------------------
// Draft -> request

function toQuestion(question: DraftQuestion): Question {
  switch (question.type) {
    case 'noul': {
      const result: Extract<Question, { type: 'noul' }> = { type: 'noul' };
      if (hasText(question.instructions)) result.instructions = question.instructions;
      const criteria: { true?: string; false?: string } = {};
      if (hasText(question.whenTrue)) criteria.true = question.whenTrue;
      if (hasText(question.whenFalse)) criteria.false = question.whenFalse;
      if (criteria.true !== undefined || criteria.false !== undefined) result.criteria = criteria;
      return result;
    }
    case 'choice': {
      const seen = new Set<string>();
      const entries: [string, string | null][] = [];
      for (const option of question.options) {
        const name = option.name.trim();
        if (seen.has(name) || isReservedKey(name)) continue;
        seen.add(name);
        entries.push([name, hasText(option.description) ? option.description : null]);
      }
      const result: Extract<Question, { type: 'choice' }> = {
        type: 'choice',
        criteria: Object.fromEntries(entries),
      };
      if (hasText(question.instructions)) result.instructions = question.instructions;
      return result;
    }
    case 'score': {
      const result: Extract<Question, { type: 'score' }> = {
        type: 'score',
        criteria: question.levels.map((level) => level.text.trim()),
      };
      if (hasText(question.instructions)) result.instructions = question.instructions;
      return result;
    }
  }
}

function optionIssues(question: DraftQuestion, location: string): DraftIssue[] {
  if (question.type !== 'choice') return [];
  const issues: DraftIssue[] = [];
  const seen = new Set<string>();
  const reported = new Set<string>();
  const subject = question.name.trim() ? `"${question.name.trim()}"` : 'This question';
  for (const option of question.options) {
    const name = option.name.trim();
    if (name === '') continue;
    if (isReservedKey(name)) {
      if (!reported.has(name)) {
        reported.add(name);
        issues.push({
          severity: 'error',
          code: 'question.choice.reserved_option',
          path: `${location}.criteria`,
          message: `${subject} has an option named "${name}", which is reserved and cannot be sent.`,
          fix: 'Choose another name for the option.',
          questionId: question.id,
        });
      }
      continue;
    }
    if (seen.has(name) && !reported.has(name)) {
      reported.add(name);
      issues.push({
        severity: 'error',
        code: 'question.choice.duplicate_option',
        path: `${location}.criteria`,
        message: `${subject} has more than one option named "${name}". Only the first would be sent.`,
        fix: 'Give each option its own name, or remove the duplicate.',
        questionId: question.id,
      });
    }
    seen.add(name);
  }
  return issues;
}

type StateParse = { ok: true; state: unknown } | { ok: false; message: string };

function parseState(draft: Draft): StateParse {
  if (draft.stateMode === 'text') return { ok: true, state: draft.stateText };
  const text = draft.stateJson.trim();
  if (text === '') return { ok: true, state: '' };
  try {
    return { ok: true, state: JSON.parse(text) as unknown };
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown error';
    return { ok: false, message: detail };
  }
}

/** Finds the kept question that a validator path such as `questions.fraud_risk.criteria` points at. */
function questionIdForPath(path: string, kept: ReadonlyMap<string, string>): string | undefined {
  const prefix = 'questions.';
  if (!path.startsWith(prefix)) return undefined;
  const rest = path.slice(prefix.length);
  let best: string | undefined;
  for (const name of kept.keys()) {
    if (
      (rest === name || rest.startsWith(`${name}.`)) &&
      (best === undefined || name.length > best.length)
    ) {
      best = name;
    }
  }
  return best === undefined ? undefined : kept.get(best);
}

export function draftToRequest(draft: Draft): DraftCheck {
  const parsed = parseState(draft);
  const issues: DraftIssue[] = [];

  // Questions with a blank, reserved or repeated name cannot be sent. They are reported and left out so that
  // the remaining questions are still checked. The validator reports one issue per such question, in order.
  const nameIssues = validateQuestionNames(draft.questions.map((question) => question.name));
  const unsendable: number[] = [];
  const kept = new Map<string, string>();
  const entries: [string, Question][] = [];
  draft.questions.forEach((question, index) => {
    const name = question.name.trim();
    if (name === '' || isReservedKey(name) || kept.has(name)) unsendable.push(index);
    else {
      kept.set(name, question.id);
      entries.push([name, toQuestion(question)]);
    }
  });
  nameIssues.forEach((issue, position) => {
    const owner = draft.questions[unsendable[position] ?? -1];
    issues.push(owner ? { ...issue, questionId: owner.id } : issue);
  });

  draft.questions.forEach((question, index) => {
    const name = question.name.trim();
    const location = name === '' ? `questions[${index}]` : `questions.${name}`;
    // Only the question that is actually sent can be repeated; a skipped duplicate is already reported above.
    if (name === '' || kept.get(name) === question.id)
      issues.push(...optionIssues(question, location));
  });

  const input: Record<string, unknown> = {
    // A state that cannot be parsed is replaced so that the questions are still validated.
    state: parsed.ok ? parsed.state : 'x',
    questions: Object.fromEntries(entries),
  };
  if (Object.keys(draft.assets).length > 0) input.assets = { ...draft.assets };

  const check = checkDecisionRequest(input);
  const allNamesSkipped = draft.questions.length > 0 && entries.length === 0;
  for (const issue of check.issues) {
    if (issue.code === 'questions.empty' && allNamesSkipped) continue;
    const questionId = questionIdForPath(issue.path, kept);
    issues.push(questionId === undefined ? issue : { ...issue, questionId });
  }

  if (!parsed.ok) {
    issues.push({
      severity: 'error',
      code: 'state.json_syntax',
      path: 'state',
      message: `The state is not valid JSON: ${parsed.message}`,
      fix: 'Fix the JSON, or switch the state to plain text.',
    });
  }

  const sorted = sortIssues(issues) as DraftIssue[];
  return { request: parsed.ok ? check.request : null, issues: sorted, valid: !hasErrors(sorted) };
}

// ---------------------------------------------------------------------------------------------------
// Request -> draft

function fromQuestion(name: string, question: Question): DraftQuestion {
  const result = newQuestion(question.type, name);
  result.instructions = question.instructions ?? '';
  switch (question.type) {
    case 'noul':
      result.whenTrue = question.criteria?.true ?? '';
      result.whenFalse = question.criteria?.false ?? '';
      break;
    case 'choice':
      result.options = Object.entries(question.criteria).map(([option, description]) =>
        newOption(option, description ?? ''),
      );
      break;
    case 'score':
      result.levels = question.criteria.map((text) => newLevel(text));
      break;
  }
  return result;
}

export function requestToDraft(request: DecisionRequest): Draft {
  const isText = typeof request.state === 'string';
  return {
    stateMode: isText ? 'text' : 'json',
    stateText: typeof request.state === 'string' ? request.state : '',
    stateJson: isText ? '' : JSON.stringify(request.state, null, 2),
    questions: Object.entries(request.questions).map(([name, question]) =>
      fromQuestion(name, question),
    ),
    assets: { ...(request.assets ?? {}) },
  };
}

// ---------------------------------------------------------------------------------------------------
// Editing operations. All are pure; an operation that changes nothing returns the draft it was given.

function replaceQuestion(
  draft: Draft,
  id: string,
  change: (question: DraftQuestion) => DraftQuestion,
): Draft {
  const index = draft.questions.findIndex((question) => question.id === id);
  const current = draft.questions[index];
  if (!current) return draft;
  const next = change(current);
  if (next === current) return draft;
  const questions = draft.questions.slice();
  questions[index] = next;
  return { ...draft, questions };
}

/** Moves the item with `id` by `delta` places, clamped to the list. Returns the same array when nothing moves. */
function moveItem<T extends { id: string }>(items: T[], id: string, delta: number): T[] {
  const from = items.findIndex((item) => item.id === id);
  const to = Math.min(Math.max(from + delta, 0), items.length - 1);
  const item = items[from];
  if (from < 0 || to === from || !item) return items;
  const next = items.slice();
  next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function setStateMode(draft: Draft, mode: StateMode): Draft {
  return draft.stateMode === mode ? draft : { ...draft, stateMode: mode };
}

export function setStateText(draft: Draft, text: string): Draft {
  const key = draft.stateMode === 'json' ? 'stateJson' : 'stateText';
  return draft[key] === text ? draft : { ...draft, [key]: text };
}

export function addQuestion(draft: Draft, type: QuestionType): { draft: Draft; id: string } {
  const question = newQuestion(type, uniqueName(DEFAULT_QUESTION_NAMES[type], takenNames(draft)));
  return { draft: { ...draft, questions: [...draft.questions, question] }, id: question.id };
}

export function removeQuestion(draft: Draft, id: string): Draft {
  const questions = draft.questions.filter((question) => question.id !== id);
  return questions.length === draft.questions.length ? draft : { ...draft, questions };
}

export function moveQuestion(draft: Draft, id: string, delta: number): Draft {
  const questions = moveItem(draft.questions, id, delta);
  return questions === draft.questions ? draft : { ...draft, questions };
}

export function duplicateQuestion(draft: Draft, id: string): { draft: Draft; id: string | null } {
  const index = draft.questions.findIndex((question) => question.id === id);
  const source = draft.questions[index];
  if (!source) return { draft, id: null };
  const base = `${source.name.trim() || DEFAULT_QUESTION_NAMES[source.type]}_copy`;
  const copy: DraftQuestion = {
    ...source,
    id: makeId('q'),
    name: uniqueName(base, takenNames(draft)),
    options: source.options.map((option) => ({ ...option, id: makeId('o') })),
    levels: source.levels.map((level) => ({ ...level, id: makeId('l') })),
  };
  const questions = draft.questions.slice();
  questions.splice(index + 1, 0, copy);
  return { draft: { ...draft, questions }, id: copy.id };
}

export type QuestionFields = Partial<
  Pick<DraftQuestion, 'name' | 'instructions' | 'whenTrue' | 'whenFalse'>
>;

export function updateQuestion(draft: Draft, id: string, patch: QuestionFields): Draft {
  return replaceQuestion(draft, id, (question) => {
    const changed = (Object.keys(patch) as (keyof QuestionFields)[]).some(
      (key) => patch[key] !== undefined && patch[key] !== question[key],
    );
    return changed ? { ...question, ...patch } : question;
  });
}

export function setQuestionType(draft: Draft, id: string, type: QuestionType): Draft {
  return replaceQuestion(draft, id, (question) =>
    question.type === type ? question : { ...question, type },
  );
}

export function addOption(
  draft: Draft,
  questionId: string,
  name = '',
  description = '',
): { draft: Draft; id: string | null } {
  const option = newOption(name, description);
  const next = replaceQuestion(draft, questionId, (question) => ({
    ...question,
    options: [...question.options, option],
  }));
  return { draft: next, id: next === draft ? null : option.id };
}

/** Adds an option that lets the model decline to choose. Does nothing when an option like that already exists. */
export function addAbstentionOption(
  draft: Draft,
  questionId: string,
): { draft: Draft; id: string | null } {
  const option = newOption(ABSTENTION_OPTION_NAME, ABSTENTION_OPTION_DESCRIPTION);
  const next = replaceQuestion(draft, questionId, (question) =>
    question.options.some((existing) => isAbstentionOption(existing.name))
      ? question
      : { ...question, options: [...question.options, option] },
  );
  return { draft: next, id: next === draft ? null : option.id };
}

export function removeOption(draft: Draft, questionId: string, optionId: string): Draft {
  return replaceQuestion(draft, questionId, (question) => {
    const options = question.options.filter((option) => option.id !== optionId);
    return options.length === question.options.length ? question : { ...question, options };
  });
}

export function moveOption(
  draft: Draft,
  questionId: string,
  optionId: string,
  delta: number,
): Draft {
  return replaceQuestion(draft, questionId, (question) => {
    const options = moveItem(question.options, optionId, delta);
    return options === question.options ? question : { ...question, options };
  });
}

export function updateOption(
  draft: Draft,
  questionId: string,
  optionId: string,
  patch: Partial<Pick<DraftOption, 'name' | 'description'>>,
): Draft {
  return replaceQuestion(draft, questionId, (question) => {
    let changed = false;
    const options = question.options.map((option) => {
      if (option.id !== optionId) return option;
      if (
        (patch.name === undefined || patch.name === option.name) &&
        (patch.description === undefined || patch.description === option.description)
      ) {
        return option;
      }
      changed = true;
      return { ...option, ...patch };
    });
    return changed ? { ...question, options } : question;
  });
}

const NUMERIC_NAME = /^\d+$/;

/**
 * Options named by whole numbers are always sent in numeric order, because JSON objects reorder integer-like
 * keys. Shuffling them would only appear to change anything.
 */
export function canShuffleOptions(question: DraftQuestion): boolean {
  return (
    question.type === 'choice' &&
    question.options.length >= 2 &&
    !question.options.some((option) => NUMERIC_NAME.test(option.name.trim()))
  );
}

/** Reorders the options of a choice question. The result always differs from the original order. */
export function shuffleOptions(draft: Draft, questionId: string, seed: number | string): Draft {
  return replaceQuestion(draft, questionId, (question) => {
    if (!canShuffleOptions(question)) return question;
    let options = createRng(seed).shuffle(question.options);
    if (options.every((option, index) => option === question.options[index])) {
      options = [...question.options.slice(1), ...question.options.slice(0, 1)];
    }
    return { ...question, options };
  });
}

export function addLevel(
  draft: Draft,
  questionId: string,
  text = '',
): { draft: Draft; id: string | null } {
  const level = newLevel(text);
  const next = replaceQuestion(draft, questionId, (question) => ({
    ...question,
    levels: [...question.levels, level],
  }));
  return { draft: next, id: next === draft ? null : level.id };
}

export function removeLevel(draft: Draft, questionId: string, levelId: string): Draft {
  return replaceQuestion(draft, questionId, (question) => {
    const levels = question.levels.filter((level) => level.id !== levelId);
    return levels.length === question.levels.length ? question : { ...question, levels };
  });
}

export function moveLevel(draft: Draft, questionId: string, levelId: string, delta: number): Draft {
  return replaceQuestion(draft, questionId, (question) => {
    const levels = moveItem(question.levels, levelId, delta);
    return levels === question.levels ? question : { ...question, levels };
  });
}

export function updateLevel(
  draft: Draft,
  questionId: string,
  levelId: string,
  text: string,
): Draft {
  return replaceQuestion(draft, questionId, (question) => {
    const levels = question.levels.map((level) =>
      level.id === levelId && level.text !== text ? { ...level, text } : level,
    );
    return levels.some((level, index) => level !== question.levels[index])
      ? { ...question, levels }
      : question;
  });
}

// ---------------------------------------------------------------------------------------------------
// Issue helpers

export function countIssues(issues: readonly ValidationIssue[]): IssueCounts {
  const counts: IssueCounts = { errors: 0, warnings: 0, infos: 0 };
  for (const issue of issues) {
    if (issue.severity === 'error') counts.errors += 1;
    else if (issue.severity === 'warning') counts.warnings += 1;
    else counts.infos += 1;
  }
  return counts;
}

export function issuesForQuestion(issues: readonly DraftIssue[], questionId: string): DraftIssue[] {
  return issues.filter((issue) => issue.questionId === questionId);
}

function isStateIssue(issue: DraftIssue): boolean {
  return (
    issue.questionId === undefined && (issue.path === 'state' || issue.path.startsWith('state.'))
  );
}

export function stateIssues(issues: readonly DraftIssue[]): DraftIssue[] {
  return issues.filter(isStateIssue);
}

/** Issues that belong to no question and not to the state, such as an empty question list or a missing image. */
export function requestIssues(issues: readonly DraftIssue[]): DraftIssue[] {
  return issues.filter((issue) => issue.questionId === undefined && !isStateIssue(issue));
}

// ---------------------------------------------------------------------------------------------------
// Checking and formatting

// Drafts are never mutated in place, so a draft always checks the same way. Caching by identity keeps the
// request object stable while the Playground is away, which is how a shown answer is known to be stale.
const checks = new WeakMap<Draft, DraftCheck>();

/** `draftToRequest`, remembered per draft object. */
export function checkDraft(draft: Draft): DraftCheck {
  const known = checks.get(draft);
  if (known) return known;
  const check = draftToRequest(draft);
  checks.set(draft, check);
  return check;
}

/** The text as indented JSON, or null when it is empty or is not valid JSON. */
export function formatJsonText(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return null;
  }
}
