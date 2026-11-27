import { describe, expect, it } from 'vitest';
import type { DatasetRecord, EvalTask, SavedRun, SavedRunRow } from '../../shared/index';
import { FATAL_STREAK, describeStop, type RunProgress } from '../../web/src/eval/runEvaluation';
import {
  ASK_NOW,
  announceFinish,
  chatStepSkipped,
  choiceFromValue,
  choiceValue,
  describeImport,
  describeStep,
  planRun,
  resolveSource,
  resolvedValue,
  sourceOptions,
  type PlanInput,
  type ResolvedSource,
  type StepFinish,
} from '../../web/src/tabs/hybrid/hybridPlan';
import { CHAT_RUN_NOTE } from '../../web/src/tabs/hybrid/llmRun';
import type { RunOption } from '../../web/src/tabs/hybrid/runChoice';
import { makeSavedRun } from '../helpers/savedRun';

const option = (
  id: string,
  covered = 40,
  total = 40,
  overrides: Partial<SavedRun> = {},
): RunOption => ({
  run: makeSavedRun({ id, label: `Run ${id}`, ...overrides }),
  covered,
  total,
});

describe('what a select holds', () => {
  it('keeps "ask" apart from a saved run, even one whose id is "ask"', () => {
    expect(choiceValue(ASK_NOW)).toBe('ask');
    expect(choiceValue({ kind: 'saved', runId: 'run-1' })).toBe('run:run-1');
    expect(choiceValue({ kind: 'saved', runId: 'ask' })).toBe('run:ask');
    expect(choiceFromValue('run:ask')).toEqual({ kind: 'saved', runId: 'ask' });
  });

  it('reads a value back, and treats anything else as "ask"', () => {
    expect(choiceFromValue('run:run-1')).toEqual({ kind: 'saved', runId: 'run-1' });
    expect(choiceFromValue('ask')).toEqual(ASK_NOW);
    for (const value of ['', 'run:', 'run-1', 'garbage'])
      expect(choiceFromValue(value)).toEqual(ASK_NOW);
  });

  it('shows what is in use, and nothing when there is nothing', () => {
    expect(resolvedValue({ kind: 'ask' })).toBe('ask');
    expect(resolvedValue({ kind: 'saved', run: makeSavedRun({ id: 'run-7' }) })).toBe('run:run-7');
    expect(resolvedValue({ kind: 'none' })).toBe('');
  });
});

describe('what a choice comes to', () => {
  const full = option('full');
  const partial = option('partial', 22, 40);

  it('asks the model when that is chosen and possible, whatever is saved', () => {
    expect(resolveSource(ASK_NOW, true, [full])).toEqual({ kind: 'ask' });
  });

  it('uses the chosen saved run while it still has every order', () => {
    expect(resolveSource({ kind: 'saved', runId: 'full' }, true, [partial, full])).toEqual({
      kind: 'saved',
      run: full.run,
    });
    expect(resolveSource({ kind: 'saved', runId: 'full' }, false, [full])).toEqual({
      kind: 'saved',
      run: full.run,
    });
  });

  it('falls back to asking when the chosen run is gone or no longer fits', () => {
    expect(resolveSource({ kind: 'saved', runId: 'gone' }, true, [full])).toEqual({ kind: 'ask' });
    expect(resolveSource({ kind: 'saved', runId: 'partial' }, true, [partial, full])).toEqual({
      kind: 'ask',
    });
  });

  it('when the model cannot be asked, stands in the first saved run that fits', () => {
    expect(resolveSource(ASK_NOW, false, [partial, full])).toEqual({
      kind: 'saved',
      run: full.run,
    });
    expect(resolveSource({ kind: 'saved', runId: 'gone' }, false, [partial, full])).toEqual({
      kind: 'saved',
      run: full.run,
    });
  });

  it('has nothing to use when the model cannot be asked and no saved run fits', () => {
    expect(resolveSource(ASK_NOW, false, [partial])).toEqual({ kind: 'none' });
    expect(resolveSource(ASK_NOW, false, [])).toEqual({ kind: 'none' });
  });

  it('counts a run as fitting only when there are orders to compare', () => {
    expect(resolveSource(ASK_NOW, false, [option('empty', 0, 0)])).toEqual({ kind: 'none' });
  });
});

