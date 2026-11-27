import { describe, expect, it } from 'vitest';
import {
  defaultRunConfig,
  planRows,
  type DatasetRecord,
  type EvalTask,
  type Question,
} from '@shared/index';
import {
  replayChain,
  setStageEnabled,
  type ChainConfig,
  type ChainOutcome,
} from '../../web/src/tabs/pipeline/chain';
import {
  exampleOrderState,
  nextOrderId,
  orderChoices,
  pickOrder,
  type OrderChoice,
} from '../../web/src/tabs/pipeline/orders';
import { stageTasks } from '../../web/src/tabs/pipeline/plan';
import type { StageRun, SummaryState } from '../../web/src/tabs/pipeline/pipelineStore';
import {
  EXAMPLE_ORDER_ID,
  STAGE_DEFINITIONS,
  type StageKind,
} from '../../web/src/tabs/pipeline/presets';
import {
  choiceOptions,
  criteriaLines,
  questionWording,
} from '../../web/src/tabs/pipeline/questionView';
import { notAskedNote, outcomeSentence, runSegments } from '../../web/src/tabs/pipeline/runView';
import {
  defaultChainConfig,
  f10,
  failedReading,
  fraudGate,
  full,
  reading,
  replayRow,
  routeAnswer,
  scenarios,
  syntheticRecords,
  type RowSpec,
} from './pipeline-fixtures';

const plan = stageTasks(fraudGate, scenarios());

function stageTask(kind: StageKind): EvalTask {
  const found = plan.tasks.find((entry) => entry.stage === kind);
  if (!found) throw new Error(`The fraud gate has no ${kind} task.`);
  return found.task;
}

function questionOf(kind: StageKind): Question {
  const question = stageTask(kind).questions[STAGE_DEFINITIONS[kind].question];
  if (!question) throw new Error(`The ${kind} task has no question.`);
  return question;
}

/* ------------------------------------------------------------------ orders */

describe('the orders a person can pick', () => {
  const EXAMPLE = 'Booking text of the example.';
  const task: EvalTask = {
    ...stageTask('route'),
    stateTemplate: 'Order {{order_id}} in {{region}}',
  };
  const records = syntheticRecords(240);
  const exampleRecord = records[163];

  it('reads the example booking from scenario f10', () => {
    expect(exampleOrderState(scenarios())).toBe(f10.request.state);
    expect(exampleOrderState([])).toBeNull();
  });

  it('lists every order of the dataset in live mode, with the example first', () => {
    const choices = orderChoices({ task, records, mode: 'live', exampleState: EXAMPLE });
    expect(choices).toHaveLength(240);
    expect(choices[0]).toEqual({
      id: EXAMPLE_ORDER_ID,
      state: EXAMPLE,
      record: exampleRecord,
      example: true,
    });
    expect(choices.filter((choice) => choice.example)).toHaveLength(1);
    expect(new Set(choices.map((choice) => choice.id)).size).toBe(240);
    expect(choices.find((choice) => choice.id === 'ORD-000001')).toMatchObject({
      state: 'Order ORD-000001 in north',
      example: false,
    });
  });

  it('lists only the orders of the default sample in recorded mode, because only their requests were recorded', () => {
    const sample = planRows(task, records, defaultRunConfig(records.length)).map((row) => row.id);
    const choices = orderChoices({ task, records, mode: 'recorded', exampleState: EXAMPLE });
    expect(sample).toHaveLength(100);
    expect(new Set(choices.map((choice) => choice.id))).toEqual(
      new Set([...sample, EXAMPLE_ORDER_ID]),
    );
    expect(choices).toHaveLength(new Set([...sample, EXAMPLE_ORDER_ID]).size);
    expect(choices[0]).toMatchObject({ id: EXAMPLE_ORDER_ID, example: true, state: EXAMPLE });
  });

  it('keeps the dataset record of the example, even in recorded mode where the sample may not hold it', () => {
    const choices = orderChoices({ task, records, mode: 'recorded', exampleState: EXAMPLE });
    expect(choices[0]?.record).toEqual(exampleRecord);
  });

  it('offers the example alone before the dataset has loaded', () => {
    expect(orderChoices({ task, records: [], mode: 'live', exampleState: EXAMPLE })).toEqual([
      { id: EXAMPLE_ORDER_ID, state: EXAMPLE, record: null, example: true },
    ]);
    expect(
      orderChoices({ task, records: [], mode: 'recorded', exampleState: EXAMPLE }),
    ).toHaveLength(1);
  });

  it('offers nothing when there is neither an example nor a dataset', () => {
    expect(orderChoices({ task, records: [], mode: 'live', exampleState: null })).toEqual([]);
  });

  it('treats the order of the example as any other order when the scenario has no example', () => {
    const choices = orderChoices({ task, records, mode: 'live', exampleState: null });
    expect(choices).toHaveLength(240);
    expect(choices.every((choice) => !choice.example)).toBe(true);
    expect(choices.some((choice) => choice.id === EXAMPLE_ORDER_ID)).toBe(true);
  });

  it('leaves out an order whose booking text cannot be written, because no request could be sent for it', () => {
    const withGap: DatasetRecord[] = records.map((record, index) =>
      index === 3
        ? Object.fromEntries(Object.entries(record).filter(([column]) => column !== 'region'))
        : record,
    );
    const choices = orderChoices({ task, records: withGap, mode: 'live', exampleState: EXAMPLE });
    expect(choices).toHaveLength(239);
    expect(choices.some((choice) => choice.id === 'ORD-000004')).toBe(false);
    expect(choices.filter((choice) => choice.id === EXAMPLE_ORDER_ID)).toHaveLength(1);
  });
});

