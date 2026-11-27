import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { labError, type LabErrorCode, type LabMode } from '@shared/index';
import { fail } from '../../web/src/api/client';
import { formatInteger, formatMs, formatUsd } from '../../web/src/format';
import {
  cancelBatch,
  startBatch,
  summariseQueue,
  type BatchArgs,
  type SummaryJob,
} from '../../web/src/tabs/pipeline/batchRun';
import { moveStage, patchStageRule, setStageEnabled } from '../../web/src/tabs/pipeline/chain';
import {
  editChain,
  resetPipeline,
  setLlmPrice,
  type BatchResult,
} from '../../web/src/tabs/pipeline/pipelineStore';
import type { StageKind } from '../../web/src/tabs/pipeline/presets';
import { resetPlayground } from '../../web/src/tabs/playground/playgroundStore';
import {
  QUEUE_ANSWERS,
  byOrder,
  decided,
  fakeClient,
  fraudGate,
  orderNumber,
  replyWith,
  routeAnswer,
  untilCancelled,
  written,
  type DecideReply,
} from './pipeline-fixtures';
import {
  buttonsOf,
  detailsOf,
  funnelRowsOf,
  hygieneProblems,
  inputsOf,
  named,
  outlineOf,
  progressbarsOf,
  sectionOf,
  tableRowsOf,
  tableWithCaption,
  textOf,
  type Row,
} from './pipeline-markup';
import { batchArgs, memoryStorage, readyWithDataset, render } from './pipeline-page';

/*
 * What "Run on a sample" shows once a run exists. The runs are real ones, made by the real engine against a fake
 * client that answers by order number, so the funnel can be worked out here from the orders alone: even orders settle
 * at Route, an odd order that is a multiple of three settles at Guard, and the rest reach the investigator queue.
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
  await readyWithDataset();
});

afterEach(() => {
  resetPlayground();
  resetPipeline();
  vi.unstubAllGlobals();
});

const SAMPLE = 40;
const LEVELS = ['Routine', 'Soon', 'High', 'Urgent'];

/** The section of "Run on a sample" in a page that passes the hygiene checks. */
function shown(): string {
  const page = render();
  expect(hygieneProblems(page)).toEqual([]);
  const section = sectionOf(page, 'Run on a sample');
  expect(section).not.toBe('');
  return section;
}

async function run(
  reply: DecideReply = byOrder,
  presetId = 'fraud-gate',
  overrides: Partial<BatchArgs> = {},
) {
  const fake = fakeClient(reply);
  const result = await startBatch(batchArgs(fake.client, presetId, overrides));
  if (!result) throw new Error('The run did not start.');
  return { ...fake, result };
}

const lacking =
  (
    stage: StageKind,
    when: (order: number) => boolean,
    code: LabErrorCode = 'timeout',
  ): DecideReply =>
  (asked) =>
    asked.kind === stage && when(orderNumber(asked.body))
      ? fail(labError(code, 'The service did not answer in time.'))
      : byOrder(asked);

const fromRecording: DecideReply = ({ kind }) => decided(kind, QUEUE_ANSWERS[kind], 'recorded');

const numberOf = (id: string): number => Number(/ORD-(\d+)/.exec(id)?.[1] ?? '0');
const percent = (part: number, whole: number): string => `${Math.round((part / whole) * 100)}%`;
const isFraud = (order: number): boolean => (order - 1) % 5 === 0;

/** Where each order ends under the default chain, from the way the fake client answers. */
function expectedPaths(result: BatchResult) {
  const numbers = result.rows.map((row) => numberOf(row.id));
  const afterRoute = numbers.filter((order) => order % 2 !== 0);
  return {
    numbers,
    atRoute: numbers.filter((order) => order % 2 === 0),
    afterRoute,
    atGuard: afterRoute.filter((order) => order % 3 === 0),
    queued: afterRoute.filter((order) => order % 3 !== 0),
  };
}

function expectedPath(order: number): string {
  if (order % 2 === 0) return 'Route settled as Released';
  const tag = LEVELS[order % 4] ?? '';
  return order % 3 === 0
    ? `Route passed on; Prioritize tagged ${tag}; Guard settled as Released after check`
    : `Route passed on; Prioritize tagged ${tag}; Guard passed on; Investigator queue (${tag})`;
}

interface Counts {
  in: number;
  settled: number;
  passed: number;
  unresolved: number;
}