describe('the entries of a select', () => {
  it('names the way of asking each model', () => {
    const can = { canAsk: true, reason: null };
    expect(sourceOptions('decision', 'live', can, [])[0]).toEqual({
      value: 'ask',
      label: 'Ask Decision now',
      disabled: false,
    });
    expect(sourceOptions('decision', 'recorded', can, [])[0]?.label).toBe(
      'Replay the recorded Decision answers',
    );
    expect(sourceOptions('chat', 'live', can, [])[0]?.label).toBe('Ask the chat model now');
  });

  it('lists asking as unavailable with the reason when it cannot be done', () => {
    const [ask] = sourceOptions('chat', 'live', { canAsk: false, reason: 'not connected' }, []);
    expect(ask).toEqual({
      value: 'ask',
      label: 'Ask the chat model now (not connected)',
      disabled: true,
    });
    const [bare] = sourceOptions('chat', 'live', { canAsk: false, reason: null }, []);
    expect(bare).toEqual({ value: 'ask', label: 'Ask the chat model now', disabled: true });
  });

  it('lists each saved run with how it was answered, and the ones missing orders as not selectable', () => {
    const entries = sourceOptions('decision', 'live', { canAsk: true, reason: null }, [
      option('full', 40, 40, { label: 'Baseline', mode: 'live' }),
      option('partial', 22, 40, { label: 'Short', mode: 'recorded' }),
    ]);
    expect(entries).toHaveLength(3);
    const [, full, partial] = entries;
    expect(full).toMatchObject({ value: 'run:full', disabled: false });
    expect(full?.label.startsWith('Use the run “Baseline” (Live, 2 rows, ')).toBe(true);
    expect(partial).toMatchObject({ value: 'run:partial', disabled: true });
    expect(partial?.label.startsWith('Use the run “Short” (Recorded, 2 rows, ')).toBe(true);
    expect(partial?.label.endsWith(', has 22 of 40 orders')).toBe(true);
  });
});

