import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EVAL_SEED,
  DEFAULT_SAMPLE_SIZE,
  planRows,
  type DatasetRecord,
  type EvalTask,
  type SavedRun,
  type SavedRunRow,
} from '../../shared/index';
import { makeSavedRun } from '../helpers/savedRun';
import { CHAT_RUN_NOTE } from '../../web/src/tabs/hybrid/llmRun';
import {
  DEFAULT_ROW_COUNT,
  MAX_ROW_COUNT,
  MIN_ROW_COUNT,
  chooseRows,
  clampRowCount,
  readRowCount,
} from '../../web/src/tabs/hybrid/rows';
import {
  isUsable,
  kindOfRun,
  restrictToRows,
  runOptions,
  stableJson,
  taskFingerprint,
  wantedOrders,
} from '../../web/src/tabs/hybrid/runChoice';

const task: EvalTask = {
  ...makeSavedRun().task,
  stateTemplate: 'Order {{order_id}} for {{amount}}',
  idColumn: 'order_id',
};

const dataset = (size: number): DatasetRecord[] =>
  Array.from({ length: size }, (_unused, index) => ({
    order_id: `o${index + 1}`,
    amount: 10 + index,
    is_fraud: index % 10 === 0,
  }));

const positionOf = (record: DatasetRecord): number => Number(String(record.order_id).slice(1));

describe('the number of orders', () => {
  it('puts a number into the range and rounds it', () => {
    expect(clampRowCount(40)).toBe(40);
    expect(clampRowCount(3)).toBe(MIN_ROW_COUNT);
    expect(clampRowCount(10_000)).toBe(MAX_ROW_COUNT);
    expect(clampRowCount(24.6)).toBe(25);
    expect(clampRowCount(Number.NaN)).toBe(DEFAULT_ROW_COUNT);
    expect(clampRowCount(Number.POSITIVE_INFINITY)).toBe(DEFAULT_ROW_COUNT);
  });

  it('accepts typed text only when it is a whole number in range, and says what is expected otherwise', () => {
    expect(readRowCount('40')).toEqual({ ok: true, value: 40 });
    expect(readRowCount('  10 ')).toEqual({ ok: true, value: 10 });
    expect(readRowCount('200')).toEqual({ ok: true, value: 200 });
    for (const text of [
      '',
      ' ',
      '9',
      '201',
      '4.5',
      '-20',
      '1e2',
      'forty',
      '40 orders',
      '0040x',
      '12345678',
    ]) {
      const reading = readRowCount(text);
      expect(reading.ok, text).toBe(false);
      if (!reading.ok) expect(reading.problem).toBe('Enter a whole number from 10 to 200.');
    }
  });

  it('defaults to forty orders', () => {
    expect(DEFAULT_ROW_COUNT).toBe(40);
  });
});