function countsOf(row: Row): Counts {
  const match = /In (\d+) Settled here (\d+) Passed on (\d+) No usable answer (\d+)/.exec(row.text);
  if (!match) throw new Error(`No counts in: ${row.text}`);
  const [, reached = '', settled = '', passed = '', unresolved = ''] = match;
  return {
    in: Number(reached),
    settled: Number(settled),
    passed: Number(passed),
    unresolved: Number(unresolved),
  };
}

const reachedQueue = (row: Row): number =>
  Number(/Reached (\d+)/.exec(row.text)?.[1] ?? Number.NaN);

/** The figures table as label to text of the value and its note. */
function figuresOf(section: string): Map<string, string> {
  const table = tableWithCaption(
    section,
    /^Figures for the \d+ orders? that were followed to the end$/,
  );
  return new Map(tableRowsOf(table).map((row) => [row.header, row.cells[0] ?? '']));
}

function figure(figures: Map<string, string>, label: string): string {
  const value = figures.get(label);
  if (value === undefined)
    throw new Error(`No figure "${label}". The figures are: ${[...figures.keys()].join(' | ')}`);
  return value;
}

/** The orders table as rows of id, path, outcome, fraud label and chain time. */
function ordersOf(
  section: string,
): { id: string; path: string; outcome: string; label: string; time: string }[] {
  const details = detailsOf(section).find((detail) =>
    detail.summary.startsWith('Orders and their paths'),
  );
  if (!details) throw new Error('The table of orders is missing.');
  return tableRowsOf(details.html)
    .filter((row) => row.header !== '')
    .map((row) => ({
      id: row.header,
      path: row.cells[0] ?? '',
      outcome: row.cells[1] ?? '',
      label: row.cells[2] ?? '',
      time: row.cells[3] ?? '',
    }));
}

