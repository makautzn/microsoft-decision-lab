import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { labError, type DecideSuccess, type LabErrorCode, type LabMode } from '@shared/index';
import { fail, type Result } from '../../web/src/api/client';
import { setStageEnabled } from '../../web/src/tabs/pipeline/chain';
import type { OrderChoice } from '../../web/src/tabs/pipeline/orders';
import { editChain, resetPipeline } from '../../web/src/tabs/pipeline/pipelineStore';
import type { StageKind } from '../../web/src/tabs/pipeline/presets';
import { cancelSingle, runSingle } from '../../web/src/tabs/pipeline/singleRun';
import { resetPlayground } from '../../web/src/tabs/playground/playgroundStore';
import {
  QUEUE_ANSWERS,
  byOrder,
  decided,
  f10,
  fakeClient,
  fraudGate,
  gate,
  replyWith,
  routeAnswer,
  untilCancelled,
  written,
  type DecideReply,
} from './pipeline-fixtures';
import {
  anchorsOf,
  buttonsOf,
  hygieneProblems,
  named,
  outlineOf,
  runRowsOf,
  sectionOf,
  textOf,
  timelineOf,
} from './pipeline-markup';
import { memoryStorage, ready, render, singleArgs, wording } from './pipeline-page';

/*
 * What "Try one order" shows once a run exists: the outcome in words, the time line, one row per stage, the
 * investigator summary and the short list of earlier runs. The runs are real ones, made by the real engine against
 * a fake client, and the page is rendered from the store they leave behind.
 */

const { state, defaults } = vi.hoisted(() => {
  const defaults = { mode: 'live' as LabMode, chatModel: false, params: '' };
  return { state: { ...defaults }, defaults };
});

vi.mock('../../web/src/shell/SessionContext', () => ({
  useSession: () => ({
    info: {
      mode: state.mode,
      connection: { configured: true, deployment: 'orders-deployment' },
      features: { hybridLlm: state.chatModel },
      server: { maxConcurrency: 8 },
    },
    client: {},
    setMode: vi.fn(),
  }),
}));

vi.mock('../../web/src/shell/ShellContext', () => ({
  useShell: () => ({
    route: { tab: 'pipeline', params: new URLSearchParams(state.params) },
    navigate: vi.fn(),
    setNotice: vi.fn(),
    connectionOpen: false,
    openConnection: vi.fn(),
  }),
}));

beforeEach(async () => {
  vi.stubGlobal('window', { localStorage: memoryStorage() });
  Object.assign(state, defaults);
  resetPlayground();
  resetPipeline();
  await ready();
});

afterEach(() => {
  resetPlayground();
  resetPipeline();
  vi.unstubAllGlobals();
});

/** The section of "Try one order" in a page that passes the hygiene checks. */
function shown(): string {
  const page = render();
  expect(hygieneProblems(page)).toEqual([]);
  const section = sectionOf(page, 'Try one order');
  expect(section).not.toBe('');
  return section;
}

/** The list of earlier runs under "Last run" or "Last N runs", newest first. */
function historyOf(section: string): { order: string; path: string }[] {
  const list =
    /<h3\b[^>]*>Last (?:run|\d+ runs)<\/h3><ul\b[^>]*>(.*?)<\/ul>/s.exec(section)?.[1] ?? '';
  return [...list.matchAll(/<li\b[^>]*>(.*?)<\/li>/gs)].map((item) => {
    const [order = '', path = ''] = [
      ...(item[1] ?? '').matchAll(/<span\b[^>]*>(.*?)<\/span>/gs),
    ].map((span) => textOf(span[1] ?? ''));
    return { order, path };
  });
}

const failing =
  (
    stage: StageKind,
    code: LabErrorCode = 'timeout',
    message = 'The service did not answer in time.',
  ): DecideReply =>
  (asked) =>
    asked.kind === stage ? fail(labError(code, message)) : replyWith()(asked);

const fromRecording: DecideReply = ({ kind }) => decided(kind, QUEUE_ANSWERS[kind], 'recorded');

function orderNumbered(number: number): OrderChoice {
  const id = `ORD-${String(number).padStart(6, '0')}`;
  return { id, state: `Order ${id} in north`, record: null, example: false };
}

