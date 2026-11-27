import { useMemo, type RefCallback } from 'react';

/**
 * Keeps keyboard focus where the person is working when an edit adds, removes or moves a row.
 *
 * Rows register the control that should receive focus under a stable id. An edit asks for focus with
 * `requestFocus`, and once the screen has re-rendered the Playground calls `flushFocus`. The request is
 * one-shot: if its target is gone it is dropped, so focus never jumps later for an old reason.
 */

const targets = new Map<string, HTMLElement>();
let pending: string | null = null;

export const focusId = {
  /** The first of the buttons that add a question. */
  addQuestion: 'add-question',
  questionName: (questionId: string) => `question:${questionId}:name`,
  questionToggle: (questionId: string) => `question:${questionId}:toggle`,
  questionMore: (questionId: string) => `question:${questionId}:more`,
  /** The name field of an option or a level. */
  itemName: (itemId: string) => `item:${itemId}:name`,
  itemMove: (itemId: string, direction: 'up' | 'down') => `item:${itemId}:${direction}`,
  /** The button that adds an option, a level or a criterion to a question. */
  addItem: (questionId: string) => `question:${questionId}:add-item`,
} as const;

/** A ref callback that makes the element the focus target for `id`. */
export function registerFocusTarget(id: string): RefCallback<HTMLElement> {
  let mine: HTMLElement | null = null;
  return (node) => {
    if (node) {
      mine = node;
      targets.set(id, node);
      return;
    }
    // Another element may have taken the id over before this one is released.
    if (mine && targets.get(id) === mine) targets.delete(id);
    mine = null;
  };
}

export function useFocusTarget(id: string): RefCallback<HTMLElement> {
  return useMemo(() => registerFocusTarget(id), [id]);
}

export function requestFocus(id: string): void {
  pending = id;
}

/** Moves focus to the requested target if it is on the page. Returns whether focus moved. */
export function flushFocus(): boolean {
  const id = pending;
  if (id === null) return false;
  pending = null;
  const node = targets.get(id);
  if (!node || !node.isConnected) return false;
  node.focus();
  return true;
}

export function resetFocus(): void {
  targets.clear();
  pending = null;
}