describe('choosing the orders', () => {
  const data = dataset(240);
  const plan = planRows(task, data, {
    sampleSize: DEFAULT_SAMPLE_SIZE,
    seed: DEFAULT_EVAL_SEED,
  }).map((row) => row.record);

  it("takes the first orders of the default plan, so Decision's requests are the recorded ones", () => {
    const chosen = chooseRows(task, data, 40);
    expect(chosen.records).toEqual(plan.slice(0, 40));
    expect(chosen).toMatchObject({ recorded: 40, beyondRecorded: 0, available: 240 });
  });

  it('keeps dataset order and never repeats an order', () => {
    const chosen = chooseRows(task, data, 40).records.map(positionOf);
    expect(chosen).toEqual([...chosen].sort((a, b) => a - b));
    expect(new Set(chosen).size).toBe(40);
  });

  it('chooses the same orders every time', () => {
    expect(chooseRows(task, data, 25).records).toEqual(chooseRows(task, data, 25).records);
  });

  it('keeps the smaller choice inside the larger one when both fit in the plan', () => {
    const small = chooseRows(task, data, 20).records;
    const large = chooseRows(task, data, 60).records;
    expect(large.slice(0, 20)).toEqual(small);
  });

  it("adds the dataset's other orders past the recorded plan, and says how many", () => {
    const chosen = chooseRows(task, data, 150);
    expect(chosen.records).toHaveLength(150);
    expect(chosen).toMatchObject({ recorded: 100, beyondRecorded: 50, available: 240 });
    expect(chosen.records.slice(0, 100)).toEqual(plan);
    const extra = chosen.records.slice(100);
    expect(extra.every((record) => !plan.includes(record))).toBe(true);
    const positions = extra.map(positionOf);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(new Set(chosen.records.map(positionOf)).size).toBe(150);
  });

  it('cuts a count above the dataset to the dataset', () => {
    const chosen = chooseRows(task, dataset(130), 200);
    expect(chosen.records).toHaveLength(130);
    expect(chosen).toMatchObject({ recorded: 100, beyondRecorded: 30, available: 130 });
  });

  it('uses every order of a dataset the plan covers whole', () => {
    const small = dataset(50);
    const chosen = chooseRows(task, small, 200);
    expect(chosen.records).toEqual(small);
    expect(chosen).toMatchObject({ recorded: 50, beyondRecorded: 0, available: 50 });
  });

  it('falls back to the default count for a count that is not a number, and to nothing for zero', () => {
    expect(chooseRows(task, data, Number.NaN).records).toHaveLength(DEFAULT_ROW_COUNT);
    expect(chooseRows(task, data, 0)).toMatchObject({
      records: [],
      recorded: 0,
      beyondRecorded: 0,
    });
    expect(chooseRows(task, data, -5).records).toEqual([]);
    expect(chooseRows(task, [], 40)).toMatchObject({ records: [], available: 0 });
  });

  it('rounds a fractional count down', () => {
    expect(chooseRows(task, data, 12.9).records).toHaveLength(12);
  });
});

describe('what kind of run it is', () => {
  it('reads the marker the chat-model runs carry in their notes', () => {
    expect(kindOfRun({})).toBe('decision');
    expect(kindOfRun({ notes: '' })).toBe('decision');
    expect(kindOfRun({ notes: 'Imported from the customer call.' })).toBe('decision');
    expect(kindOfRun({ notes: CHAT_RUN_NOTE })).toBe('chat');
    expect(kindOfRun({ notes: `${CHAT_RUN_NOTE} Prompt edited.` })).toBe('chat');
    expect(kindOfRun({ notes: `Copied: ${CHAT_RUN_NOTE}` })).toBe('decision');
  });
});

describe('stable JSON', () => {
  it('gives equal text for equal content whatever the key order', () => {
    expect(stableJson({ b: 1, a: [1, { d: 4, c: 3 }] })).toBe('{"a":[1,{"c":3,"d":4}],"b":1}');
    expect(stableJson({ a: 1, b: 2 })).toBe(stableJson({ b: 2, a: 1 }));
  });

  it('keeps list order, and treats a missing value as null', () => {
    expect(stableJson([3, 1, 2])).not.toBe(stableJson([1, 2, 3]));
    expect(stableJson(undefined)).toBe('null');
    expect(stableJson({ a: undefined, b: 1 })).toBe('{"b":1}');
    expect(stableJson([undefined])).toBe('[null]');
  });

  it('writes plain values as JSON does', () => {
    expect(stableJson('a "quoted" word')).toBe('"a \\"quoted\\" word"');
    expect(stableJson(null)).toBe('null');
    expect(stableJson(false)).toBe('false');
    expect(stableJson(0.5)).toBe('0.5');
  });
});

