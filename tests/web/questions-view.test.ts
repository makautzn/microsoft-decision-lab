import { describe, expect, it } from 'vitest';
import type { QuestionType } from '@shared/index';
import {
  addAbstentionOption,
  addOption,
  addQuestion,
  blankDraft,
  newOption,
  newQuestion,
  updateQuestion,
  type Draft,
  type DraftIssue,
  type DraftQuestion,
} from '../../web/src/questions/draft';
import { focusId } from '../../web/src/questions/focus';
import {
  addQuestionLabel,
  bulkToggle,
  canAddAbstention,
  focusAfterItemRemoval,
  focusAfterQuestionRemoval,
  levelLabels,
  moveAvailability,
  moveTarget,
  optionAddedMessage,
  optionLabels,
  planAdd,
  questionDuplicatedMessage,
  questionFlags,
  questionMovedMessage,
  questionRemovedMessage,
  questionView,
  shuffleBlockedReason,
} from '../../web/src/questions/questionView';

const issue = (severity: DraftIssue['severity'], code: string): DraftIssue => ({
  severity,
  code,
  path: 'questions.x',
  message: code,
});

const rows = (...ids: string[]): { id: string }[] => ids.map((id) => ({ id }));

function choiceWith(...names: string[]): DraftQuestion {
  return { ...newQuestion('choice', 'category'), options: names.map((name) => newOption(name)) };
}

function draftOf(...types: QuestionType[]): { draft: Draft; ids: string[] } {
  let draft = blankDraft();
  const ids: string[] = [];
  for (const type of types) {
    const added = addQuestion(draft, type);
    draft = added.draft;
    ids.push(added.id);
  }
  return { draft, ids };
}

describe('questionView', () => {
  it('names a question that has no name yet', () => {
    const view = questionView({ name: '   ', type: 'noul' }, []);
    expect(view.title).toBe('Unnamed question');
    expect(view.named).toBe(false);
    expect(view.toggleLabel).toBe('Unnamed question, Yes/no');
    expect(view.actionsLabel).toBe('Actions for Unnamed question');
  });

  it('puts the name, the type and the problems in the toggle label, leaving suggestions out', () => {
    const issues = [
      issue('error', 'a'),
      issue('warning', 'b'),
      issue('warning', 'c'),
      issue('info', 'd'),
    ];
    const view = questionView({ name: ' team ', type: 'choice' }, issues);
    expect(view.title).toBe('team');
    expect(view.problems).toBe('1 error, 2 warnings');
    expect(view.toggleLabel).toBe('team, Choice, 1 error, 2 warnings');
    expect(view.counts).toEqual({ errors: 1, warnings: 2, infos: 1 });
  });

  it('picks the icon from the more serious kind of problem', () => {
    const worst = (...issues: DraftIssue[]) =>
      questionView({ name: 'q', type: 'score' }, issues).worst;
    expect(worst(issue('warning', 'a'), issue('error', 'b'))).toBe('error');
    expect(worst(issue('warning', 'a'))).toBe('warning');
    expect(worst(issue('info', 'a'))).toBeNull();
    expect(worst()).toBeNull();
  });
});

describe('questionFlags', () => {
  it('marks a field only for an error about it', () => {
    expect(questionFlags([issue('error', 'question.name.duplicate')]).name).toBe(true);
    expect(questionFlags([issue('error', 'question.noul.empty')]).noul).toBe(true);
    expect(questionFlags([issue('error', 'question.choice.empty_option')]).blankOption).toBe(true);
    expect(questionFlags([issue('error', 'question.score.empty_level')]).blankLevel).toBe(true);
  });

  it('leaves the fields alone for warnings, suggestions and errors about something else', () => {
    const none = { name: false, noul: false, blankOption: false, blankLevel: false };
    expect(
      questionFlags([
        issue('warning', 'question.noul.one_sided'),
        issue('info', 'question.choice.undescribed'),
      ]),
    ).toEqual(none);
    expect(
      questionFlags([
        issue('error', 'question.choice.no_options'),
        issue('error', 'question.score.no_levels'),
      ]),
    ).toEqual(none);
    expect(questionFlags([])).toEqual(none);
  });
});