describe('a finished run in Live mode', () => {
  it('shows each stage with what it settled and passed on, and the orders that reach the investigator queue', async () => {
    const { result, calls } = await run();
    const { atRoute, afterRoute, atGuard, queued } = expectedPaths(result);
    const section = shown();
    const text = textOf(section);

    expect(calls.decide).toHaveLength(SAMPLE * 3);
    expect(text).toContain(
      `Results of the run on ${SAMPLE} orders in Live mode. Change a threshold, switch a stage on or off or move a stage in the chain, and the numbers below follow without new calls.`,
    );
    expect(outlineOf(section).map((heading) => heading.text)).toEqual(
      expect.arrayContaining(['Funnel', 'Numbers from this run']),
    );

    const rows = funnelRowsOf(section);
    expect(rows.map((row) => row.name)).toEqual([
      'Route',
      'Prioritize',
      'Guard',
      'Investigator queue',
    ]);
    expect(countsOf(named(rows, 'Route'))).toEqual({
      in: SAMPLE,
      settled: atRoute.length,
      passed: afterRoute.length,
      unresolved: 0,
    });
    expect(countsOf(named(rows, 'Prioritize'))).toEqual({
      in: afterRoute.length,
      settled: 0,
      passed: afterRoute.length,
      unresolved: 0,
    });
    expect(countsOf(named(rows, 'Guard'))).toEqual({
      in: afterRoute.length,
      settled: atGuard.length,
      passed: queued.length,
      unresolved: 0,
    });
    expect(reachedQueue(named(rows, 'Investigator queue'))).toBe(queued.length);
    expect(named(rows, 'Investigator queue').text).toContain(
      `${percent(queued.length, SAMPLE)} of resolved orders`,
    );
    expect(named(rows, 'Route').text).toContain('Settle as Released when approve is at least 70%');
    expect(named(rows, 'Prioritize').text).toContain('No settle rule. Every order is passed on.');
    expect(named(rows, 'Guard').text).toContain(
      'Settle as Released after check when needs investigator is below 30%',
    );
  });

  it('draws bars as shares of the whole sample, within the track, with at most two decimals', async () => {
    await run();
    const rows = funnelRowsOf(shown());

    for (const row of rows) {
      const widths = [...row.html.matchAll(/width:([\d.]+)%/g)].map((match) => match[1] ?? '');
      for (const width of widths) {
        expect(width).toMatch(/^\d+(\.\d{1,2})?$/);
        expect(Number(width)).toBeLessThanOrEqual(100);
      }
    }
    const route = named(rows, 'Route');
    const total = [...route.html.matchAll(/width:([\d.]+)%/g)].reduce(
      (sum, match) => sum + Number(match[1]),
      0,
    );
    expect(total).toBeCloseTo(100, 1);
  });

  it('counts the labelled fraud orders in each bucket, with the denominator', async () => {
    const { result } = await run();
    const { numbers, atRoute, atGuard, queued } = expectedPaths(result);
    const labelled = numbers.filter(isFraud).length;
    const caught = queued.filter(isFraud).length;
    const released = [...atRoute, ...atGuard].filter(isFraud).length;
    const section = shown();
    const rows = funnelRowsOf(section);
    const figures = figuresOf(section);

    expect(labelled).toBeGreaterThan(0);
    expect(named(rows, 'Investigator queue').text).toContain(
      `Labelled fraud orders in the queue: ${caught}.`,
    );
    expect(named(rows, 'Route').text).toContain(
      `Labelled fraud orders: ${labelled} in, ${atRoute.filter(isFraud).length} settled here`,
    );
    expect(figure(figures, 'Labelled fraud orders that reached the queue')).toMatch(
      new RegExp(`^${caught} of ${labelled} \\(${percent(caught, labelled)}\\)`),
    );
    const early = figure(figures, 'Labelled fraud orders released before the queue');
    expect(early).toMatch(
      new RegExp(`^${released} of ${labelled} \\(${percent(released, labelled)}\\)`),
    );
    expect(early).toContain('95% Wilson interval for this share');
  });

  it('works out the calls, the time and the tokens from what each order actually needed', async () => {
    const { result } = await run();
    const { atRoute, afterRoute, queued } = expectedPaths(result);
    const made = SAMPLE + afterRoute.length + afterRoute.length;
    const figures = figuresOf(shown());

    expect(figure(figures, 'Orders reaching the investigator queue')).toBe(
      `${queued.length} of ${SAMPLE} (${percent(queued.length, SAMPLE)})`,
    );
    expect(figure(figures, 'Decision calls the chain makes')).toBe(
      `${made} of ${SAMPLE * 3} if every stage were asked for every order ${SAMPLE * 3 - made} calls not made.`,
    );
    const mean = (atRoute.length * 100 + (SAMPLE - atRoute.length) * 330) / SAMPLE;
    expect(figure(figures, 'Chain time per order')).toContain(
      `mean ${formatMs(mean)}, median 100 ms, 95th percentile 330 ms`,
    );
    expect(figure(figures, 'Tokens sent to Decision')).toContain(
      `${formatInteger(made * 200)} input tokens, ${formatInteger(made * 3)} output tokens`,
    );
    expect(figure(figures, 'Cost at the current price')).toMatch(/^\$0\.\d+/);
  });

  it('lists every order with its path, outcome, label and time, the queue first and the highest tag first', async () => {
    const { result } = await run();
    const { queued } = expectedPaths(result);
    const orders = ordersOf(shown());

    expect(orders).toHaveLength(SAMPLE);
    expect(new Set(orders.map((order) => order.id)).size).toBe(SAMPLE);
    for (const order of orders) {
      const number = numberOf(order.id);
      expect(order.path).toBe(expectedPath(number));
      expect(order.outcome).toBe(
        number % 2 === 0
          ? 'Released'
          : number % 3 === 0
            ? 'Released after check'
            : 'Investigator queue',
      );
      expect(order.label).toBe(isFraud(number) ? 'Fraud' : 'Not fraud');
      expect(order.time).toBe(number % 2 === 0 ? '100 ms' : '330 ms');
    }
    expect(
      orders.slice(0, queued.length).every((order) => order.outcome === 'Investigator queue'),
    ).toBe(true);
    expect(
      orders.slice(queued.length).some((order) => order.outcome === 'Investigator queue'),
    ).toBe(false);
    const tags = orders.slice(0, queued.length).map((order) => numberOf(order.id) % 4);
    expect(tags).toEqual([...tags].sort((first, second) => second - first));
  });
});

