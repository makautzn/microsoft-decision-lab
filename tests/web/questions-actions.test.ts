import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuestionType } from '@shared/index';
import {
  addOption,
  addQuestion,
  blankDraft,
  duplicateQuestion,
  removeQuestion,
  updateOption,
  type Draft,
  type DraftQuestion,
} from '../../web/src/questions/draft';
import type { QuestionEditing } from '../../web/src/questions/editing';
import {
  flushFocus,
  focusId,
  registerFocusTarget,
  resetFocus,
} from '../../web/src/questions/focus';
import {
  addLevelTo,
  addOptionTo,
  addQuestionOfType,
  duplicateQuestionById,
  moveLevelBy,
  moveOptionBy,
  moveQuestionBy,
  removeLevelFrom,
  removeOptionFrom,
  removeQuestionById,
  shuffleQuestionOptions,
  toggleAllQuestions,
} from '../../web/src/questions/questionActions';

afterEach(resetFocus);

interface Harness {
  editing: QuestionEditing;
  state: { draft: Draft; expanded: Record<string, boolean> };
  announcements: string[];
}

/** A stand-in for the Playground or the Evaluate tab. Like the contract says, only a new question is opened for you. */
function harness(): Harness {
  const state: Harness['state'] = { draft: blankDraft(), expanded: {} };
  const announcements: string[] = [];
  const editing: QuestionEditing = {
    get draft() {
      return state.draft;
    },
    get expanded() {
      return state.expanded;
    },
    issues: [],
    edit(change) {
      state.draft = change(state.draft);
    },
    addQuestion(type) {
      const added = addQuestion(state.draft, type);
      state.draft = added.draft;
      state.expanded = { ...state.expanded, [added.id]: true };
      return added.id;
    },
    duplicateQuestion(id) {
      const copy = duplicateQuestion(state.draft, id);
      state.draft = copy.draft;
      return copy.id;
    },
    removeQuestion(id) {
      state.draft = removeQuestion(state.draft, id);
    },
    setOpen(id, open) {
      state.expanded = { ...state.expanded, [id]: open };
    },
    setAllOpen(open) {
      state.expanded = Object.fromEntries(
        state.draft.questions.map((question) => [question.id, open]),
      );
    },
    announce(message) {
      announcements.push(message);
    },
  };
  return { editing, state, announcements };
}

/** Questions are named after their type: check, category and rating. */
function setup(...types: QuestionType[]): Harness {
  const host = harness();
  for (const type of types) host.editing.addQuestion(type);
  return host;
}

function find(host: Harness, name: string): DraftQuestion {
  const found = host.state.draft.questions.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`No question named ${name}`);
  return found;
}

const names = (host: Harness): string[] =>
  host.state.draft.questions.map((question) => question.name);
const ids = (items: readonly { id: string }[]): string[] => items.map((item) => item.id);

function last<T>(items: readonly T[]): T {
  const item = items.at(-1);
  if (item === undefined) throw new Error('Expected at least one item');
  return item;
}

/** Puts a stand-in control under the id, as the screen would once it has rendered, and reports whether focus reached it. */
function focusLands(id: string): boolean {
  const focus = vi.fn();
  registerFocusTarget(id)({ isConnected: true, focus } as unknown as HTMLElement);
  return flushFocus() && focus.mock.calls.length === 1;
}