describe('what Run will do', () => {
  const saved = (label: string): ResolvedSource => ({
    kind: 'saved',
    run: makeSavedRun({ label }),
  });
  const input = (overrides: Partial<PlanInput> = {}): PlanInput => ({
    orders: 40,
    mode: 'live',
    decision: { kind: 'ask' },
    chat: { kind: 'ask' },
    ...overrides,
  });

  it('names Run for what it asks', () => {
    expect(planRun(input()).label).toBe('Run on 40 orders');
    expect(planRun(input({ chat: saved('Chat') })).label).toBe('Run Decision on 40 orders');
    expect(planRun(input({ decision: saved('Decision') })).label).toBe(
      'Run the chat model on 40 orders',
    );
    expect(planRun(input({ decision: saved('Decision'), chat: saved('Chat') })).label).toBe(
      'Compare the saved runs',
    );
    expect(planRun(input({ orders: 1 })).label).toBe('Run on 1 order');
  });

  it('says which models it will ask', () => {
    expect(planRun(input())).toMatchObject({ asksDecision: true, asksChat: true, blocked: null });
    expect(planRun(input({ chat: saved('Chat') }))).toMatchObject({
      asksDecision: true,
      asksChat: false,
      blocked: null,
    });
    expect(planRun(input({ decision: saved('Decision') }))).toMatchObject({
      asksDecision: false,
      asksChat: true,
      blocked: null,
    });
    expect(planRun(input({ decision: saved('D'), chat: saved('C') }))).toMatchObject({
      asksDecision: false,
      asksChat: false,
      blocked: null,
    });
  });

  it('describes where each side comes from', () => {
    expect(planRun(input()).summary).toBe(
      'Decision answers 40 orders, then the chat model answers the same ones.',
    );
    expect(planRun(input({ chat: saved('Chat run') })).summary).toBe(
      "Decision answers 40 orders. The chat model's answers come from the saved run “Chat run”.",
    );
    expect(planRun(input({ decision: saved('Decision run') })).summary).toBe(
      "The chat model answers 40 orders. Decision's answers come from the saved run “Decision run”.",
    );
    expect(planRun(input({ decision: saved('D'), chat: saved('C') })).summary).toBe(
      'Both sides come from saved runs, so nothing is sent.',
    );
  });

  it('says that Recorded mode replays Decision from the recordings', () => {
    const plan = planRun(input({ mode: 'recorded', chat: saved('Chat run') }));
    expect(plan.summary).toBe(
      "Decision's answers are replayed from the recordings. The chat model's answers come from the saved run “Chat run”.",
    );
  });

  it('cannot run without orders', () => {
    expect(planRun(input({ orders: 0 })).blocked).toBe('There are no orders to compare yet.');
  });

  it('cannot run without a chat model answer, and says how to get one in each mode', () => {
    const live = planRun(input({ chat: { kind: 'none' } }));
    expect(live.blocked).toBe(
      'The chat model is not connected. Connect it above, or choose a saved chat-model run, to compare.',
    );
    const recorded = planRun(input({ mode: 'recorded', chat: { kind: 'none' } }));
    expect(recorded.blocked).toBe(
      'Recorded mode replays Decision answers only. Switch to Live to use the chat model, or import a saved chat-model run.',
    );
  });

  it('cannot run without a Decision answer, and says both when both are missing', () => {
    const decisionOnly = planRun(input({ decision: { kind: 'none' } }));
    expect(decisionOnly.blocked).toBe(
      'Decision is not connected. Connect it from the top bar, or choose a saved Decision run.',
    );
    const both = planRun(input({ decision: { kind: 'none' }, chat: { kind: 'none' } }));
    expect(both.blocked).toContain('Decision is not connected.');
    expect(both.blocked).toContain('The chat model is not connected.');
  });
});