describe("what decides a task's identity", () => {
  it('ignores how answers are scored and sliced', () => {
    const rescored: EvalTask = {
      ...task,
      targets: [{ kind: 'binary', question: 'fraud', labelColumn: 'is_fraud', positive: false }],
      sliceColumns: ['region'],
      baselineColumn: 'legacy_score',
    };
    expect(taskFingerprint(rescored)).toBe(taskFingerprint(task));
  });

  it('ignores the order of keys, such as one written by another tool', () => {
    const reordered: EvalTask = {
      idColumn: 'order_id',
      questions: { fraud: { instructions: 'Is this order fraudulent?', type: 'noul' } },
      stateFields: [],
      stateTemplate: 'Order {{order_id}} for {{amount}}',
      stateMode: 'template',
      datasetId: task.datasetId,
      sliceColumns: [],
      targets: task.targets,
    };
    expect(taskFingerprint(reordered)).toBe(taskFingerprint(task));
  });

  it('changes with anything that changes what a model is asked', () => {
    const base = taskFingerprint(task);
    expect(taskFingerprint({ ...task, datasetId: 'other' })).not.toBe(base);
    expect(taskFingerprint({ ...task, stateTemplate: 'Order {{order_id}}' })).not.toBe(base);
    expect(taskFingerprint({ ...task, stateMode: 'json', stateFields: ['amount'] })).not.toBe(base);
    expect(taskFingerprint({ ...task, idColumn: 'amount' })).not.toBe(base);
    expect(
      taskFingerprint({
        ...task,
        questions: { fraud: { type: 'noul', instructions: 'Is this a scam?' } },
      }),
    ).not.toBe(base);
  });
});

describe('which saved runs can stand in', () => {
  const chosen = chooseRows(task, dataset(240), 20).records;

  const rowFor = (record: DatasetRecord): SavedRunRow => ({
    id: String(record.order_id),
    record: record as SavedRunRow['record'],
    answers: { fraud: { type: 'noul', probability: 0.5 } },
    latencyMs: 10,
    usage: { inputTokens: 100, outputTokens: 4, totalTokens: 104 },
  });

  const runOf = (id: string, overrides: Partial<SavedRun> = {}): SavedRun =>
    makeSavedRun({ id, label: id, task, rows: chosen.map(rowFor), ...overrides });

  const chatNotes = { notes: CHAT_RUN_NOTE };

  it('lists the runs of the asked kind that have every order', () => {
    const runs = [runOf('decision-a'), runOf('chat-a', chatNotes), runOf('decision-b')];
    const decisions = runOptions(runs, 'decision', task, chosen);
    expect(decisions.map((option) => option.run.id)).toEqual(['decision-a', 'decision-b']);
    expect(
      decisions.every((option) => option.covered === 20 && option.total === 20 && isUsable(option)),
    ).toBe(true);
    const chats = runOptions(runs, 'chat', task, chosen);
    expect(chats.map((option) => option.run.id)).toEqual(['chat-a']);
  });

  it('counts only the orders a run has, and marks a run with fewer as not usable', () => {
    const partial = runOf('partial', { rows: chosen.slice(0, 15).map(rowFor) });
    const [option] = runOptions([partial], 'decision', task, chosen);
    expect(option).toMatchObject({ covered: 15, total: 20 });
    expect(option && isUsable(option)).toBe(false);
  });

  it('counts an order only when its data is the same, not just its id', () => {
    const edited = chosen.map((record, index) =>
      index === 3 ? { ...record, amount: 9999 } : record,
    );
    const [option] = runOptions(
      [runOf('edited', { rows: edited.map(rowFor) })],
      'decision',
      task,
      chosen,
    );
    expect(option).toMatchObject({ covered: 19, total: 20 });
  });

  it("does not mind the key order of an order's data", () => {
    const reordered = chosen.map((record) =>
      rowFor(Object.fromEntries(Object.entries(record).reverse())),
    );
    const [option] = runOptions(
      [runOf('reordered', { rows: reordered })],
      'decision',
      task,
      chosen,
    );
    expect(option && isUsable(option)).toBe(true);
  });

  it('uses the first of an order that a run repeats', () => {
    const first = chosen[0];
    if (!first) throw new Error('There are chosen orders.');
    const repeated = runOf('repeated', {
      rows: [...chosen.map(rowFor), { ...rowFor({ ...first, amount: 1 }) }],
    });
    const [option] = runOptions([repeated], 'decision', task, chosen);
    expect(option).toMatchObject({ covered: 20, total: 20 });
  });

  it('skips runs of another task, even with the same dataset', () => {
    const other: EvalTask = {
      ...task,
      questions: { fraud: { type: 'noul', instructions: 'Is this a scam?' } },
    };
    expect(runOptions([runOf('other-task', { task: other })], 'decision', task, chosen)).toEqual(
      [],
    );
  });

  it('has nothing usable when no order is being compared', () => {
    const [option] = runOptions([runOf('any')], 'decision', task, []);
    expect(option).toMatchObject({ covered: 0, total: 0 });
    expect(option && isUsable(option)).toBe(false);
  });

  it('keeps the order the runs came in', () => {
    const runs = ['c', 'a', 'b'].map((id) => runOf(id));
    expect(runOptions(runs, 'decision', task, chosen).map((option) => option.run.id)).toEqual([
      'c',
      'a',
      'b',
    ]);
  });
});