describe('questions', () => {
  it('adds a question at the end, focuses its name and says which one it is', () => {
    const host = setup('noul');
    addQuestionOfType(host.editing, 'choice');
    const added = last(host.state.draft.questions);
    expect(added.type).toBe('choice');
    expect(host.state.draft.questions).toHaveLength(2);
    expect(focusLands(focusId.questionName(added.id))).toBe(true);
    expect(host.announcements).toEqual(['Choice question 2 added']);
  });

  it('opens a duplicate, focuses its name and says where it went', () => {
    const host = setup('noul', 'choice');
    duplicateQuestionById(host.editing, find(host, 'check').id);
    expect(names(host)).toEqual(['check', 'check_copy', 'category']);
    const copy = find(host, 'check_copy');
    expect(host.state.expanded[copy.id]).toBe(true);
    expect(focusLands(focusId.questionName(copy.id))).toBe(true);
    expect(host.announcements).toEqual(['Question "check" duplicated as question 2']);
  });

  it('does nothing to duplicate a question that is gone', () => {
    const host = setup('noul');
    duplicateQuestionById(host.editing, 'no-such-question');
    expect(host.state.draft.questions).toHaveLength(1);
    expect(host.announcements).toEqual([]);
    expect(flushFocus()).toBe(false);
  });

  it('focuses the next question once one is removed', () => {
    const host = setup('noul', 'choice', 'score');
    const rating = find(host, 'rating');
    removeQuestionById(host.editing, find(host, 'category').id);
    expect(names(host)).toEqual(['check', 'rating']);
    expect(focusLands(focusId.questionToggle(rating.id))).toBe(true);
    expect(host.announcements).toEqual(['Question "category" removed']);
  });

  it('focuses the previous question when the last one is removed', () => {
    const host = setup('noul', 'choice');
    const check = find(host, 'check');
    removeQuestionById(host.editing, find(host, 'category').id);
    expect(focusLands(focusId.questionToggle(check.id))).toBe(true);
  });

  it('focuses the add button when no question is left', () => {
    const host = setup('noul');
    removeQuestionById(host.editing, find(host, 'check').id);
    expect(host.state.draft.questions).toEqual([]);
    expect(focusLands(focusId.addQuestion)).toBe(true);
  });

  it('moves a question, keeps focus on its actions button and says where it is now', () => {
    const host = setup('noul', 'choice', 'score');
    const category = find(host, 'category');
    moveQuestionBy(host.editing, category.id, 'up');
    expect(names(host)).toEqual(['category', 'check', 'rating']);
    expect(focusLands(focusId.questionMore(category.id))).toBe(true);
    expect(host.announcements).toEqual(['Question "category" moved up, now 1 of 3']);
  });

  it('does nothing to move a question past either end', () => {
    const host = setup('noul', 'choice');
    const check = find(host, 'check');
    const category = find(host, 'category');
    moveQuestionBy(host.editing, check.id, 'up');
    moveQuestionBy(host.editing, category.id, 'down');
    expect(names(host)).toEqual(['check', 'category']);
    expect(host.announcements).toEqual([]);
    expect(focusLands(focusId.questionMore(check.id))).toBe(false);
    expect(focusLands(focusId.questionMore(category.id))).toBe(false);
  });

  it('collapses every question when all are open, then expands them again', () => {
    const host = setup('noul', 'choice');
    toggleAllQuestions(host.editing);
    expect(Object.values(host.state.expanded)).toEqual([false, false]);
    toggleAllQuestions(host.editing);
    expect(Object.values(host.state.expanded)).toEqual([true, true]);
    expect(host.announcements).toEqual(['All questions collapsed', 'All questions expanded']);
  });
});

describe('options', () => {
  function choice(): { host: Harness; id: string } {
    const host = setup('choice');
    return { host, id: find(host, 'category').id };
  }

  it('adds a blank option and focuses its name', () => {
    const { host, id } = choice();
    addOptionTo(host.editing, id);
    const options = find(host, 'category').options;
    expect(options).toHaveLength(3);
    expect(last(options).name).toBe('');
    expect(focusLands(focusId.itemName(last(options).id))).toBe(true);
    expect(host.announcements).toEqual(['Option 3 added']);
  });

  it('adds the cannot_tell option once and not a second time', () => {
    const { host, id } = choice();
    addOptionTo(host.editing, id, true);
    const options = find(host, 'category').options;
    expect(last(options).name).toBe('cannot_tell');
    expect(focusLands(focusId.itemName(last(options).id))).toBe(true);
    addOptionTo(host.editing, id, true);
    expect(find(host, 'category').options).toHaveLength(3);
    expect(host.announcements).toEqual(['Option 3 added: cannot_tell']);
  });

  it('focuses the next option after one is removed, else the previous, else the add button', () => {
    const { host, id } = choice();
    host.editing.edit((draft) => addOption(draft, id, 'option_c').draft);
    const [a = '', b = '', c = ''] = ids(find(host, 'category').options);
    removeOptionFrom(host.editing, id, b);
    expect(focusLands(focusId.itemName(c))).toBe(true);
    removeOptionFrom(host.editing, id, c);
    expect(focusLands(focusId.itemName(a))).toBe(true);
    removeOptionFrom(host.editing, id, a);
    expect(find(host, 'category').options).toEqual([]);
    expect(focusLands(focusId.addItem(id))).toBe(true);
    expect(host.announcements).toEqual(['Option removed', 'Option removed', 'Option removed']);
  });

  it('moves an option, keeps focus on the button that was pressed and says where it is now', () => {
    const { host, id } = choice();
    const [a = '', b = ''] = ids(find(host, 'category').options);
    moveOptionBy(host.editing, id, b, 'up');
    expect(ids(find(host, 'category').options)).toEqual([b, a]);
    expect(focusLands(focusId.itemMove(b, 'up'))).toBe(true);
    expect(host.announcements).toEqual(['Option moved up, now option 1 of 2']);
  });

  it('does nothing to move an option past either end', () => {
    const { host, id } = choice();
    const before = ids(find(host, 'category').options);
    const [a = '', b = ''] = before;
    moveOptionBy(host.editing, id, a, 'up');
    moveOptionBy(host.editing, id, b, 'down');
    expect(ids(find(host, 'category').options)).toEqual(before);
    expect(host.announcements).toEqual([]);
    expect(focusLands(focusId.itemMove(a, 'up'))).toBe(false);
  });

  it('shuffles the options and keeps every one of them', () => {
    const { host, id } = choice();
    host.editing.edit((draft) => addOption(draft, id, 'option_c').draft);
    const before = ids(find(host, 'category').options);
    shuffleQuestionOptions(host.editing, id, 7);
    const after = ids(find(host, 'category').options);
    expect(after).not.toEqual(before);
    expect([...after].sort()).toEqual([...before].sort());
    expect(host.announcements).toEqual(['Options shuffled']);
  });

  it('leaves the options alone when they are numbers, because shuffling would change nothing', () => {
    const { host, id } = choice();
    const [a = '', b = ''] = ids(find(host, 'category').options);
    host.editing.edit((draft) =>
      updateOption(updateOption(draft, id, a, { name: '1' }), id, b, { name: '2' }),
    );
    const before = host.state.draft;
    shuffleQuestionOptions(host.editing, id, 7);
    expect(host.state.draft).toBe(before);
    expect(host.announcements).toEqual([]);
  });
});