describe('the funnel after the chain is changed', () => {
  it('moves with a threshold and asks Decision nothing new', async () => {
    const { result, calls } = await run();
    const { numbers } = expectedPaths(result);
    const before = calls.decide.length;

    editChain(fraudGate, (chain) => patchStageRule(chain, 'route', { threshold: 0.95 }));
    const section = shown();
    const rows = funnelRowsOf(section);
    const atGuard = numbers.filter((order) => order % 3 === 0).length;

    expect(countsOf(named(rows, 'Route'))).toEqual({
      in: SAMPLE,
      settled: 0,
      passed: SAMPLE,
      unresolved: 0,
    });
    expect(countsOf(named(rows, 'Guard'))).toEqual({
      in: SAMPLE,
      settled: atGuard,
      passed: SAMPLE - atGuard,
      unresolved: 0,
    });
    expect(reachedQueue(named(rows, 'Investigator queue'))).toBe(SAMPLE - atGuard);
    expect(named(rows, 'Route').text).toContain('Settle as Released when approve is at least 95%');
    expect(calls.decide).toHaveLength(before);
  });

  it('moves with the order of the stages: a stage that goes first is asked about every order', async () => {
    const { result, calls } = await run();
    const { numbers } = expectedPaths(result);
    const before = calls.decide.length;

    editChain(fraudGate, (chain) => moveStage(moveStage(chain, 'guard', -1), 'guard', -1));
    const rows = funnelRowsOf(shown());
    const atGuard = numbers.filter((order) => order % 3 === 0);
    const afterGuard = numbers.filter((order) => order % 3 !== 0);
    const atRoute = afterGuard.filter((order) => order % 2 === 0);
    const queued = afterGuard.filter((order) => order % 2 !== 0);

    expect(rows.map((row) => row.name)).toEqual([
      'Guard',
      'Route',
      'Prioritize',
      'Investigator queue',
    ]);
    expect(countsOf(named(rows, 'Guard'))).toEqual({
      in: SAMPLE,
      settled: atGuard.length,
      passed: afterGuard.length,
      unresolved: 0,
    });
    expect(countsOf(named(rows, 'Route'))).toEqual({
      in: afterGuard.length,
      settled: atRoute.length,
      passed: queued.length,
      unresolved: 0,
    });
    expect(reachedQueue(named(rows, 'Investigator queue'))).toBe(queued.length);
    expect(calls.decide).toHaveLength(before);
  });

  it('sends every order to the queue when no stage is switched on', async () => {
    const { calls } = await run();
    const before = calls.decide.length;

    editChain(fraudGate, (chain) =>
      (['route', 'prioritize', 'guard'] as const).reduce(
        (next, kind) => setStageEnabled(next, kind, false),
        chain,
      ),
    );
    const section = shown();
    const rows = funnelRowsOf(section);

    expect(textOf(section)).toContain(
      'No stage is switched on, so every order reaches the investigator queue.',
    );
    expect(rows.map((row) => row.name)).toEqual(['Investigator queue']);
    expect(reachedQueue(named(rows, 'Investigator queue'))).toBe(SAMPLE);
    expect(calls.decide).toHaveLength(before);
  });
});

describe('a run where the first stage settles every order', () => {
  it('says that the queue received nothing, and what that saved', async () => {
    const { result } = await run(replyWith({ route: routeAnswer(0.9) }));
    const labelled = result.rows.filter((row) => row.record['is_fraud'] === true).length;
    const section = shown();
    const rows = funnelRowsOf(section);
    const figures = figuresOf(section);

    expect(countsOf(named(rows, 'Route'))).toEqual({
      in: SAMPLE,
      settled: SAMPLE,
      passed: 0,
      unresolved: 0,
    });
    expect(countsOf(named(rows, 'Prioritize'))).toEqual({
      in: 0,
      settled: 0,
      passed: 0,
      unresolved: 0,
    });
    expect(named(rows, 'Investigator queue').text).toContain(
      'No order reached the investigator queue under these rules.',
    );
    expect(figure(figures, 'Orders reaching the investigator queue')).toBe(`0 of ${SAMPLE} (0%)`);
    expect(figure(figures, 'Decision calls the chain makes')).toBe(
      `${SAMPLE} of ${SAMPLE * 3} if every stage were asked for every order ${SAMPLE * 2} calls not made.`,
    );
    expect(figure(figures, 'Labelled fraud orders that reached the queue')).toMatch(
      new RegExp(`^0 of ${labelled} \\(0%\\)`),
    );
    expect(figure(figures, 'Labelled fraud orders released before the queue')).toMatch(
      new RegExp(`^${labelled} of ${labelled} \\(100%\\)`),
    );
  });
});