describe('stepping through the orders', () => {
  const choice = (id: string): OrderChoice => ({
    id,
    state: `Booking ${id}`,
    record: null,
    example: false,
  });
  const list = [choice('a'), choice('b'), choice('c')];

  it('gives the next order and starts again after the last one', () => {
    expect(nextOrderId(list, 'a')).toBe('b');
    expect(nextOrderId(list, 'b')).toBe('c');
    expect(nextOrderId(list, 'c')).toBe('a');
    expect(nextOrderId([choice('only')], 'only')).toBe('only');
  });

  it('starts at the first order when the current one is not listed, and gives none for an empty list', () => {
    expect(nextOrderId(list, 'gone')).toBe('a');
    expect(nextOrderId(list, null)).toBe('a');
    expect(nextOrderId([], 'a')).toBeNull();
  });

  it('picks the chosen order, or the first one when the choice is not listed any more', () => {
    expect(pickOrder(list, 'b')?.id).toBe('b');
    expect(pickOrder(list, 'gone')?.id).toBe('a');
    expect(pickOrder(list, null)?.id).toBe('a');
    expect(pickOrder([], 'a')).toBeNull();
  });
});

/* ------------------------------------------------------------------ questions */

describe('reading a stage question', () => {
  it('gives the wording of the question and trims it', () => {
    expect(questionWording(questionOf('route'))).toBe('Which route should this order take?');
    expect(questionWording({ ...questionOf('route'), instructions: '  Pick one.\n' })).toBe(
      'Pick one.',
    );
    expect(questionWording(undefined)).toBe('');
  });

  it('lists what each option of a choice question means', () => {
    expect(criteriaLines(questionOf('route'))).toEqual([
      { label: 'approve', text: 'Release the order as normal.' },
      {
        label: 'step_up_verify',
        text: 'Release it after one light extra check, such as a call-back to the registered number.',
      },
      { label: 'manual_review', text: 'Send it to an investigator before pickup.' },
      {
        label: 'hold',
        text: 'Pause the order so a person can verify it. Nothing is rejected automatically.',
      },
    ]);
  });

  it('lists the levels of a score question without a separate label, since the text starts with it', () => {
    expect(criteriaLines(questionOf('prioritize'))).toEqual([
      { label: null, text: 'Routine: nothing here needs an investigator.' },
      { label: null, text: 'Soon: worth a look when the queue allows.' },
      { label: null, text: 'High: likely fraud or heavy exposure. Look today.' },
      { label: null, text: 'Urgent: look before the pickup window closes.' },
    ]);
  });

  it('names the two answers of a yes or no question', () => {
    const lines = criteriaLines(questionOf('guard'));
    expect(lines.map((line) => line.label)).toEqual(['yes', 'no']);
    expect(lines[0]?.text).toMatch(/^Likely fraud:/);
    expect(lines[1]?.text).toMatch(/^Probably genuine/);
  });

  it('lists only the answers that the question describes, and nothing for a missing question', () => {
    const guard = questionOf('guard');
    if (guard.type !== 'noul') throw new Error('The guard question is not a yes or no question.');
    expect(criteriaLines({ ...guard, criteria: { true: 'Likely.' } })).toEqual([
      { label: 'yes', text: 'Likely.' },
    ]);
    expect(criteriaLines(undefined)).toEqual([]);
  });

  it('offers the options of a choice question, and keeps one that the question no longer has', () => {
    expect(choiceOptions(questionOf('route'))).toEqual([
      'approve',
      'step_up_verify',
      'manual_review',
      'hold',
    ]);
    expect(choiceOptions(questionOf('route'), 'hold')).toEqual([
      'approve',
      'step_up_verify',
      'manual_review',
      'hold',
    ]);
    expect(choiceOptions(questionOf('route'), 'legacy')).toEqual([
      'approve',
      'step_up_verify',
      'manual_review',
      'hold',
      'legacy',
    ]);
    expect(choiceOptions(questionOf('route'), '')).toHaveLength(4);
  });

  it('offers no options for a question that is not a choice', () => {
    expect(choiceOptions(questionOf('guard'))).toEqual([]);
    expect(choiceOptions(questionOf('prioritize'))).toEqual([]);
    expect(choiceOptions(undefined)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ one order's run */

const stageRun = (kind: StageKind, patch: Partial<StageRun> = {}): StageRun => ({
  kind,
  answer: null,
  signal: 0.5,
  verdict: 'passed',
  outcome: null,
  latencyMs: 100,
  usage: null,
  source: 'live',
  error: null,
  ...patch,
});

const off: SummaryState = { status: 'off' };
const finished = (
  asked: StageRun[],
  extra: { chain?: ChainConfig; summary?: SummaryState } = {},
) => ({
  chain: extra.chain ?? defaultChainConfig(),
  status: 'finished' as const,
  asked,
  summary: extra.summary ?? off,
});

const shapes = (segments: ReturnType<typeof runSegments>) =>
  segments.map((segment) => [
    segment.id,
    segment.tone,
    segment.startMs,
    segment.endMs,
    segment.skipped === true,
  ]);

describe('the timeline of one order', () => {
  it('lays the stages asked end to end, each with the time measured for its call', () => {
    const run = finished([
      stageRun('route', { latencyMs: 100 }),
      stageRun('prioritize', { latencyMs: 110 }),
      stageRun('guard', { latencyMs: 120 }),
    ]);
    expect(shapes(runSegments(run))).toEqual([
      ['route', 'brand', 0, 100, false],
      ['prioritize', 'brand', 100, 210, false],
      ['guard', 'brand', 210, 330, false],
    ]);
  });

  it('shows a stage that settled the order in a positive tone, and marks the stages that were not asked as skipped', () => {
    const run = finished([
      stageRun('route', { verdict: 'settled', outcome: 'Released', latencyMs: 120 }),
    ]);
    const segments = runSegments(run);
    expect(shapes(segments)).toEqual([
      ['route', 'positive', 0, 120, false],
      ['prioritize', 'neutral', 120, 120, true],
      ['guard', 'neutral', 120, 120, true],
    ]);
    expect(segments[1]?.note).toBe('Not asked: settled at Route');
    expect(segments[2]?.note).toBe('Not asked: settled at Route');
  });

  it('shows a stage with no usable answer in a danger tone and counts a missing time as no time', () => {
    const run = finished([
      stageRun('route', { verdict: 'unresolved', latencyMs: null, signal: null }),
    ]);
    const segments = runSegments(run);
    expect(shapes(segments)[0]).toEqual(['route', 'danger', 0, 0, false]);
    expect(segments[0]?.note).toBe('No usable answer');
    expect(segments[1]?.note).toBe('Not asked: Route had no usable answer');
  });

  it('says where a time comes from a recording', () => {
    const segments = runSegments(finished([stageRun('route', { source: 'recorded' })]));
    expect(segments[0]?.note).toBe('Time from the recording');
    expect(segments[1]?.note).toBe(
      'Not asked: Prioritize comes after the stage that ended the run',
    );
  });

  it('leaves out stages that are switched off', () => {
    const chain = setStageEnabled(defaultChainConfig(), 'prioritize', false);
    const run = finished([stageRun('route'), stageRun('guard')], { chain });
    expect(runSegments(run).map((segment) => segment.id)).toEqual(['route', 'guard']);
  });

  it('shows only the stages asked so far while the run goes on', () => {
    const run = { ...finished([stageRun('route')]), status: 'running' as const };
    expect(runSegments(run).map((segment) => segment.id)).toEqual(['route']);
  });

  it('says that a cancelled run has no answer for the stages after the last one that answered', () => {
    const run = { ...finished([stageRun('route')]), status: 'cancelled' as const };
    const segments = runSegments(run);
    expect(shapes(segments).slice(1)).toEqual([
      ['prioritize', 'neutral', 100, 100, true],
      ['guard', 'neutral', 100, 100, true],
    ]);
    expect(segments[1]?.note).toBe('No answer: the run was cancelled');
  });

  it('adds the investigator summary after the stages in its own tone, only when a time was measured', () => {
    const asked = [stageRun('route'), stageRun('prioritize'), stageRun('guard')];
    const done = (ms: number | null): SummaryState => ({
      status: 'done',
      text: 'Case summary.',
      ms,
      usage: null,
      model: 'chat',
    });
    const withSummary = runSegments(finished(asked, { summary: done(2300) }));
    expect(withSummary.at(-1)).toEqual({
      id: 'summary',
      label: 'Investigator summary',
      startMs: 300,
      endMs: 2600,
      tone: 'caution',
      note: 'Chat model',
    });
    expect(
      runSegments(finished(asked, { summary: done(null) })).map((segment) => segment.id),
    ).toEqual(['route', 'prioritize', 'guard']);
    expect(
      runSegments(finished(asked, { summary: { status: 'running' } })).map((segment) => segment.id),
    ).toEqual(['route', 'prioritize', 'guard']);
  });

  it('explains why a stage was not asked', () => {
    expect(
      notAskedNote(
        { status: 'finished', asked: [stageRun('route', { verdict: 'settled' })] },
        'guard',
      ),
    ).toBe('Not asked: settled at Route');
    expect(
      notAskedNote(
        {
          status: 'finished',
          asked: [stageRun('route'), stageRun('prioritize', { verdict: 'unresolved' })],
        },
        'guard',
      ),
    ).toBe('Not asked: Prioritize had no usable answer');
    expect(notAskedNote({ status: 'cancelled', asked: [] }, 'route')).toBe(
      'No answer: the run was cancelled',
    );
  });
});

function outcomeFor(spec: RowSpec, chain: ChainConfig = defaultChainConfig()): ChainOutcome {
  const [outcome] = replayChain(chain, [replayRow('ORD-1', spec)]);
  if (!outcome) throw new Error('The replay gave no outcome.');
  return outcome;
}

describe('where the order ended up', () => {
  it('says that a settled order does not reach the investigator queue', () => {
    expect(
      outcomeSentence({ status: 'finished', outcome: outcomeFor(full(0.9, 0, 0.9, null)) }),
    ).toBe(
      'Released at Route. No later stage was asked and the order does not reach the investigator queue.',
    );
    expect(
      outcomeSentence({ status: 'finished', outcome: outcomeFor(full(0.2, 0.4, 0.1, null)) }),
    ).toBe(
      'Released after check at Guard. No later stage was asked and the order does not reach the investigator queue.',
    );
  });

  it('says that an order reaches the queue, with the priority tag when a stage gave one', () => {
    expect(
      outcomeSentence({ status: 'finished', outcome: outcomeFor(full(0.2, 2.1, 0.9, null)) }),
    ).toBe('Reaches the investigator queue. Priority tag: High.');
    const untagged = outcomeFor(
      full(0.2, 2.1, 0.9, null),
      setStageEnabled(defaultChainConfig(), 'prioritize', false),
    );
    expect(outcomeSentence({ status: 'finished', outcome: untagged })).toBe(
      'Reaches the investigator queue. No stage tagged its priority.',
    );
  });

  it('says that an order with no usable answer is neither released nor queued', () => {
    const unresolved = outcomeFor({
      route: reading(routeAnswer(0.2)),
      prioritize: failedReading(),
    });
    expect(outcomeSentence({ status: 'finished', outcome: unresolved })).toBe(
      'Prioritize returned no usable answer, so the order is neither released nor queued.',
    );
  });

  it('says nothing while the run goes on, and says that a cancelled run did not finish', () => {
    expect(outcomeSentence({ status: 'running', outcome: null })).toBeNull();
    expect(outcomeSentence({ status: 'cancelled', outcome: null })).toBe(
      'The run was cancelled before the chain finished.',
    );
  });
});
