import { describe, expect, it } from 'vitest';
import type { DecisionRequest, Scenario } from '@shared/index';
import {
  formatRunTime,
  groupExamples,
  isRunShortcut,
  isStaleAnswer,
  runLabel,
  runStatusText,
  scenarioIdForRun,
} from '../../web/src/tabs/playground/runStatus';
import { STARTER_ID, STARTER_INFO, type ExampleInfo } from '../../web/src/tabs/playground/starter';

const request: DecisionRequest = {
  state: 'Booking BK-1',
  questions: { fraud_risk: { type: 'noul', instructions: 'Is this booking fraudulent?' } },
};

const example: ExampleInfo = {
  id: 'f1-order-risk-at-booking',
  title: 'Order risk at booking',
  summary: 'S',
  whatToNotice: [],
};

describe('the status beside the Run button', () => {
  const base = { running: false, errorCount: 0, mode: 'live', configured: true } as const;

  it('says a run is in progress before anything else', () => {
    expect(runStatusText({ ...base, running: true, errorCount: 3 })).toBe('Running…');
  });

  it('counts the errors that stop a run, in the singular and the plural', () => {
    expect(runStatusText({ ...base, errorCount: 1 })).toBe('Fix 1 error to run.');
    expect(runStatusText({ ...base, errorCount: 4 })).toBe('Fix 4 errors to run.');
  });

  it('tells recorded replay apart from a ready or an unconfigured live connection', () => {
    expect(runStatusText({ ...base, mode: 'recorded', configured: false })).toMatch(
      /^Recorded mode: answers replay/,
    );
    expect(runStatusText(base)).toBe('Ready to run against the live service.');
    expect(runStatusText({ ...base, configured: false })).toMatch(/^Not connected/);
  });
});

describe('naming a run', () => {
  it('uses the example title, marks an edit and falls back to a plain name', () => {
    expect(runLabel(example, false)).toBe('Order risk at booking');
    expect(runLabel(example, true)).toBe('Order risk at booking (edited)');
    expect(runLabel(null, false)).toBe('Playground request');
    expect(runLabel(null, true)).toBe('Playground request');
  });

  it('files a run under a scenario only while the library example is unedited', () => {
    expect(scenarioIdForRun(example, false)).toBe('f1-order-risk-at-booking');
    expect(scenarioIdForRun(example, true)).toBeUndefined();
    expect(scenarioIdForRun(null, false)).toBeUndefined();
    expect(scenarioIdForRun(STARTER_INFO, false)).toBeUndefined();
    expect(STARTER_INFO.id).toBe(STARTER_ID);
  });
});

describe('knowing an answer is out of date', () => {
  it('is never stale when nothing is shown, and always stale once the request cannot be built', () => {
    expect(isStaleAnswer(null, request)).toBe(false);
    expect(isStaleAnswer(null, null)).toBe(false);
    expect(isStaleAnswer(request, null)).toBe(true);
  });

  it('treats the same object, and an equal copy, as current', () => {
    expect(isStaleAnswer(request, request)).toBe(false);
    expect(isStaleAnswer(request, structuredClone(request))).toBe(false);
  });

  it('spots a changed situation or a changed question', () => {
    expect(isStaleAnswer(request, { ...request, state: 'Booking BK-2' })).toBe(true);
    expect(
      isStaleAnswer(request, {
        ...request,
        questions: { fraud_risk: { type: 'noul', instructions: 'Changed.' } },
      }),
    ).toBe(true);
  });

  it('ignores the order of keys, which does not change what is sent', () => {
    const reordered: DecisionRequest = { questions: request.questions, state: request.state };
    expect(isStaleAnswer(request, reordered)).toBe(false);
  });
});

describe('the run shortcut', () => {
  const keys = { key: 'Enter', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

  it('accepts Ctrl+Enter and Cmd+Enter only', () => {
    expect(isRunShortcut({ ...keys, ctrlKey: true })).toBe(true);
    expect(isRunShortcut({ ...keys, metaKey: true })).toBe(true);
    expect(isRunShortcut(keys)).toBe(false);
    expect(isRunShortcut({ ...keys, ctrlKey: true, shiftKey: true })).toBe(false);
    expect(isRunShortcut({ ...keys, ctrlKey: true, altKey: true })).toBe(false);
    expect(isRunShortcut({ ...keys, ctrlKey: true, key: 'a' })).toBe(false);
  });
});

describe('grouping the library for the Examples menu', () => {
  const scenario = (id: string, track: Scenario['track']): Scenario => ({
    id,
    title: `Title of ${id}`,
    summary: 'A summary',
    track,
    pattern: 'route-work',
    tags: [],
    whatToNotice: [],
    request,
    fixtures: [],
  });

  it('lists the fraud track before the warm-ups and keeps the library order inside a track', () => {
    const groups = groupExamples([
      scenario('w1', 'warmup'),
      scenario('f2', 'fraud'),
      scenario('f1', 'fraud'),
    ]);
    expect(groups.map((group) => group.track)).toEqual(['fraud', 'warmup']);
    expect(groups[0]?.label).toBe('Logistics fraud');
    expect(groups[0]?.examples.map((item) => item.id)).toEqual(['f2', 'f1']);
    expect(groups[1]?.examples).toEqual([{ id: 'w1', title: 'Title of w1' }]);
  });

  it('leaves out a track with no examples', () => {
    expect(groupExamples([scenario('w1', 'warmup')]).map((group) => group.track)).toEqual([
      'warmup',
    ]);
    expect(groupExamples([])).toEqual([]);
  });
});

describe('the time shown for a run', () => {
  it('shows hours, minutes and seconds, and leaves unreadable text alone', () => {
    expect(formatRunTime('2026-01-01T12:34:56.000Z')).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(formatRunTime('not a time')).toBe('not a time');
  });
});