describe('a run where a stage did not answer for some orders', () => {
  it('leaves those orders out of the numbers and says how many, rather than counting them as passed or settled', async () => {
    const { result } = await run(lacking('prioritize', (order) => order % 2 === 1));
    const { atRoute, afterRoute } = expectedPaths(result);
    const section = shown();
    const rows = funnelRowsOf(section);
    const text = textOf(section);

    expect(countsOf(named(rows, 'Route'))).toEqual({
      in: SAMPLE,
      settled: atRoute.length,
      passed: afterRoute.length,
      unresolved: 0,
    });
    expect(countsOf(named(rows, 'Prioritize'))).toEqual({
      in: afterRoute.length,
      settled: 0,
      passed: 0,
      unresolved: afterRoute.length,
    });
    expect(countsOf(named(rows, 'Guard'))).toEqual({ in: 0, settled: 0, passed: 0, unresolved: 0 });
    expect(text).toContain(
      `${afterRoute.length} orders could not be followed to the end because a stage the walk needed returned no usable answer. They are counted as neither released nor queued, and they are left out of the numbers below.`,
    );
    expect(
      tableWithCaption(
        section,
        `Figures for the ${atRoute.length} orders that were followed to the end`,
      ),
    ).not.toBe('');
    expect(figure(figuresOf(section), 'Orders reaching the investigator queue')).toBe(
      `0 of ${atRoute.length} (0%)`,
    );

    const orders = ordersOf(section);
    const unresolved = orders.filter((order) => order.outcome === 'Not resolved');
    expect(unresolved.map((order) => numberOf(order.id) % 2)).toEqual(unresolved.map(() => 1));
    expect(unresolved).toHaveLength(afterRoute.length);
    for (const order of unresolved) {
      expect(order.path).toBe('Route passed on; Prioritize had no usable answer');
      expect(order.time).toBe('Not measured');
    }
  });

  it('says how many orders the results cover, in the line above the funnel', async () => {
    const { result } = await run(lacking('route', (order) => order % 5 === 0));
    const { numbers } = expectedPaths(result);
    const covered = numbers.filter((order) => order % 5 !== 0).length;

    expect(covered).toBeLessThan(SAMPLE);
    expect(textOf(shown())).toContain(`Results of the run on ${SAMPLE} orders in Live mode.`);
    expect(
      tableWithCaption(shown(), `Figures for the ${covered} orders that were followed to the end`),
    ).not.toBe('');
  });
});

describe('a run in Recorded mode', () => {
  beforeEach(() => {
    state.mode = 'recorded';
  });

  it('says that the numbers come from the recording, and reports the requests that have none', async () => {
    const { result } = await run(
      (asked) =>
        asked.call % 7 === 0
          ? fail(labError('recording_miss', 'No recording for this request.'))
          : fromRecording(asked),
      'fraud-gate',
      {
        mode: 'recorded',
      },
    );
    const section = shown();
    const text = textOf(section);
    const rows = funnelRowsOf(section);
    const unresolved = rows.reduce(
      (sum, row) => sum + (row.name === 'Investigator queue' ? 0 : countsOf(row).unresolved),
      0,
    );

    expect(result.counts.recordingMisses).toBe(17);
    expect(text).toContain(`Results of the run on ${SAMPLE} orders in Recorded mode.`);
    expect(text).toContain('Some requests have no recording');
    expect(text).toContain(
      '17 requests had no recording, so the orders behind them could not be followed through the chain. Switch to Live to ask Decision, or use the default settings, which are the sample that was recorded.',
    );
    expect(buttonsOf(section).map((button) => button.name)).toEqual(
      expect.arrayContaining(['Switch to Live', 'Use the default settings']),
    );
    expect(unresolved).toBeGreaterThan(0);
    expect(unresolved).toBeLessThanOrEqual(17);
    expect(text).toContain(
      `${unresolved} order${unresolved === 1 ? '' : 's'} could not be followed to the end`,
    );
    expect(text).toContain('Only the default sample (100 orders, seed 1) has recordings.');

    const figures = figuresOf(section);
    expect([...figures.keys()]).toContain('Tokens in the recorded answers');
    expect(figure(figures, 'Chain time per order')).toContain(
      'The times saved with the recording, added up to where each order stopped.',
    );
    expect(figure(figures, 'Chain time per order')).toContain(
      'They were measured when the answers were recorded, not on this laptop.',
    );
    expect(figure(figures, 'Cost at the current price')).toContain(
      'Nothing was charged for this run. This is what the same calls would cost live.',
    );
  });

  it('shows no notice about the recording when every request had one', async () => {
    await run(fromRecording, 'fraud-gate', { mode: 'recorded' });
    const text = textOf(shown());

    expect(text).not.toContain('Some requests have no recording');
    expect(text).toContain(`Results of the run on ${SAMPLE} orders in Recorded mode.`);
  });
});

