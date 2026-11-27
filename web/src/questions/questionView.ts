import { isAbstentionOption, type QuestionType } from '@shared/index';
import {
  canShuffleOptions,
  countIssues,
  type Draft,
  type DraftIssue,
  type DraftOption,
  type DraftQuestion,
  type IssueCounts,
} from './draft';
import { resolveOpenStates } from './editing';
import { focusId } from './focus';
import { QUESTION_TYPE_LABELS, summarizeProblems } from './labels';

/**
 * What the question editors show and say, worked out without React so that it can be tested in node:
 * accessible names, summaries, where focus goes after a row disappears, and what is announced.
 */

export const UNNAMED_QUESTION = 'Unnamed question';

export type Direction = 'up' | 'down';

export function deltaOf(direction: Direction): -1 | 1 {
  return direction === 'up' ? -1 : 1;
}

// ---------------------------------------------------------------------------------------------------
// One question's row

export interface QuestionView {
  /** The name to show, which is a placeholder while the question has none. */
  title: string;
  named: boolean;
  typeLabel: string;
  counts: IssueCounts;
  /** "1 error, 2 warnings", or an empty string. Suggestions are not problems. */
  problems: string;
  /** The more serious kind of problem, which picks the icon. */
  worst: 'error' | 'warning' | null;
  /** Names the button that opens and closes the question, so a collapsed row still says what is wrong with it. */
  toggleLabel: string;
  actionsLabel: string;
}

/** `issues` are the ones that belong to this question. */
export function questionView(
  question: Pick<DraftQuestion, 'name' | 'type'>,
  issues: readonly DraftIssue[],
): QuestionView {
  const name = question.name.trim();
  const title = name === '' ? UNNAMED_QUESTION : name;
  const counts = countIssues(issues);
  const problems = summarizeProblems(counts);
  const typeLabel = QUESTION_TYPE_LABELS[question.type];
  return {
    title,
    named: name !== '',
    typeLabel,
    counts,
    problems,
    worst: counts.errors > 0 ? 'error' : counts.warnings > 0 ? 'warning' : null,
    toggleLabel: [title, typeLabel, problems].filter((part) => part !== '').join(', '),
    actionsLabel: `Actions for ${title}`,
  };
}

/** Which fields to mark invalid. Only errors count; a warning or a suggestion leaves the field alone. */
export interface QuestionFlags {
  name: boolean;
  /** The yes/no question has neither instructions nor criteria. */
  noul: boolean;
  blankOption: boolean;
  blankLevel: boolean;
}

export function questionFlags(issues: readonly DraftIssue[]): QuestionFlags {
  const has = (matches: (code: string) => boolean): boolean =>
    issues.some((issue) => issue.severity === 'error' && matches(issue.code));
  return {
    name: has((code) => code.startsWith('question.name.')),
    noul: has((code) => code === 'question.noul.empty'),
    blankOption: has((code) => code === 'question.choice.empty_option'),
    blankLevel: has((code) => code === 'question.score.empty_level'),
  };
}

/** Whether a row can move either way. An index outside the list can move nowhere. */
export function moveAvailability(index: number, count: number): { up: boolean; down: boolean } {
  const inList = index >= 0 && index < count;
  return { up: inList && index > 0, down: inList && index < count - 1 };
}

/** The index a row would move to, or null when it is not in the list or already at that end. */
export function moveTarget(
  items: readonly { id: string }[],
  id: string,
  direction: Direction,
): number | null {
  const index = items.findIndex((item) => item.id === id);
  if (index < 0) return null;
  const target = index + deltaOf(direction);
  return target >= 0 && target < items.length ? target : null;
}

// ---------------------------------------------------------------------------------------------------
// Option and level rows

export interface RowActionLabels {
  moveUp: string;
  moveDown: string;
  remove: string;
}

export interface OptionLabels extends RowActionLabels {
  name: string;
  description: string;
}

/** Options are named by their position in the list, counting from 1. */
export function optionLabels(position: number): OptionLabels {
  return {
    name: `Name of option ${position}`,
    description: `Description of option ${position}`,
    moveUp: `Move option ${position} up`,
    moveDown: `Move option ${position} down`,
    remove: `Delete option ${position}`,
  };
}

export interface LevelLabels extends RowActionLabels {
  text: string;
}

/** Levels are named by the score they stand for, which counts from 0 like the scores in an answer. */
export function levelLabels(score: number): LevelLabels {
  return {
    text: `Description of level ${score}`,
    moveUp: `Move level ${score} up`,
    moveDown: `Move level ${score} down`,
    remove: `Delete level ${score}`,
  };
}