describe('levels', () => {
  function score(): { host: Harness; id: string } {
    const host = setup('score');
    return { host, id: find(host, 'rating').id };
  }

  it('adds a level, counting scores from 0, and focuses its description', () => {
    const { host, id } = score();
    addLevelTo(host.editing, id);
    const levels = find(host, 'rating').levels;
    expect(levels).toHaveLength(4);
    expect(focusLands(focusId.itemName(last(levels).id))).toBe(true);
    expect(host.announcements).toEqual(['Level 3 added']);
  });

  it('focuses the next level after one is removed, else the previous, else the add button', () => {
    const { host, id } = score();
    const [low = '', medium = '', high = ''] = ids(find(host, 'rating').levels);
    removeLevelFrom(host.editing, id, medium);
    expect(focusLands(focusId.itemName(high))).toBe(true);
    removeLevelFrom(host.editing, id, high);
    expect(focusLands(focusId.itemName(low))).toBe(true);
    removeLevelFrom(host.editing, id, low);
    expect(find(host, 'rating').levels).toEqual([]);
    expect(focusLands(focusId.addItem(id))).toBe(true);
    expect(host.announcements).toEqual(['Level removed', 'Level removed', 'Level removed']);
  });

  it('moves a level and says which score it stands for now', () => {
    const { host, id } = score();
    const [low = '', medium = '', high = ''] = ids(find(host, 'rating').levels);
    moveLevelBy(host.editing, id, high, 'up');
    expect(ids(find(host, 'rating').levels)).toEqual([low, high, medium]);
    expect(focusLands(focusId.itemMove(high, 'up'))).toBe(true);
    expect(host.announcements).toEqual(['Level moved up, now level 1']);
  });

  it('does nothing to move a level past either end', () => {
    const { host, id } = score();
    const before = ids(find(host, 'rating').levels);
    const [low = '', , high = ''] = before;
    moveLevelBy(host.editing, id, low, 'up');
    moveLevelBy(host.editing, id, high, 'down');
    expect(ids(find(host, 'rating').levels)).toEqual(before);
    expect(host.announcements).toEqual([]);
  });
});

describe('a question that is gone', () => {
  it('is left alone by every option and level action', () => {
    const host = setup('choice');
    const before = host.state.draft;
    addOptionTo(host.editing, 'gone');
    addOptionTo(host.editing, 'gone', true);
    removeOptionFrom(host.editing, 'gone', 'o');
    moveOptionBy(host.editing, 'gone', 'o', 'up');
    shuffleQuestionOptions(host.editing, 'gone', 1);
    addLevelTo(host.editing, 'gone');
    removeLevelFrom(host.editing, 'gone', 'l');
    moveLevelBy(host.editing, 'gone', 'l', 'down');
    expect(host.state.draft).toBe(before);
    expect(host.announcements).toEqual([]);
    expect(flushFocus()).toBe(false);
  });
});