describe('a run that did not get an answer', () => {
  it('shows why instead of an empty funnel, and offers the way into the troubleshooting', async () => {
    await run(() => fail(labError('forbidden', 'The key was refused.')));
    const section = shown();
    const text = textOf(section);

    expect(text).toContain('The run stopped early');
    expect(text).toContain('Stages asked: Route.');
    expect(text).toContain('No stage returned an answer');
    expect(text).toContain('The key was refused.');
    expect(outlineOf(section).map((heading) => heading.text)).not.toContain('Funnel');
    expect(funnelRowsOf(section)).toEqual([]);
    expect(text).toContain(`Results of the run on ${SAMPLE} orders in Live mode.`);
    expect(text).not.toContain('Change a threshold');
  });
});

describe('a run that is under way', () => {
  it('shows the progress by stage, keeps the form from changing, and offers to cancel', async () => {
    const fake = fakeClient((asked) => untilCancelled(asked.signal));
    const running = startBatch(batchArgs(fake.client, 'fraud-gate'));
    await vi.waitFor(() => expect(fake.calls.decide.length).toBeGreaterThan(0));

    const section = shown();
    const text = textOf(section);
    expect(progressbarsOf(section)).toEqual([
      { label: 'Run progress', now: '0', max: String(SAMPLE * 3) },
    ]);
    expect(text).toContain(`Route 0 of ${SAMPLE} rows, 0 failed, 0 input tokens`);
    expect(text).toContain('Prioritize Waiting');
    expect(text).toContain('Guard Waiting');
    const buttons = buttonsOf(section);
    expect(buttons.find((button) => button.name.startsWith('Run all stages on'))?.disabled).toBe(
      true,
    );
    expect(named(buttons, 'Cancel').disabled).toBe(false);
    const inputs = inputsOf(section);
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs.every((input) => input.disabled)).toBe(true);
    expect(funnelRowsOf(section)).toEqual([]);

    cancelBatch();
    await running;
  });

  it('keeps what had finished when it is cancelled, and says which orders could not be followed', async () => {
    const fake = fakeClient((asked) =>
      asked.call > 4 ? untilCancelled(asked.signal) : replyWith()(asked),
    );
    const running = startBatch(batchArgs(fake.client, 'fraud-gate'));
    await vi.waitFor(() => expect(fake.calls.decide.length).toBeGreaterThanOrEqual(8));
    cancelBatch();
    const result = await running;

    expect(result?.stop?.reason).toBe('cancelled');
    const section = shown();
    const text = textOf(section);
    expect(text).toContain('The run stopped early');
    expect(text).toContain('You cancelled the run. The rows that had finished are kept.');
    expect(text).toContain('Stages asked: Route.');
    expect(text).toContain('The results cover 4 of them.');
    expect(text).toContain('4 orders could not be followed to the end');
    expect(buttonsOf(section).map((button) => button.name)).not.toContain('Cancel');
  });
});