/** Why the options cannot be shuffled, or null when they can. */
export function shuffleBlockedReason(question: DraftQuestion): string | null {
  if (canShuffleOptions(question)) return null;
  if (question.type !== 'choice') return 'Only choice questions have options to shuffle.';
  if (question.options.length < 2) return 'Add a second option to shuffle the order.';
  return 'Options named with whole numbers are always sent in numeric order, so shuffling would change nothing.';
}

/** True while no option lets the model decline to choose. */
export function canAddAbstention(options: readonly Pick<DraftOption, 'name'>[]): boolean {
  return !options.some((option) => isAbstentionOption(option.name));
}

// ---------------------------------------------------------------------------------------------------
// The question list

/** Names the button that adds a question of this type: "Add a yes/no question". */
export function addQuestionLabel(type: QuestionType): string {
  return `Add a ${QUESTION_TYPE_LABELS[type].toLowerCase()} question`;
}

/** What the "Collapse all" / "Expand all" button does next. Expanding wins unless every question is already open. */
export function bulkToggle(
  draft: Draft,
  expanded: Readonly<Record<string, boolean>>,
): { label: string; open: boolean } {
  const states = Object.values(resolveOpenStates(draft, expanded));
  const allOpen = states.length > 0 && states.every((open) => open);
  return allOpen ? { label: 'Collapse all', open: false } : { label: 'Expand all', open: true };
}

// ---------------------------------------------------------------------------------------------------
// Where focus goes

/**
 * The control to focus once a question is removed: the next question, else the previous one, else the button that
 * adds a question. Null when the question is not in the list. Work it out before the removal.
 */
export function focusAfterQuestionRemoval(
  questions: readonly { id: string }[],
  id: string,
): string | null {
  const index = questions.findIndex((question) => question.id === id);
  if (index < 0) return null;
  const neighbour = questions[index + 1] ?? questions[index - 1];
  return neighbour ? focusId.questionToggle(neighbour.id) : focusId.addQuestion;
}

/** The same for an option or a level: the next row's name, else the previous row's, else the question's add button. */
export function focusAfterItemRemoval(
  items: readonly { id: string }[],
  itemId: string,
  questionId: string,
): string | null {
  const index = items.findIndex((item) => item.id === itemId);
  if (index < 0) return null;
  const neighbour = items[index + 1] ?? items[index - 1];
  return neighbour ? focusId.itemName(neighbour.id) : focusId.addItem(questionId);
}

// ---------------------------------------------------------------------------------------------------
// Adding a row

export interface PlannedAdd {
  /** The id the new row will have, known before the edit so that focus can be requested for it. */
  id: string;
  change(draft: Draft): Draft;
}

/**
 * Works out an addition against the draft that is on screen. The returned change applies exactly that result when
 * the host still holds this draft, so the id is the one that was planned. If the host's draft has moved on, the
 * addition is made to that draft instead and the planned id is simply not found. Null when nothing would be added.
 */
export function planAdd(
  base: Draft,
  add: (draft: Draft) => { draft: Draft; id: string | null },
): PlannedAdd | null {
  const planned = add(base);
  if (planned.id === null) return null;
  return {
    id: planned.id,
    change: (current) => (current === base ? planned.draft : add(current).draft),
  };
}

// ---------------------------------------------------------------------------------------------------
// What is announced

function subject(name: string): string {
  const trimmed = name.trim();
  return trimmed === '' ? 'Question' : `Question "${trimmed}"`;
}

export function questionAddedMessage(type: QuestionType, position: number): string {
  return `${QUESTION_TYPE_LABELS[type]} question ${position} added`;
}

export function questionDuplicatedMessage(name: string, position: number): string {
  return `${subject(name)} duplicated as question ${position}`;
}

export function questionRemovedMessage(name: string): string {
  return `${subject(name)} removed`;
}

export function questionMovedMessage(
  name: string,
  direction: Direction,
  position: number,
  count: number,
): string {
  return `${subject(name)} moved ${direction}, now ${position} of ${count}`;
}

export function allQuestionsMessage(open: boolean): string {
  return open ? 'All questions expanded' : 'All questions collapsed';
}

export function optionAddedMessage(position: number, name = ''): string {
  return name === '' ? `Option ${position} added` : `Option ${position} added: ${name}`;
}

export function optionMovedMessage(direction: Direction, position: number, count: number): string {
  return `Option moved ${direction}, now option ${position} of ${count}`;
}

export function levelAddedMessage(score: number): string {
  return `Level ${score} added`;
}

export function levelMovedMessage(direction: Direction, score: number): string {
  return `Level moved ${direction}, now level ${score}`;
}

export function itemRemovedMessage(kind: 'option' | 'level'): string {
  return kind === 'option' ? 'Option removed' : 'Level removed';
}

export const OPTIONS_SHUFFLED_MESSAGE = 'Options shuffled';