describe('an order that the first stage settles', () => {
  it('shows where it ended, the time of the stage asked, and why the other stages were not asked', async () => {
    const { client } = fakeClient(replyWith({ route: routeAnswer(0.9) }));
    await runSingle(singleArgs(client, 'fraud-gate'));
    const section = shown();
    const text = textOf(section);

    expect(outlineOf(section).map((heading) => heading.text)).toEqual([
      'Order ORD-000164',
      'route',
      'Last run',
    ]);
    expect(text).toContain(
      'Released at Route. No later stage was asked and the order does not reach the investigator queue.',
    );
    expect(text).toContain('1 Decision call asked, 100 ms in total.');
    expect(timelineOf(section)).toEqual([
      'Route, starts at 0 ms, takes 100 ms',
      'Prioritize, skipped. Not asked: settled at Route',
      'Guard, skipped. Not asked: settled at Route',
    ]);
    expect(text).toContain('Total 100 ms');

    const rows = runRowsOf(section);
    expect(rows.map((row) => row.name)).toEqual(['Route', 'Prioritize', 'Guard']);
    const route = named(rows, 'Route').text;
    expect(route).toContain('Settled: Released');
    expect(route).toContain('100 ms');
    expect(route).toContain(`Question: ${wording(f10, 'route')}`);
    expect(route).toContain('Reading: approve 90%');
    expect(route).toContain('Settle as Released when approve is at least 70%');
    expect(named(rows, 'Prioritize').text).toBe(
      '2. Prioritize Not asked Not asked: settled at Route',
    );
    expect(named(rows, 'Guard').text).toBe('3. Guard Not asked Not asked: settled at Route');

    expect(historyOf(section)).toEqual([
      { order: 'ORD-000164', path: 'Route settled as Released, 100 ms in Decision' },
    ]);
    expect(text).not.toContain('The chain has changed since this run');
  });

  it('brings the rows in one after another, each a little later than the one before', async () => {
    const { client } = fakeClient(replyWith({ route: routeAnswer(0.9) }));
    await runSingle(singleArgs(client, 'fraud-gate'));
    const delays = [...shown().matchAll(/animation-delay:(\d+)ms/g)].map((match) =>
      Number(match[1]),
    );
    expect(delays).toEqual([0, 140, 280]);
  });
});

describe('an order that reaches the investigator queue', () => {
  it('shows what each stage read and passes on, and the priority tag the queue is ordered by', async () => {
    const { client } = fakeClient(replyWith());
    await runSingle(singleArgs(client, 'fraud-gate'));
    const section = shown();
    const text = textOf(section);

    expect(text).toContain('Reaches the investigator queue. Priority tag: High.');
    expect(text).toContain('3 Decision calls asked, 330 ms in total.');
    expect(timelineOf(section)).toEqual([
      'Route, starts at 0 ms, takes 100 ms',
      'Prioritize, starts at 100 ms, takes 110 ms',
      'Guard, starts at 210 ms, takes 120 ms',
    ]);

    const rows = runRowsOf(section);
    expect(named(rows, 'Route').text).toContain('Passed on');
    expect(named(rows, 'Route').text).toContain('Reading: approve 20%');
    expect(named(rows, 'Prioritize').text).toContain('Reading: expected level 2.1, nearest High');
    expect(named(rows, 'Prioritize').text).toContain('No settle rule. Every order is passed on.');
    expect(named(rows, 'Guard').text).toContain('Reading: needs investigator 80%');
    expect(named(rows, 'Guard').text).toContain(
      'Settle as Released after check when needs investigator is below 30%',
    );
    expect(historyOf(section)).toEqual([
      {
        order: 'ORD-000164',
        path: 'Route passed on; Prioritize tagged High; Guard passed on; Investigator queue (High), 330 ms in Decision',
      },
    ]);
  });

  it('shows the order that a stage settled late as released, with the stages before it passed on', async () => {
    const { client } = fakeClient(byOrder);
    await runSingle(singleArgs(client, 'fraud-gate', { order: orderNumbered(3) }));
    const section = shown();

    expect(textOf(section)).toContain(
      'Released after check at Guard. No later stage was asked and the order does not reach the investigator queue.',
    );
    expect(historyOf(section)).toEqual([
      {
        order: 'ORD-000003',
        path: 'Route passed on; Prioritize tagged Urgent; Guard settled as Released after check, 330 ms in Decision',
      },
    ]);
  });
});