describe('trimming a saved run to the orders being compared', () => {
  const everything = dataset(60);
  const chosen = everything.slice(0, 20);

  const rowFor = (record: DatasetRecord): SavedRunRow => ({
    id: String(record.order_id),
    record: record as SavedRunRow['record'],
    answers: { fraud: { type: 'noul', probability: 0.5 } },
    latencyMs: 10,
    usage: { inputTokens: 100, outputTokens: 4, totalTokens: 104 },
  });

  it('lists the orders with their ids and data, in the order they are asked', () => {
    const wanted = wantedOrders(task, chosen);
    expect(wanted.map((order) => order.id)).toEqual(
      chosen.map((record) => String(record.order_id)),
    );
    expect(wanted[0]?.key).toBe(stableJson(chosen[0]));
    expect(wantedOrders(task, [])).toEqual([]);
  });

  it("drops the rows of orders that are not being compared, keeping the run's own order", () => {
    const run = makeSavedRun({ id: 'big', task, rows: [...everything].reverse().map(rowFor) });
    const trimmed = restrictToRows(run, wantedOrders(task, chosen));
    expect(trimmed.rows).toHaveLength(20);
    expect(trimmed.rows.map((row) => row.id)).toEqual(
      run.rows
        .filter((row) => chosen.some((record) => record.order_id === row.id))
        .map((row) => row.id),
    );
    expect(trimmed.rows[0]?.id).toBe('o20');
    expect(trimmed).toMatchObject({ id: 'big', label: run.label, mode: run.mode });
    expect(run.rows).toHaveLength(60);
  });

  it('returns the same run when nothing needs dropping', () => {
    const run = makeSavedRun({ id: 'exact', task, rows: chosen.map(rowFor) });
    expect(restrictToRows(run, wantedOrders(task, chosen))).toBe(run);
  });

  it('drops an order whose data differs from the one being compared, and an order it repeats', () => {
    const first = chosen[0];
    if (!first) throw new Error('There are chosen orders.');
    const edited = chosen.map((record, index) =>
      index === 2 ? { ...record, amount: 9999 } : record,
    );
    const run = makeSavedRun({ id: 'edited', task, rows: [...edited.map(rowFor), rowFor(first)] });
    const trimmed = restrictToRows(run, wantedOrders(task, chosen));
    expect(trimmed.rows).toHaveLength(19);
    expect(trimmed.rows.some((row) => row.id === 'o3')).toBe(false);
    expect(trimmed.rows.filter((row) => row.id === 'o1')).toHaveLength(1);
  });

  it('can end up with no rows', () => {
    const run = makeSavedRun({ id: 'other', task, rows: everything.slice(30).map(rowFor) });
    expect(restrictToRows(run, wantedOrders(task, chosen)).rows).toEqual([]);
  });
});