describe('moving rows', () => {
  it('says which way a row can move', () => {
    expect(moveAvailability(0, 1)).toEqual({ up: false, down: false });
    expect(moveAvailability(0, 3)).toEqual({ up: false, down: true });
    expect(moveAvailability(1, 3)).toEqual({ up: true, down: true });
    expect(moveAvailability(2, 3)).toEqual({ up: true, down: false });
    expect(moveAvailability(3, 3)).toEqual({ up: false, down: false });
    expect(moveAvailability(-1, 3)).toEqual({ up: false, down: false });
  });

  it('finds where a row would land, and nowhere at the ends or for a row that is gone', () => {
    const items = rows('a', 'b', 'c');
    expect(moveTarget(items, 'b', 'up')).toBe(0);
    expect(moveTarget(items, 'b', 'down')).toBe(2);
    expect(moveTarget(items, 'a', 'up')).toBeNull();
    expect(moveTarget(items, 'c', 'down')).toBeNull();
    expect(moveTarget(items, 'zzz', 'down')).toBeNull();
  });
});

describe('row names', () => {
  it('names options by position, counting from 1', () => {
    expect(optionLabels(2)).toEqual({
      name: 'Name of option 2',
      description: 'Description of option 2',
      moveUp: 'Move option 2 up',
      moveDown: 'Move option 2 down',
      remove: 'Delete option 2',
    });
  });

  it('names levels by the score they stand for, counting from 0', () => {
    expect(levelLabels(0)).toEqual({
      text: 'Description of level 0',
      moveUp: 'Move level 0 up',
      moveDown: 'Move level 0 down',
      remove: 'Delete level 0',
    });
  });

  it('names each add button after what it adds', () => {
    expect(addQuestionLabel('noul')).toBe('Add a yes/no question');
    expect(addQuestionLabel('choice')).toBe('Add a choice question');
    expect(addQuestionLabel('score')).toBe('Add a score question');
  });
});

describe('shuffling and abstaining', () => {
  it('allows shuffling when there are two or more options that are not numbers', () => {
    expect(shuffleBlockedReason(choiceWith('red', 'blue'))).toBeNull();
  });

  it('explains why shuffling is blocked', () => {
    expect(shuffleBlockedReason(choiceWith('red'))).toMatch(/second option/);
    expect(shuffleBlockedReason(choiceWith('1', '2'))).toMatch(/whole numbers/);
    expect(shuffleBlockedReason(newQuestion('score', 'rating'))).toMatch(/choice questions/);
  });

  it('offers the abstention option only while none exists', () => {
    expect(canAddAbstention([])).toBe(true);
    expect(canAddAbstention([{ name: 'red' }, { name: 'blue' }])).toBe(true);
    expect(canAddAbstention([{ name: 'red' }, { name: 'cannot_tell' }])).toBe(false);
    expect(canAddAbstention([{ name: 'Unknown' }])).toBe(false);
  });
});

describe('bulkToggle', () => {
  it('offers to expand when there is nothing to collapse', () => {
    expect(bulkToggle(blankDraft(), {})).toEqual({ label: 'Expand all', open: true });
  });

  it('offers to collapse once every question is open, by default for a short list', () => {
    const { draft } = draftOf('noul', 'choice');
    expect(bulkToggle(draft, {})).toEqual({ label: 'Collapse all', open: false });
  });

  it('offers to expand while any question is closed', () => {
    const { draft, ids } = draftOf('noul', 'choice');
    expect(bulkToggle(draft, { [ids[1] ?? '']: false })).toEqual({
      label: 'Expand all',
      open: true,
    });
  });

  it('starts a long list with only the first question open, so it offers to expand', () => {
    const { draft, ids } = draftOf('noul', 'noul', 'noul', 'noul');
    expect(bulkToggle(draft, {}).open).toBe(true);
    expect(bulkToggle(draft, Object.fromEntries(ids.map((id) => [id, true])))).toEqual({
      label: 'Collapse all',
      open: false,
    });
  });
});

