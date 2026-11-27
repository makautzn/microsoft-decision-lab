import type { QuestionType } from '@shared/index';
import type { Draft, DraftIssue } from './draft';

/**
 * What the question editors need from the tab that hosts them. The Playground and the Evaluate tab each
 * keep their own draft and supply this object, so the editors never import a store.
 */
export interface QuestionEditing {
  draft: Draft;
  /** Issues from `checkDraft`, or a filtered copy of them. */
  issues: readonly DraftIssue[];
  /** Open or closed sections by question id. Questions without an entry follow `isQuestionOpen`. */
  expanded: Readonly<Record<string, boolean>>;
  /** Applies a pure change to the draft. */
  edit(change: (draft: Draft) => Draft): void;
  /** Adds a question of this type, opens it and returns its id. */
  addQuestion(type: QuestionType): string;
  /** Returns the id of the copy, or null when the question no longer exists. */
  duplicateQuestion(id: string): string | null;
  /** Removes a question. The host decides whether to offer undo. */
  removeQuestion(id: string): void;
  setOpen(id: string, open: boolean): void;
  setAllOpen(open: boolean): void;
  /** Says something to screen readers without moving focus. */
  announce(message: string): void;
}

/** A question section is open unless the user closed it. With many questions only the first starts open. */
export function isQuestionOpen(
  expanded: Readonly<Record<string, boolean>>,
  id: string,
  index: number,
  count: number,
): boolean {
  return expanded[id] ?? (index === 0 || count <= 3);
}

/** The open state of every question, with defaults filled in. Use it before adding a question so the others keep their state. */
export function resolveOpenStates(
  draft: Draft,
  expanded: Readonly<Record<string, boolean>>,
): Record<string, boolean> {
  const { questions } = draft;
  return Object.fromEntries(
    questions.map((question, index) => [
      question.id,
      isQuestionOpen(expanded, question.id, index, questions.length),
    ]),
  );
}
