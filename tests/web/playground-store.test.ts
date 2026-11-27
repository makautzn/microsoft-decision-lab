import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  labError,
  type DecideSuccess,
  type DecisionRequest,
  type Scenario,
  type ScenarioListResponse,
} from '@shared/index';
import { fail, succeed, type LabClient, type Result } from '../../web/src/api/client';
import {
  HISTORY_LIMIT,
  describeRun,
  findRun,
  recordRun,
  type RunRecord,
} from '../../web/src/tabs/playground/history';
import {
  addQuestionOfType,
  cancelRun,
  clearHistory,
  dismissUndo,
  editDraft,
  getPlayground,
  isQuestionOpen,
  loadBlank,
  loadRequest,
  loadScenario,
  loadScenarioCatalog,
  loadStarter,
  removeQuestionById,
  resetPlayground,
  restoreRun,
  runRequest,
  setAllQuestionsOpen,
  setQuestionOpen,
  setThreshold,
  showRun,
  subscribePlayground,
  undoReplace,
} from '../../web/src/tabs/playground/playgroundStore';
import { STARTER_ID, STARTER_REQUEST } from '../../web/src/tabs/playground/starter';

const request: DecisionRequest = {
  state: 'Booking BK-1',
  questions: {
    fraud_risk: { type: 'noul', instructions: 'Is this booking fraudulent?' },
    typology: {
      type: 'choice',
      instructions: 'Which pattern?',
      criteria: { none: null, cannot_tell: null },
    },
  },
};

function success(answers: DecideSuccess['result']['answers']): DecideSuccess {
  return {
    ok: true,
    result: {
      model: 'Microsoft-Decision-1.1',
      answers,
      usage: { inputTokens: 100, outputTokens: 0, totalTokens: 100 },
    },
    raw: {},
    timing: { upstreamMs: 120, totalMs: 140, attempts: 1 },
    model: { deployment: 'decision-prod', responseModel: 'Microsoft-Decision-1.1' },
    warnings: [],
    source: 'live',
  };
}

const answered = success({
  typology: {
    type: 'choice',
    choice: 'none',
    confidence: 0.9,
    probabilities: { none: 0.9, cannot_tell: 0.1 },
  },
  fraud_risk: { type: 'noul', probability: 0.123 },
});

function record(id: string, overrides: Partial<RunRecord> = {}): RunRecord {
  return {
    id,
    at: '2026-01-01T00:00:00.000Z',
    label: id,
    request,
    outcome: { ok: true, response: answered },
    ...overrides,
  };
}

const clientWith = (parts: object): LabClient => parts as unknown as LabClient;

const listOf = (...scenarios: Scenario[]): ScenarioListResponse => ({ scenarios, warnings: [] });

const scenario = (id: string): Scenario => ({
  id,
  title: `Scenario ${id}`,
  summary: 'A summary',
  track: 'fraud',
  pattern: 'route-work',
  tags: [],
  whatToNotice: ['Look here'],
  request,
  fixtures: [],
});

beforeEach(() => {
  resetPlayground();
});

describe('run history', () => {
  it('keeps the newest runs first and drops the oldest past the limit', () => {
    let history: RunRecord[] = [];
    for (let n = 0; n < HISTORY_LIMIT + 3; n += 1) history = recordRun(history, record(`r${n}`));
    expect(history).toHaveLength(HISTORY_LIMIT);
    expect(history[0]?.id).toBe(`r${HISTORY_LIMIT + 2}`);
    expect(history.at(-1)?.id).toBe('r3');
  });

  it('finds a run by id and gives null for an unknown or missing id', () => {
    const history = [record('a'), record('b')];
    expect(findRun(history, 'b')?.id).toBe('b');
    expect(findRun(history, 'gone')).toBeNull();
    expect(findRun(history, null)).toBeNull();
  });

  it('summarises a run by its first question in request order, with a count of the rest', () => {
    expect(describeRun(record('a'))).toBe('12.3% true · +1 more');
    const single = record('b', {
      outcome: { ok: true, response: success({ fraud_risk: { type: 'noul', probability: 0.5 } }) },
    });
    expect(describeRun(single)).toBe('50.0% true');
  });

  it('summarises a failure by its message and an empty answer set plainly', () => {
    const failed = record('c', {
      outcome: { ok: false, error: labError('rate_limited', 'Too many calls.') },
    });
    expect(describeRun(failed)).toBe('Too many calls.');
    expect(describeRun(record('d', { outcome: { ok: true, response: success({}) } }))).toBe(
      'No answers returned',
    );
  });
});