describe('where focus goes after a removal', () => {
  it('moves to the next question, else the previous one', () => {
    const questions = rows('a', 'b', 'c');
    expect(focusAfterQuestionRemoval(questions, 'b')).toBe(focusId.questionToggle('c'));
    expect(focusAfterQuestionRemoval(questions, 'a')).toBe(focusId.questionToggle('b'));
    expect(focusAfterQuestionRemoval(questions, 'c')).toBe(focusId.questionToggle('b'));
  });

  it('falls back to the add button when the last question goes, and to nothing for a question that is gone', () => {
    expect(focusAfterQuestionRemoval(rows('a'), 'a')).toBe(focusId.addQuestion);
    expect(focusAfterQuestionRemoval(rows('a'), 'zzz')).toBeNull();
  });

  it("moves to the next row's name, else the previous row's, for an option or a level", () => {
    const items = rows('a', 'b', 'c');
    expect(focusAfterItemRemoval(items, 'b', 'q')).toBe(focusId.itemName('c'));
    expect(focusAfterItemRemoval(items, 'c', 'q')).toBe(focusId.itemName('b'));
  });

  it("falls back to the question's add button when the last row goes, and to nothing for a row that is gone", () => {
    expect(focusAfterItemRemoval(rows('a'), 'a', 'q')).toBe(focusId.addItem('q'));
    expect(focusAfterItemRemoval(rows('a'), 'zzz', 'q')).toBeNull();
  });
});

describe('planAdd', () => {
  function choiceDraft(): { draft: Draft; id: string } {
    const { draft, ids } = draftOf('choice');
    return { draft, id: ids[0] ?? '' };
  }

  it("knows the new row's id before the edit and applies exactly that result", () => {
    const { draft, id } = choiceDraft();
    const plan = planAdd(draft, (current) => addOption(current, id));
    expect(plan).not.toBeNull();
    const next = plan?.change(draft);
    const options = next?.questions[0]?.options ?? [];
    expect(options).toHaveLength(3);
    expect(options.at(-1)?.id).toBe(plan?.id);
  });

  it('adds to the draft the host holds now when it has moved on', () => {
    const { draft, id } = choiceDraft();
    const plan = planAdd(draft, (current) => addOption(current, id));
    const moved = updateQuestion(draft, id, { name: 'renamed' });
    const next = plan?.change(moved);
    expect(next?.questions[0]?.name).toBe('renamed');
    expect(next?.questions[0]?.options).toHaveLength(3);
  });

  it('plans nothing when nothing would be added', () => {
    const { draft, id } = choiceDraft();
    expect(planAdd(draft, (current) => addOption(current, 'no-such-question'))).toBeNull();
    const withAbstention = addAbstentionOption(draft, id).draft;
    expect(planAdd(withAbstention, (current) => addAbstentionOption(current, id))).toBeNull();
  });
});

describe('announcements', () => {
  it('speaks of a question without a name as just "Question"', () => {
    expect(questionDuplicatedMessage('team', 3)).toBe('Question "team" duplicated as question 3');
    expect(questionDuplicatedMessage('  ', 3)).toBe('Question duplicated as question 3');
    expect(questionRemovedMessage('team')).toBe('Question "team" removed');
    expect(questionRemovedMessage('')).toBe('Question removed');
    expect(questionMovedMessage('team', 'up', 1, 3)).toBe('Question "team" moved up, now 1 of 3');
  });

  it('names the option that was added only when it has a name', () => {
    expect(optionAddedMessage(3)).toBe('Option 3 added');
    expect(optionAddedMessage(3, 'cannot_tell')).toBe('Option 3 added: cannot_tell');
  });
});