describe('how a step ended', () => {
  const counts = (overrides: Partial<RunProgress> = {}): RunProgress => ({
    total: 40,
    done: 40,
    answered: 40,
    failed: 0,
    recordingMisses: 0,
    notSent: 0,
    inputTokens: 4000,
    outputTokens: 400,
    spentUsd: null,
    ...overrides,
  });
  const finish = (overrides: Partial<StepFinish> = {}): StepFinish => ({
    step: 'decision',
    runId: 'run-1',
    stopReason: null,
    stopCode: null,
    counts: counts(),
    budgetUsd: null,
    firstError: null,
    ...overrides,
  });

  it('reports a clean finish as a success', () => {
    const notice = describeStep(finish());
    expect(notice.intent).toBe('success');
    expect(notice.title).toBe('Decision: finished');
    expect(notice.text).toContain('Run finished.');
    expect(notice.text).toContain('Saved in the results below.');
  });

  it('flags a finish with failed rows, and for the chat model points at the health table', () => {
    const decision = describeStep(finish({ counts: counts({ answered: 38, failed: 2 }) }));
    expect(decision.intent).toBe('warning');
    expect(decision.title).toBe('Decision: finished with failures');
    expect(decision.text).not.toContain('health table');
    const chat = describeStep(
      finish({ step: 'chat', counts: counts({ answered: 38, failed: 2 }) }),
    );
    expect(chat.title).toBe('Chat model: finished with failures');
    expect(chat.text).toContain('The health table below says why each reply failed.');
  });

  it('points at the health table for a chat-model run that answered nothing, and gives the first failure', () => {
    const notice = describeStep(
      finish({
        step: 'chat',
        runId: null,
        counts: counts({ answered: 0, failed: 40 }),
        firstError: {
          code: 'invalid_response',
          message: 'The reply was cut off at the output limit',
        },
      }),
    );
    expect(notice).toMatchObject({ intent: 'warning', title: 'Chat model: no answers' });
    expect(notice.text).toBe(
      'No row was answered, so nothing was saved. The health table below says why each reply failed. First failure: The reply was cut off at the output limit.',
    );
  });

  it('reports a cancel as information, whether or not rows were answered', () => {
    const partial = describeStep(
      finish({ step: 'chat', stopReason: 'cancelled', counts: counts({ done: 12, answered: 12 }) }),
    );
    expect(partial).toMatchObject({ intent: 'info', title: 'Chat model: cancelled' });
    expect(partial.text).toContain('You cancelled the run.');
    const none = describeStep(
      finish({ stopReason: 'cancelled', runId: null, counts: counts({ done: 0, answered: 0 }) }),
    );
    expect(none.title).toBe('Decision: cancelled');
    expect(none.text).toBe(
      'You cancelled the run before any row was answered, so nothing was saved.',
    );
  });

  it('reports a budget stop with the budget', () => {
    const notice = describeStep(
      finish({
        step: 'chat',
        stopReason: 'budget',
        budgetUsd: 0.05,
        counts: counts({ done: 20, answered: 20 }),
      }),
    );
    expect(notice.intent).toBe('warning');
    expect(notice.title).toBe('Chat model: stopped at the budget');
    expect(notice.text).toContain(describeStop('budget', { budgetUsd: 0.05 }));
  });

  it('gives one clear message when the chat model is not connected', () => {
    const notice = describeStep(
      finish({
        step: 'chat',
        runId: null,
        stopReason: 'fatal_errors',
        stopCode: 'not_configured',
        counts: counts({ done: 6, answered: 0, failed: 6 }),
        firstError: { code: 'not_configured', message: 'The chat model is not configured.' },
      }),
    );
    expect(notice.intent).toBe('warning');
    expect(notice.title).toBe('Chat model: stopped');
    expect(notice.text).toBe(
      `The run stopped after ${FATAL_STREAK} requests in a row failed, because the chat model is not connected. Save a connection in the Chat model section, then run again. No row was answered, so nothing was saved.`,
    );
  });

  it('says the chat model refused the sign-in for unauthorized and forbidden', () => {
    for (const stopCode of ['unauthorized', 'forbidden'] as const) {
      const notice = describeStep(
        finish({
          step: 'chat',
          runId: null,
          stopReason: 'fatal_errors',
          stopCode,
          counts: counts({ answered: 0, failed: 5 }),
        }),
      );
      expect(notice.text).toContain('because the chat model refused the sign-in');
      expect(notice.text).toContain('in the Chat model section');
    }
  });

  it('falls back to the general wording for other fatal codes, and for Decision', () => {
    const chat = describeStep(
      finish({
        step: 'chat',
        runId: null,
        stopReason: 'fatal_errors',
        stopCode: 'not_found',
        counts: counts({ answered: 0, failed: 5 }),
      }),
    );
    expect(chat.text).toContain(describeStop('fatal_errors', { code: 'not_found' }));
    const decision = describeStep(
      finish({
        runId: null,
        stopReason: 'fatal_errors',
        stopCode: 'unauthorized',
        counts: counts({ answered: 0, failed: 5 }),
      }),
    );
    expect(decision.text).toContain(describeStop('fatal_errors', { code: 'unauthorized' }));
    expect(decision.text).not.toContain('Chat model section');
  });

  it('keeps the answered rows when a run stops after some answers', () => {
    const notice = describeStep(
      finish({
        stopReason: 'fatal_errors',
        stopCode: 'unauthorized',
        counts: counts({ done: 25, answered: 20, failed: 5 }),
      }),
    );
    expect(notice.text).toContain('The rows that were answered are saved in the results below.');
    expect(notice.text).not.toContain('nothing was saved');
  });

  it('says so when no row was answered and nothing stopped the run', () => {
    const notice = describeStep(
      finish({ runId: null, counts: counts({ answered: 0, failed: 40 }) }),
    );
    expect(notice.intent).toBe('warning');
    expect(notice.title).toBe('Decision: no answers');
    expect(notice.text).toBe('No row was answered, so nothing was saved.');
  });

  it('adds the first failure when there is one, and does not for a stop the person caused or a fatal stop', () => {
    const firstError = { code: 'timeout' as const, message: 'The request timed out.' };
    const none = describeStep(
      finish({ runId: null, counts: counts({ answered: 0, failed: 40 }), firstError }),
    );
    expect(none.text).toBe(
      'No row was answered, so nothing was saved. First failure: The request timed out.',
    );
    const bare = describeStep(
      finish({
        runId: null,
        counts: counts({ answered: 0, failed: 40 }),
        firstError: { code: 'timeout', message: ' Why? ' },
      }),
    );
    expect(bare.text).toContain('First failure: Why?');
    const cancelled = describeStep(
      finish({
        runId: null,
        stopReason: 'cancelled',
        counts: counts({ done: 3, answered: 0, failed: 3 }),
        firstError,
      }),
    );
    expect(cancelled.text).not.toContain('First failure');
    const fatal = describeStep(
      finish({
        runId: null,
        stopReason: 'fatal_errors',
        stopCode: 'unauthorized',
        counts: counts({ answered: 0, failed: 5 }),
        firstError,
      }),
    );
    expect(fatal.text).not.toContain('First failure');
    const answered = describeStep(
      finish({ counts: counts({ answered: 30, failed: 10 }), firstError }),
    );
    expect(answered.text).not.toContain('First failure');
  });

  it('explains orders with no recording and orders that could not be sent', () => {
    const notice = describeStep(
      finish({ counts: counts({ answered: 28, failed: 12, recordingMisses: 12 }) }),
    );
    expect(notice.text).toContain(
      '12 orders had no recording to replay, so they are marked as failed.',
    );
    expect(notice.text).toContain('Switch to Live');
    const one = describeStep(
      finish({ counts: counts({ answered: 39, failed: 1, recordingMisses: 1 }) }),
    );
    expect(one.text).toContain('1 order had no recording to replay, so it is marked as failed.');
    const unsent = describeStep(
      finish({ counts: counts({ answered: 38, failed: 2, notSent: 2 }) }),
    );
    expect(unsent.text).toContain(
      '2 orders were not sent because a record lacks a field that the question uses.',
    );
  });

  it('explains orders with no recording even when nothing was answered, without saying they were saved', () => {
    const notice = describeStep(
      finish({
        runId: null,
        counts: counts({ answered: 0, failed: 40, recordingMisses: 40 }),
        firstError: { code: 'recording_miss', message: 'No recording.' },
      }),
    );
    expect(notice.text).toBe(
      'No row was answered, so nothing was saved. 40 orders had no recording to replay. Switch to Live to ask the model about them.',
    );
  });

  it('reads out each step as it ended, then why the chat model was not asked', () => {
    const decision = finish({
      stopReason: 'cancelled',
      counts: counts({ done: 10, answered: 10 }),
    });
    const skipped = chatStepSkipped(decision);
    const spoken = announceFinish({ steps: [decision], skipped });
    const notice = describeStep(decision);
    expect(spoken).toBe(
      `${notice.title}. ${notice.text} The chat model was not asked, because you cancelled the Decision run.`,
    );
    expect(spoken.startsWith('Decision: cancelled.')).toBe(true);
  });

  it('reads out both steps in order when both ran', () => {
    const decision = finish();
    const chat = finish({ step: 'chat', runId: 'run-2' });
    const spoken = announceFinish({ steps: [decision, chat], skipped: null });
    expect(spoken).toBe(
      `${describeStep(decision).title}. ${describeStep(decision).text} ${describeStep(chat).title}. ${describeStep(chat).text}`,
    );
    expect(spoken.indexOf('Decision: finished')).toBeLessThan(
      spoken.indexOf('Chat model: finished'),
    );
  });

  it('says that nothing was sent when both sides came from saved runs', () => {
    expect(announceFinish({ steps: [], skipped: null })).toBe(
      'Both sides came from saved runs, so nothing was sent. The comparison is below.',
    );
  });
});