describe('editing the draft', () => {
  it('starts on the clean starter example', () => {
    const state = getPlayground();
    expect(state.loaded?.id).toBe(STARTER_ID);
    expect(state.dirty).toBe(false);
    expect(state.history).toEqual([]);
    expect(state.undo).toBeNull();
  });

  it('marks the draft edited, and ignores an edit that changes nothing', () => {
    const listener = vi.fn();
    const unsubscribe = subscribePlayground(listener);
    editDraft((draft) => draft);
    expect(listener).not.toHaveBeenCalled();
    expect(getPlayground().dirty).toBe(false);
    editDraft((draft) => ({ ...draft, stateText: 'Changed' }));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getPlayground().dirty).toBe(true);
    unsubscribe();
    editDraft((draft) => ({ ...draft, stateText: 'Changed again' }));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('opens the first question, and every question while there are three or fewer', () => {
    expect([0, 1, 2].map((index) => isQuestionOpen({}, `q${index}`, index, 3))).toEqual([
      true,
      true,
      true,
    ]);
    expect([0, 1, 2, 3].map((index) => isQuestionOpen({}, `q${index}`, index, 4))).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(isQuestionOpen({ q0: false, q1: true }, 'q0', 0, 4)).toBe(false);
    expect(isQuestionOpen({ q0: false, q1: true }, 'q1', 1, 4)).toBe(true);
  });

  it('keeps the other questions open when adding a fourth would have collapsed them', () => {
    const before = getPlayground().draft.questions;
    expect(before).toHaveLength(3);
    const id = addQuestionOfType('score');
    const { draft, expanded } = getPlayground();
    expect(draft.questions).toHaveLength(4);
    draft.questions.forEach((question, index) => {
      expect(isQuestionOpen(expanded, question.id, index, draft.questions.length)).toBe(true);
    });
    expect(draft.questions.at(-1)?.id).toBe(id);
  });

  it('opens and closes questions one at a time or all at once', () => {
    const [first, second] = getPlayground().draft.questions;
    if (!first || !second) throw new Error('expected two questions');
    setQuestionOpen(first.id, false);
    expect(getPlayground().expanded[first.id]).toBe(false);
    setAllQuestionsOpen(true);
    expect(getPlayground().expanded[first.id]).toBe(true);
    expect(getPlayground().expanded[second.id]).toBe(true);
  });
});

describe('replacing the draft and undoing it', () => {
  it('offers to undo a load that replaced real work, and brings everything back', () => {
    editDraft((draft) => ({ ...draft, stateText: 'My own booking' }));
    const first = getPlayground().draft.questions[0];
    if (!first) throw new Error('expected a question');
    setQuestionOpen(first.id, false);
    setThreshold('fraud_risk', 0.7);
    const edited = getPlayground();

    loadScenario(scenario('f1'));
    expect(getPlayground().loaded?.id).toBe('f1');
    expect(getPlayground().dirty).toBe(false);
    expect(getPlayground().thresholds).toEqual({});
    expect(getPlayground().undo).not.toBeNull();

    undoReplace();
    const restored = getPlayground();
    expect(restored.draft).toBe(edited.draft);
    expect(restored.dirty).toBe(true);
    expect(restored.expanded[first.id]).toBe(false);
    expect(restored.thresholds).toEqual({ fraud_risk: 0.7 });
    expect(restored.undo).toBeNull();
  });

  it('offers no undo over a blank draft or over an example nobody edited', () => {
    loadBlank();
    expect(getPlayground().undo).toBeNull();
    loadStarter();
    expect(getPlayground().undo).toBeNull();

    loadScenario(scenario('f1'));
    expect(getPlayground().undo).toBeNull();
    loadStarter();
    expect(getPlayground().undo).toBeNull();
  });

  it('offers an undo over a pasted request that no example can bring back', () => {
    loadRequest(request, null);
    loadStarter();
    expect(getPlayground().undo?.message).toBe('Replaced your previous draft.');
  });

  it('withdraws the offer when it is dismissed and when the draft is edited', () => {
    editDraft((draft) => ({ ...draft, stateText: 'My own booking' }));
    loadBlank();
    expect(getPlayground().undo).not.toBeNull();
    dismissUndo();
    expect(getPlayground().undo).toBeNull();

    loadStarter();
    editDraft((draft) => ({ ...draft, stateText: 'My own booking' }));
    loadBlank();
    expect(getPlayground().undo).not.toBeNull();
    editDraft((draft) => ({ ...draft, stateText: 'Typing' }));
    expect(getPlayground().undo).toBeNull();
  });

  it('restores a past run request into the editor and shows that run beside it', () => {
    showRun('anything');
    restoreRun(record('a'));
    const state = getPlayground();
    expect(state.draft.questions.map((question) => question.name)).toEqual([
      'fraud_risk',
      'typology',
    ]);
    expect(state.loaded).toBeNull();
    expect(state.dirty).toBe(false);
    expect(state.shownRunId).toBe('a');
  });

  it('takes back a removed question together with its open state', () => {
    const [first, second] = getPlayground().draft.questions;
    if (!first || !second) throw new Error('expected two questions');
    setQuestionOpen(second.id, false);
    removeQuestionById(first.id);
    expect(getPlayground().draft.questions.map((question) => question.id)).not.toContain(first.id);
    expect(getPlayground().undo?.message).toBe(`Removed the question "${first.name}".`);
    expect(getPlayground().dirty).toBe(true);

    undoReplace();
    const restored = getPlayground();
    expect(restored.draft.questions.map((question) => question.id)).toContain(first.id);
    expect(restored.expanded[second.id]).toBe(false);
    expect(restored.dirty).toBe(false);
    expect(restored.undo).toBeNull();
  });

  it('names an unnamed removed question plainly and ignores an unknown one', () => {
    const [first] = getPlayground().draft.questions;
    if (!first) throw new Error('expected a question');
    editDraft((draft) => ({
      ...draft,
      questions: draft.questions.map((question) =>
        question.id === first.id ? { ...question, name: '  ' } : question,
      ),
    }));
    removeQuestionById(first.id);
    expect(getPlayground().undo?.message).toBe('Removed a question.');

    const before = getPlayground();
    removeQuestionById('missing');
    expect(getPlayground()).toBe(before);
  });
});

describe('running', () => {
  it('records a finished run with its label and sends the label as metadata', async () => {
    const decide = vi.fn((_body: unknown, _options?: unknown) =>
      Promise.resolve(succeed(answered)),
    );
    const saved = await runRequest(clientWith({ decide }), STARTER_REQUEST, {
      label: 'Starter',
      scenarioId: 'f1',
    });
    expect(decide).toHaveBeenCalledTimes(1);
    expect(decide.mock.calls[0]?.[0]).toMatchObject({
      state: STARTER_REQUEST.state,
      meta: { label: 'Starter', scenarioId: 'f1' },
    });
    const state = getPlayground();
    expect(state.running).toBe(false);
    expect(state.history).toHaveLength(1);
    expect(state.shownRunId).toBe(saved?.id);
    expect(saved?.request).toBe(STARTER_REQUEST);
  });

  it('trims over-long labels and omits an unset scenario id', async () => {
    const decide = vi.fn((_body: unknown, _options?: unknown) =>
      Promise.resolve(succeed(answered)),
    );
    await runRequest(clientWith({ decide }), request, { label: 'x'.repeat(500) });
    const body = decide.mock.calls[0]?.[0] as { meta: { label: string; scenarioId?: string } };
    expect(body.meta.label).toHaveLength(200);
    expect('scenarioId' in body.meta).toBe(false);
  });

  it('records a failure so it can be shown and retried', async () => {
    const error = labError('unauthorized', 'The credential was rejected.');
    const saved = await runRequest(
      clientWith({ decide: () => Promise.resolve(fail(error)) }),
      request,
      { label: 'Bad key' },
    );
    expect(saved?.outcome).toEqual({ ok: false, error });
    expect(getPlayground().history).toHaveLength(1);
  });

  it('runs one request at a time', async () => {
    let finish: (value: Result<DecideSuccess>) => void = () => undefined;
    const decide = vi.fn(
      () =>
        new Promise<Result<DecideSuccess>>((resolve) => {
          finish = resolve;
        }),
    );
    const client = clientWith({ decide });
    const first = runRequest(client, request, { label: 'one' });
    expect(getPlayground().running).toBe(true);
    expect(await runRequest(client, request, { label: 'two' })).toBeNull();
    expect(decide).toHaveBeenCalledTimes(1);
    finish(succeed(answered));
    expect(await first).not.toBeNull();
    expect(getPlayground().running).toBe(false);
  });

  it('cancels a run without recording it', async () => {
    const decide = vi.fn(
      (_body: unknown, options?: { signal?: AbortSignal }) =>
        new Promise<Result<DecideSuccess>>((resolve) => {
          options?.signal?.addEventListener('abort', () =>
            resolve(fail(labError('cancelled', 'The request was cancelled.'))),
          );
        }),
    );
    const pending = runRequest(clientWith({ decide }), request, { label: 'slow' });
    cancelRun();
    expect(await pending).toBeNull();
    const state = getPlayground();
    expect(state.running).toBe(false);
    expect(state.history).toEqual([]);
  });

  it('shows an earlier run on request and clears the history on demand', async () => {
    const client = clientWith({ decide: () => Promise.resolve(succeed(answered)) });
    const first = await runRequest(client, request, { label: 'one' });
    await runRequest(client, request, { label: 'two' });
    expect(getPlayground().history.map((run) => run.label)).toEqual(['two', 'one']);
    if (!first) throw new Error('expected a record');
    showRun(first.id);
    expect(getPlayground().shownRunId).toBe(first.id);
    clearHistory();
    expect(getPlayground().history).toEqual([]);
    expect(getPlayground().shownRunId).toBeNull();
  });
});

describe('the example list', () => {
  it('loads once, shares a request that is in flight and then answers from memory', async () => {
    let finish: (value: Result<ScenarioListResponse>) => void = () => undefined;
    const scenarios = vi.fn(
      () =>
        new Promise<Result<ScenarioListResponse>>((resolve) => {
          finish = resolve;
        }),
    );
    const client = clientWith({ scenarios });
    const first = loadScenarioCatalog(client);
    const second = loadScenarioCatalog(client);
    expect(getPlayground().scenarios.status).toBe('loading');
    finish(succeed(listOf(scenario('f1'))));
    expect(await first).toBe(await second);
    expect(getPlayground().scenarios).toMatchObject({ status: 'ready' });
    await loadScenarioCatalog(client);
    expect(scenarios).toHaveBeenCalledTimes(1);
  });

  it('reports a failure and tries again on the next load instead of remembering it', async () => {
    const error = labError('network', 'The lab server did not answer.');
    const scenarios = vi
      .fn<() => Promise<Result<ScenarioListResponse>>>()
      .mockResolvedValueOnce(fail(error))
      .mockResolvedValueOnce(succeed(listOf(scenario('f1'))));
    const client = clientWith({ scenarios });
    expect(await loadScenarioCatalog(client)).toEqual({ status: 'failed', error });
    expect(getPlayground().scenarios.status).toBe('failed');
    expect((await loadScenarioCatalog(client)).status).toBe('ready');
    expect(scenarios).toHaveBeenCalledTimes(2);
  });
});
