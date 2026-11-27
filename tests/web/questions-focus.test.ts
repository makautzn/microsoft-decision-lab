import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addQuestion,
  blankDraft,
  checkDraft,
  draftToRequest,
  formatJsonText,
  requestToDraft,
  updateQuestion,
} from '../../web/src/questions/draft';
import {
  flushFocus,
  focusId,
  registerFocusTarget,
  requestFocus,
  resetFocus,
} from '../../web/src/questions/focus';
import { STARTER_REQUEST } from '../../web/src/tabs/playground/starter';

function fakeElement(connected = true): { node: HTMLElement; focus: ReturnType<typeof vi.fn> } {
  const focus = vi.fn();
  return { node: { isConnected: connected, focus } as unknown as HTMLElement, focus };
}

describe('checking a draft', () => {
  it('returns the same check, and the same request, for the same draft', () => {
    const draft = requestToDraft(STARTER_REQUEST);
    const first = checkDraft(draft);
    expect(checkDraft(draft)).toBe(first);
    expect(first.request).toBe(checkDraft(draft).request);
    expect(first).toEqual(draftToRequest(draft));
  });

  it('checks again once the draft is a different object', () => {
    const added = addQuestion(blankDraft(), 'noul');
    const first = checkDraft(added.draft);
    expect(first.valid).toBe(false);
    const edited = updateQuestion({ ...added.draft, stateText: 'A booking.' }, added.id, {
      instructions: 'Is it risky?',
    });
    const second = checkDraft(edited);
    expect(second).not.toBe(first);
    expect(second.valid).toBe(true);
    expect(second.request).not.toBeNull();
  });
});

describe('formatting JSON text', () => {
  it('indents valid JSON by two spaces', () => {
    expect(formatJsonText('{"a":[1,2],"b":{"c":null}}')).toBe(
      '{\n  "a": [\n    1,\n    2\n  ],\n  "b": {\n    "c": null\n  }\n}',
    );
  });

  it('accepts surrounding whitespace and a bare JSON string', () => {
    expect(formatJsonText('  \n"text"\n ')).toBe('"text"');
  });

  it('returns null for empty or invalid text so that the caller can leave it alone', () => {
    expect(formatJsonText('')).toBeNull();
    expect(formatJsonText('   ')).toBeNull();
    expect(formatJsonText('{"a":')).toBeNull();
    expect(formatJsonText('not json')).toBeNull();
  });
});

describe('keeping focus on the right control', () => {
  afterEach(() => resetFocus());

  it('focuses the requested control once, after it has registered', () => {
    const target = fakeElement();
    requestFocus(focusId.questionName('q1'));
    registerFocusTarget(focusId.questionName('q1'))(target.node);
    expect(flushFocus()).toBe(true);
    expect(target.focus).toHaveBeenCalledTimes(1);
    expect(flushFocus()).toBe(false);
    expect(target.focus).toHaveBeenCalledTimes(1);
  });

  it('drops a request whose control is missing instead of focusing something later', () => {
    const late = fakeElement();
    requestFocus(focusId.addItem('q9'));
    expect(flushFocus()).toBe(false);
    registerFocusTarget(focusId.addItem('q9'))(late.node);
    expect(flushFocus()).toBe(false);
    expect(late.focus).not.toHaveBeenCalled();
  });

  it('does not focus a control that has left the page', () => {
    const detached = fakeElement(false);
    registerFocusTarget(focusId.itemName('o3'))(detached.node);
    requestFocus(focusId.itemName('o3'));
    expect(flushFocus()).toBe(false);
    expect(detached.focus).not.toHaveBeenCalled();
  });

  it('forgets a control when it unmounts, but not when a newer control already took its id', () => {
    const first = fakeElement();
    const second = fakeElement();
    const releaseFirst = registerFocusTarget('same');
    releaseFirst(first.node);
    registerFocusTarget('same')(second.node);
    releaseFirst(null);
    requestFocus('same');
    expect(flushFocus()).toBe(true);
    expect(second.focus).toHaveBeenCalledTimes(1);
    expect(first.focus).not.toHaveBeenCalled();

    const only = fakeElement();
    const release = registerFocusTarget('only');
    release(only.node);
    release(null);
    requestFocus('only');
    expect(flushFocus()).toBe(false);
  });

  it('builds distinct ids for every control it can target', () => {
    const ids = [
      focusId.addQuestion,
      focusId.questionName('q1'),
      focusId.questionToggle('q1'),
      focusId.questionMore('q1'),
      focusId.itemName('o1'),
      focusId.itemMove('o1', 'up'),
      focusId.itemMove('o1', 'down'),
      focusId.addItem('q1'),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });
});
