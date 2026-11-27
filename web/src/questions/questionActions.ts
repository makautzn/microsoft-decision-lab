import type { QuestionType } from '@shared/index';
import {
  ABSTENTION_OPTION_NAME,
  addAbstentionOption,
  addLevel,
  addOption,
  moveLevel,
  moveOption,
  moveQuestion,
  removeLevel,
  removeOption,
  shuffleOptions,
  type DraftQuestion,
} from './draft';
import type { QuestionEditing } from './editing';
import { focusId, requestFocus } from './focus';
import {
  allQuestionsMessage,
  bulkToggle,
  deltaOf,
  focusAfterItemRemoval,
  focusAfterQuestionRemoval,
  itemRemovedMessage,
  levelAddedMessage,
  levelMovedMessage,
  moveTarget,
  optionAddedMessage,
  optionMovedMessage,
  OPTIONS_SHUFFLED_MESSAGE,
  planAdd,
  questionAddedMessage,
  questionDuplicatedMessage,
  questionMovedMessage,
  questionRemovedMessage,
  shuffleBlockedReason,
  type Direction,
} from './questionView';

/**
 * What the buttons in the question editors do. Each action edits through the host, asks for focus to land where
 * the person is working once the screen has re-rendered (the host flushes it), and says what happened. They are
 * kept apart from the components so that a stand-in host can test them.
 */

function findQuestion(
  editing: QuestionEditing,
  questionId: string,
): { question: DraftQuestion; index: number } | null {
  const index = editing.draft.questions.findIndex((question) => question.id === questionId);
  const question = editing.draft.questions[index];
  return question ? { question, index } : null;
}

// ---------------------------------------------------------------------------------------------------
// Questions

export function addQuestionOfType(editing: QuestionEditing, type: QuestionType): void {
  const position = editing.draft.questions.length + 1;
  const id = editing.addQuestion(type);
  requestFocus(focusId.questionName(id));
  editing.announce(questionAddedMessage(type, position));
}

export function duplicateQuestionById(editing: QuestionEditing, id: string): void {
  const found = findQuestion(editing, id);
  if (!found) return;
  const copy = editing.duplicateQuestion(id);
  if (copy === null) return;
  // The name can only take focus once the copy is open, and a host is not bound to open it.
  editing.setOpen(copy, true);
  requestFocus(focusId.questionName(copy));
  editing.announce(questionDuplicatedMessage(found.question.name, found.index + 2));
}

export function removeQuestionById(editing: QuestionEditing, id: string): void {
  const found = findQuestion(editing, id);
  const next = focusAfterQuestionRemoval(editing.draft.questions, id);
  if (!found || next === null) return;
  requestFocus(next);
  editing.removeQuestion(id);
  editing.announce(questionRemovedMessage(found.question.name));
}

export function moveQuestionBy(editing: QuestionEditing, id: string, direction: Direction): void {
  const found = findQuestion(editing, id);
  const target = moveTarget(editing.draft.questions, id, direction);
  if (!found || target === null) return;
  requestFocus(focusId.questionMore(id));
  editing.edit((draft) => moveQuestion(draft, id, deltaOf(direction)));
  editing.announce(
    questionMovedMessage(
      found.question.name,
      direction,
      target + 1,
      editing.draft.questions.length,
    ),
  );
}

/** Opens every question, or closes them all when every one is already open. */
export function toggleAllQuestions(editing: QuestionEditing): void {
  const { open } = bulkToggle(editing.draft, editing.expanded);
  editing.setAllOpen(open);
  editing.announce(allQuestionsMessage(open));
}

// ---------------------------------------------------------------------------------------------------
// Options of a choice question

/** Adds a blank option, or the option that lets the model decline to choose. */
export function addOptionTo(
  editing: QuestionEditing,
  questionId: string,
  abstention = false,
): void {
  const found = findQuestion(editing, questionId);
  if (!found) return;
  const plan = planAdd(editing.draft, (draft) =>
    abstention ? addAbstentionOption(draft, questionId) : addOption(draft, questionId),
  );
  if (!plan) return;
  requestFocus(focusId.itemName(plan.id));
  editing.edit(plan.change);
  editing.announce(
    optionAddedMessage(found.question.options.length + 1, abstention ? ABSTENTION_OPTION_NAME : ''),
  );
}

export function removeOptionFrom(
  editing: QuestionEditing,
  questionId: string,
  optionId: string,
): void {
  const found = findQuestion(editing, questionId);
  if (!found) return;
  const next = focusAfterItemRemoval(found.question.options, optionId, questionId);
  if (next === null) return;
  requestFocus(next);
  editing.edit((draft) => removeOption(draft, questionId, optionId));
  editing.announce(itemRemovedMessage('option'));
}

export function moveOptionBy(
  editing: QuestionEditing,
  questionId: string,
  optionId: string,
  direction: Direction,
): void {
  const found = findQuestion(editing, questionId);
  if (!found) return;
  const { options } = found.question;
  const target = moveTarget(options, optionId, direction);
  if (target === null) return;
  requestFocus(focusId.itemMove(optionId, direction));
  editing.edit((draft) => moveOption(draft, questionId, optionId, deltaOf(direction)));
  editing.announce(optionMovedMessage(direction, target + 1, options.length));
}

/** Puts the options in a random order. Does nothing when shuffling would change nothing. */
export function shuffleQuestionOptions(
  editing: QuestionEditing,
  questionId: string,
  seed: number = Math.random(),
): void {
  const found = findQuestion(editing, questionId);
  if (!found || shuffleBlockedReason(found.question) !== null) return;
  editing.edit((draft) => shuffleOptions(draft, questionId, seed));
  editing.announce(OPTIONS_SHUFFLED_MESSAGE);
}

// ---------------------------------------------------------------------------------------------------
// Levels of a score question

export function addLevelTo(editing: QuestionEditing, questionId: string): void {
  const found = findQuestion(editing, questionId);
  if (!found) return;
  const plan = planAdd(editing.draft, (draft) => addLevel(draft, questionId));
  if (!plan) return;
  requestFocus(focusId.itemName(plan.id));
  editing.edit(plan.change);
  editing.announce(levelAddedMessage(found.question.levels.length));
}

export function removeLevelFrom(
  editing: QuestionEditing,
  questionId: string,
  levelId: string,
): void {
  const found = findQuestion(editing, questionId);
  if (!found) return;
  const next = focusAfterItemRemoval(found.question.levels, levelId, questionId);
  if (next === null) return;
  requestFocus(next);
  editing.edit((draft) => removeLevel(draft, questionId, levelId));
  editing.announce(itemRemovedMessage('level'));
}

export function moveLevelBy(
  editing: QuestionEditing,
  questionId: string,
  levelId: string,
  direction: Direction,
): void {
  const found = findQuestion(editing, questionId);
  if (!found) return;
  const target = moveTarget(found.question.levels, levelId, direction);
  if (target === null) return;
  requestFocus(focusId.itemMove(levelId, direction));
  editing.edit((draft) => moveLevel(draft, questionId, levelId, deltaOf(direction)));
  editing.announce(levelMovedMessage(direction, target));
}