describe('the investigator summary', () => {
  beforeEach(() => {
    state.params = 'preset=fraud-gate-llm';
    state.chatModel = true;
  });

  it('is written for an order in the queue, shown as plain text, and added to the time line in its own tone', async () => {
    const { client, calls } = fakeClient(replyWith(), () =>
      written('Unusual: <b>new account</b>\nCheck the booking.'),
    );
    await runSingle(singleArgs(client, 'fraud-gate-llm', { chatModel: true }));
    const section = shown();
    const text = textOf(section);

    expect(calls.llm).toHaveLength(1);
    expect(section).toContain('Unusual: &lt;b&gt;new account&lt;/b&gt;\nCheck the booking.');
    expect(section).not.toContain('<b>new account');
    expect(outlineOf(section).map((heading) => heading.text)).toContain('Investigator summary');
    expect(text).toContain(
      'Written by chat-test in 900 ms, 380 tokens (300 in, 80 out). The model sees only the booking text and the screening readings. Check it against the booking before relying on it.',
    );
    expect(timelineOf(section)).toEqual([
      'Route, starts at 0 ms, takes 100 ms',
      'Prioritize, starts at 100 ms, takes 110 ms',
      'Guard, starts at 210 ms, takes 120 ms',
      'Investigator summary, starts at 330 ms, takes 900 ms. Chat model',
    ]);
    expect(text).toContain('Total 1.23 s');
    expect(text).toContain('Reaches the investigator queue. Priority tag: High.');
    expect(text).not.toContain('Needs a chat deployment');
    expect(historyOf(section)).toEqual([
      {
        order: 'ORD-000164',
        path: 'Route passed on; Prioritize tagged High; Guard passed on; Investigator queue (High), 330 ms in Decision',
      },
    ]);
  });

  it('is not written for an order that a stage settled, and the page says so', async () => {
    const { client, calls } = fakeClient(replyWith({ route: routeAnswer(0.9) }));
    await runSingle(singleArgs(client, 'fraud-gate-llm', { chatModel: true }));
    const section = shown();

    expect(calls.llm).toHaveLength(0);
    expect(textOf(section)).toContain(
      'No investigator summary was written: the order did not reach the queue.',
    );
    expect(timelineOf(section)).toHaveLength(3);
  });

  it('reports a chat model that did not answer, and keeps the stages and the time line', async () => {
    const { client } = fakeClient(replyWith(), () =>
      fail(labError('upstream_error', 'The chat model did not answer.')),
    );
    await runSingle(singleArgs(client, 'fraud-gate-llm', { chatModel: true }));
    const section = shown();
    const text = textOf(section);

    expect(text).toContain('The chat model did not write the summary');
    expect(text).toContain('The chat model did not answer.');
    expect(timelineOf(section)).toHaveLength(3);
    expect(text).toContain('Reaches the investigator queue. Priority tag: High.');
    expect(historyOf(section)).toHaveLength(1);
  });

  it('needs a chat deployment when the connection has none, and offers the Hybrid tab rather than an error', async () => {
    state.chatModel = false;
    const { client, calls } = fakeClient(replyWith());
    await runSingle(singleArgs(client, 'fraud-gate-llm', { chatModel: false }));
    const section = shown();
    const text = textOf(section);

    expect(calls.llm).toHaveLength(0);
    expect(
      outlineOf(section).filter((heading) => heading.text === 'Needs a chat deployment'),
    ).toHaveLength(1);
    expect(text).toContain('this connection has no chat deployment yet');
    expect(anchorsOf(section).find((anchor) => anchor.href === '#/hybrid')?.text).toBe(
      'Set up a chat deployment in the Hybrid tab',
    );
    expect(buttonsOf(section).map((button) => button.name)).not.toContain('Switch to Live');
    expect(text).toContain('Reaches the investigator queue. Priority tag: High.');
  });
});