describe('the investigator summaries of a sample', () => {
  beforeEach(() => {
    state.params = 'preset=fraud-gate-llm';
    state.chatModel = true;
  });

  async function summarised(count: number): Promise<{ queued: number[]; jobs: SummaryJob[] }> {
    const fake = fakeClient(byOrder, () => written('Case summary.'));
    const result = await startBatch(batchArgs(fake.client, 'fraud-gate-llm'));
    if (!result) throw new Error('The run did not start.');
    const { queued } = expectedPaths(result);
    const jobs = queued.slice(0, count).map((order) => ({
      id: `ORD-${String(order).padStart(6, '0')}`,
      bookingText: `Booking ${order}.`,
      readings: [],
    }));
    await summariseQueue({ client: fake.client, jobs });
    return { queued, jobs };
  }

  it('offers to summarise a few orders from the queue, with optional prices and no price of its own', async () => {
    await run(byOrder, 'fraud-gate-llm');
    const section = shown();
    const text = textOf(section);

    expect(outlineOf(section).map((heading) => heading.text)).toContain('Investigator summaries');
    expect(text).toContain(
      'The chat model writes a case summary only for orders that reach the queue.',
    );
    expect(text).toContain(
      'The lab has no built-in chat model prices, so without them the projection shows tokens and time only.',
    );
    expect(inputsOf(section).map((input) => input.name)).toEqual(
      expect.arrayContaining([
        'Input price, US dollars per million tokens',
        'Output price, US dollars per million tokens',
      ]),
    );
    expect(named(buttonsOf(section), 'Summarise 5 orders from the queue').disabled).toBe(false);
    expect(text).not.toContain('Summaries needed');
  });

  it('projects what the queue needs against summarising every order, measured on the summaries written', async () => {
    const { queued } = await summarised(3);
    const needed = queued.length;
    const section = shown();
    const text = textOf(section);

    expect(text).toContain(
      `Summaries needed: ${needed} of ${SAMPLE} orders (${percent(needed, SAMPLE)}). Measured on 3 summaries: mean 300 input and 80 output tokens, 900 ms of model time per summary.`,
    );
    const rows = tableRowsOf(
      tableWithCaption(section, 'Projected from 3 summaries measured here, not from a price list'),
    ).filter((row) => row.header !== '');
    expect(rows.map((row) => [row.header, ...row.cells])).toEqual([
      ['Summaries', String(needed), String(SAMPLE), String(SAMPLE - needed)],
      [
        'Tokens',
        formatInteger(needed * 380),
        formatInteger(SAMPLE * 380),
        formatInteger((SAMPLE - needed) * 380),
      ],
      [
        'Model time, one summary after another',
        formatMs(needed * 900),
        formatMs(SAMPLE * 900),
        formatMs((SAMPLE - needed) * 900),
      ],
    ]);
    const written = detailsOf(section).filter((detail) =>
      detail.summary.startsWith('Summary for '),
    );
    expect(written.map((detail) => detail.summary)).toEqual(
      queued.slice(0, 3).map((order) => `Summary for ORD-${String(order).padStart(6, '0')}`),
    );
    for (const detail of written) expect(textOf(detail.html)).toContain('Case summary.');
  });

  it('adds US dollars only after the person has entered both prices', async () => {
    const { queued } = await summarised(3);
    const needed = queued.length;
    const label = 'US dollars at the prices you entered';
    const unpriced = tableRowsOf(tableWithCaption(shown(), /^Projected from 3 summaries/)).map(
      (row) => row.header,
    );
    expect(unpriced).not.toContain(label);

    setLlmPrice('input', '3');
    setLlmPrice('output', '15');
    const rows = tableRowsOf(tableWithCaption(shown(), /^Projected from 3 summaries/)).filter(
      (row) => row.header !== '',
    );
    const dollars = rows.find((row) => row.header === label);
    const perSummary = (300 * 3 + 80 * 15) / 1_000_000;
    expect(dollars?.cells).toEqual([
      formatUsd(needed * perSummary),
      formatUsd(SAMPLE * perSummary),
      formatUsd((SAMPLE - needed) * perSummary),
    ]);
  });

  it('needs a chat deployment when the connection has none, without an error', async () => {
    state.chatModel = false;
    await run(byOrder, 'fraud-gate-llm');
    const section = shown();

    expect(
      outlineOf(section).filter((heading) => heading.text === 'Needs a chat deployment'),
    ).toHaveLength(1);
    expect(textOf(section)).toContain('this connection has no chat deployment yet');
    expect(buttonsOf(section).map((button) => button.name)).not.toContain(
      'Summarise 5 orders from the queue',
    );
  });

  it('needs Live in Recorded mode, and says that the Decision stages still run from the recording', async () => {
    state.mode = 'recorded';
    state.chatModel = false;
    await run(fromRecording, 'fraud-gate-llm', { mode: 'recorded' });
    const section = shown();

    expect(
      outlineOf(section).filter((heading) => heading.text === 'Needs a chat deployment'),
    ).toHaveLength(1);
    expect(textOf(section)).toContain('Recorded mode has none');
    expect(buttonsOf(section).map((button) => button.name)).toContain('Switch to Live');
  });
});