describe('when the chat model is not asked', () => {
  it('goes ahead when Decision answered and was not stopped', () => {
    expect(chatStepSkipped(null)).toBeNull();
    expect(chatStepSkipped({ stopReason: null, runId: 'run-1' })).toBeNull();
  });

  it('is skipped after a cancel, a stop, or a Decision run with no answers', () => {
    expect(chatStepSkipped({ stopReason: 'cancelled', runId: 'run-1' })).toBe(
      'The chat model was not asked, because you cancelled the Decision run.',
    );
    expect(chatStepSkipped({ stopReason: 'fatal_errors', runId: null })).toBe(
      'The chat model was not asked, because the Decision run stopped.',
    );
    expect(chatStepSkipped({ stopReason: null, runId: null })).toBe(
      'The chat model was not asked, because Decision answered no order.',
    );
  });
});

describe('what an imported run comes to', () => {
  const task: EvalTask = {
    ...makeSavedRun().task,
    stateTemplate: 'Order {{order_id}}',
    idColumn: 'order_id',
  };
  const orders: DatasetRecord[] = Array.from({ length: 20 }, (_unused, index) => ({
    order_id: `o${index + 1}`,
    is_fraud: index % 5 === 0,
  }));
  const rowFor = (record: DatasetRecord): SavedRunRow => ({
    id: String(record.order_id),
    record: record as SavedRunRow['record'],
    answers: { fraud: { type: 'noul', probability: 0.5 } },
    latencyMs: 10,
    usage: null,
  });
  const runOf = (overrides: Partial<SavedRun> = {}): SavedRun =>
    makeSavedRun({
      id: 'imported',
      label: 'Saved run',
      task,
      rows: orders.map(rowFor),
      ...overrides,
    });

  it('selects a run that has every order for the side it belongs to', () => {
    const decision = describeImport(runOf(), task, orders);
    expect(decision.side).toBe('decision');
    expect(
      decision.text.startsWith('Imported the Decision run “Saved run” (Recorded, 20 rows, '),
    ).toBe(true);
    expect(decision.text.endsWith('It is selected for the Decision answers.')).toBe(true);
    const chat = describeImport(runOf({ notes: CHAT_RUN_NOTE }), task, orders);
    expect(chat.side).toBe('chat');
    expect(chat.text).toContain('Imported the chat-model run “Saved run”');
    expect(chat.text.endsWith('It is selected for the chat-model answers.')).toBe(true);
  });

  it('says how many orders a run is missing, and does not select it', () => {
    const note = describeImport(runOf({ rows: orders.slice(0, 14).map(rowFor) }), task, orders);
    expect(note.side).toBeNull();
    expect(note.text).toContain(
      'It has 14 of the 20 orders being compared, so it is listed but cannot be used yet.',
    );
    expect(note.text).toContain('Lower the number of orders, or run again.');
  });

  it('says when a run asked other questions or used other data than the example shown', () => {
    const other: EvalTask = {
      ...task,
      questions: { fraud: { type: 'noul', instructions: 'Is this a scam?' } },
    };
    const note = describeImport(runOf({ task: other }), task, orders);
    expect(note.side).toBeNull();
    expect(note.text).toContain(
      'It asked different questions or used different data from the example shown, so it is not offered here.',
    );
  });

  it('keeps the run and says so when the orders have not loaded yet', () => {
    const loading = describeImport(runOf(), task, []);
    expect(loading.side).toBeNull();
    expect(loading.text).toContain('The orders of the example have not loaded yet.');
    const nothing = describeImport(runOf(), null, []);
    expect(nothing.side).toBeNull();
    expect(nothing.text).toContain('It is kept with the runs on this page.');
  });
});