describe('an order with no usable answer from a stage', () => {
  it('is neither released nor queued, names the stage, and shows why with a way to look into it', async () => {
    const { client } = fakeClient(failing('prioritize'));
    await runSingle(singleArgs(client, 'fraud-gate'));
    const section = shown();
    const text = textOf(section);

    expect(text).toContain(
      'Prioritize returned no usable answer, so the order is neither released nor queued.',
    );
    expect(text).toContain('2 Decision calls asked.');
    expect(text).not.toContain('in total');
    expect(timelineOf(section)).toEqual([
      'Route, starts at 0 ms, takes 100 ms',
      'Prioritize, starts at 100 ms, takes 0 ms. No usable answer',
      'Guard, skipped. Not asked: Prioritize had no usable answer',
    ]);

    const rows = runRowsOf(section);
    const prioritize = named(rows, 'Prioritize');
    expect(prioritize.text).toContain('No usable answer');
    expect(prioritize.text).toContain('time not measured');
    expect(prioritize.text).toContain('Prioritize did not return an answer');
    expect(prioritize.text).toContain('The service did not answer in time.');
    expect(prioritize.text).not.toContain('Reading:');
    expect(anchorsOf(prioritize.html).map((anchor) => anchor.href)).toContain(
      '#/deploy?topic=timeout',
    );
    expect(named(rows, 'Guard').text).toBe(
      '3. Guard Not asked Not asked: Prioritize had no usable answer',
    );
    expect(historyOf(section)).toEqual([
      { order: 'ORD-000164', path: 'Route passed on; Prioritize had no usable answer' },
    ]);
  });

  it('stops asking at the stage that failed, so the stages after it cost nothing', async () => {
    const { client, calls } = fakeClient(failing('route'));
    await runSingle(singleArgs(client, 'fraud-gate'));
    const section = shown();

    expect(calls.decide).toHaveLength(1);
    expect(textOf(section)).toContain(
      'Route returned no usable answer, so the order is neither released nor queued.',
    );
    expect(runRowsOf(section).map((row) => row.name)).toEqual(['Route', 'Prioritize', 'Guard']);
  });
});

describe('a run that is under way', () => {
  it('shows only the stage being asked, says what it waits for, and offers to cancel', async () => {
    const held = gate<Result<DecideSuccess>>();
    const { client, calls } = fakeClient((asked) =>
      asked.kind === 'prioritize' ? held.promise : replyWith()(asked),
    );
    const running = runSingle(singleArgs(client, 'fraud-gate'));
    await vi.waitFor(() => expect(calls.decide).toHaveLength(2));

    const section = shown();
    expect(textOf(section)).toContain('Asking Prioritize.');
    expect(section).toContain('role="status"');
    const rows = runRowsOf(section);
    expect(rows.map((row) => row.name)).toEqual(['Route', 'Prioritize']);
    expect(named(rows, 'Prioritize').text).toBe('2. Prioritize Asking now Waiting for the answer.');
    expect(timelineOf(section)).toEqual(['Route, starts at 0 ms, takes 100 ms']);
    expect(historyOf(section)).toEqual([]);
    const buttons = buttonsOf(section);
    expect(named(buttons, 'Run chain on this order').disabled).toBe(true);
    expect(named(buttons, 'Next order').disabled).toBe(true);
    expect(named(buttons, 'Cancel').disabled).toBe(false);

    held.open(decided('prioritize', QUEUE_ANSWERS.prioritize));
    await running;
    const finished = shown();
    expect(textOf(finished)).not.toContain('Asking');
    expect(named(buttonsOf(finished), 'Run chain on this order').disabled).toBe(false);
    expect(buttonsOf(finished).map((button) => button.name)).not.toContain('Cancel');
  });
});

describe('a run that is cancelled', () => {
  it('says so, keeps the stage that had answered, and leaves no entry in the list of runs', async () => {
    const { client, calls } = fakeClient((asked) =>
      asked.kind === 'prioritize'
        ? untilCancelled<DecideSuccess>(asked.signal)
        : replyWith()(asked),
    );
    const running = runSingle(singleArgs(client, 'fraud-gate'));
    await vi.waitFor(() => expect(calls.decide).toHaveLength(2));
    cancelSingle();
    await running;

    const section = shown();
    const text = textOf(section);
    expect(text).toContain('The run was cancelled before the chain finished.');
    expect(text).toContain('Cancelled');
    expect(text).toContain('1 Decision call asked.');
    expect(timelineOf(section)).toEqual([
      'Route, starts at 0 ms, takes 100 ms',
      'Prioritize, skipped. No answer: the run was cancelled',
      'Guard, skipped. No answer: the run was cancelled',
    ]);
    const rows = runRowsOf(section);
    expect(named(rows, 'Route').text).toContain('Passed on');
    expect(named(rows, 'Prioritize').text).toBe(
      '2. Prioritize No answer No answer: the run was cancelled',
    );
    expect(named(rows, 'Guard').text).toBe('3. Guard No answer No answer: the run was cancelled');
    expect(historyOf(section)).toEqual([]);
    expect(buttonsOf(section).map((button) => button.name)).not.toContain('Cancel');
  });
});

describe('a run from the recording', () => {
  beforeEach(() => {
    state.mode = 'recorded';
  });

  it('says that the answers and the times come from the recording', async () => {
    const { client } = fakeClient(fromRecording);
    await runSingle(singleArgs(client, 'fraud-gate', { mode: 'recorded' }));
    const section = shown();

    expect(textOf(section)).toContain(
      '3 recorded answers read, 330 ms in total. The times come from the recording.',
    );
    expect(timelineOf(section)).toEqual([
      'Route, starts at 0 ms, takes 100 ms. Time from the recording',
      'Prioritize, starts at 100 ms, takes 110 ms. Time from the recording',
      'Guard, starts at 210 ms, takes 120 ms. Time from the recording',
    ]);
    for (const row of runRowsOf(section)) expect(row.text).toContain('Recorded');
  });

  it('cannot write the investigator summary, says why, and offers Live and the Hybrid tab', async () => {
    state.params = 'preset=fraud-gate-llm';
    const { client, calls } = fakeClient(fromRecording);
    await runSingle(singleArgs(client, 'fraud-gate-llm', { mode: 'recorded', chatModel: false }));
    const section = shown();

    expect(calls.llm).toHaveLength(0);
    expect(
      outlineOf(section).filter((heading) => heading.text === 'Needs a chat deployment'),
    ).toHaveLength(1);
    expect(textOf(section)).toContain('Recorded mode has none');
    expect(buttonsOf(section).map((button) => button.name)).toContain('Switch to Live');
    expect(anchorsOf(section).find((anchor) => anchor.href === '#/hybrid')?.text).toBe(
      'Set up a chat deployment in the Hybrid tab',
    );
    expect(timelineOf(section)).toHaveLength(3);
  });
});

describe('a run and the chain it ran with', () => {
  it('says that the chain has changed when a stage is switched off after the run', async () => {
    const { client } = fakeClient(replyWith());
    await runSingle(singleArgs(client, 'fraud-gate'));
    expect(textOf(shown())).not.toContain('The chain has changed since this run');

    editChain(fraudGate, (chain) => setStageEnabled(chain, 'guard', false));
    const section = shown();
    expect(textOf(section)).toContain('The chain has changed since this run');
    expect(textOf(section)).toContain('Run the order again to see the chain as it is now.');
    expect(historyOf(section).map((entry) => entry.order)).toEqual(['ORD-000164 (earlier chain)']);
    expect(runRowsOf(section).map((row) => row.name)).toEqual(['Route', 'Prioritize', 'Guard']);
  });
});

describe('the list of earlier runs', () => {
  it('shows each order with its path, the newest first', async () => {
    const { client } = fakeClient(byOrder);
    for (const number of [1, 2, 3])
      await runSingle(singleArgs(client, 'fraud-gate', { order: orderNumbered(number) }));
    const section = shown();

    expect(outlineOf(section).map((heading) => heading.text)).toContain('Last 3 runs');
    expect(historyOf(section)).toEqual([
      {
        order: 'ORD-000003',
        path: 'Route passed on; Prioritize tagged Urgent; Guard settled as Released after check, 330 ms in Decision',
      },
      { order: 'ORD-000002', path: 'Route settled as Released, 100 ms in Decision' },
      {
        order: 'ORD-000001',
        path: 'Route passed on; Prioritize tagged Soon; Guard passed on; Investigator queue (Soon), 330 ms in Decision',
      },
    ]);
    expect(outlineOf(section).map((heading) => heading.text)).toContain('Order ORD-000003');
  });

  it('keeps the last five runs', async () => {
    const { client } = fakeClient(byOrder);
    for (const number of [1, 2, 3, 4, 5, 6, 7])
      await runSingle(singleArgs(client, 'fraud-gate', { order: orderNumbered(number) }));
    const section = shown();

    expect(outlineOf(section).map((heading) => heading.text)).toContain('Last 5 runs');
    expect(historyOf(section).map((entry) => entry.order)).toEqual([
      'ORD-000007',
      'ORD-000006',
      'ORD-000005',
      'ORD-000004',
      'ORD-000003',
    ]);
  });

  it('starts with no list before anything has run', () => {
    const section = shown();
    expect(historyOf(section)).toEqual([]);
    expect(runRowsOf(section)).toEqual([]);
    expect(textOf(section)).toContain('No order has been run yet.');
  });
});
