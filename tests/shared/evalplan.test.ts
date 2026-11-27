import { describe, expect, it } from 'vitest';
import type { DatasetRecord } from '../../shared/dataset';
import { canonicalRequestJson } from '../../shared/decision/wire';
import type { EvalTask } from '../../shared/eval';
import {
  DEFAULT_EVAL_SEED,
  DEFAULT_SAMPLE_SIZE,
  defaultRunConfig,
  planRows,
  sampleCount,
  sampleRecords,
  stateForRecord,
  type PlannedRow,
} from '../../shared/evalplan';
import { RunConfigSchema } from '../../shared/run';

/** `count` orders of which `positives` are fraud, spread evenly through the dataset. */
function orders(count: number, positives: number): DatasetRecord[] {
  const stride = Math.floor(count / positives);
  return Array.from({ length: count }, (_unused, index) => ({
    order_id: `o-${String(index + 1).padStart(3, '0')}`,
    notes: `Order ${index + 1} ships to a new address`,
    value: 100 + index,
    is_fraud: index % stride === 0 && index / stride < positives,
  }));
}

const task: EvalTask = {
  datasetId: 'orders',
  stateMode: 'template',
  stateTemplate: 'Order {{order_id}}: {{notes}}',
  stateFields: [],
  questions: { fraud: { type: 'noul', instructions: 'Is this order fraudulent?' } },
  targets: [{ kind: 'binary', question: 'fraud', labelColumn: 'is_fraud', positive: true }],
  sliceColumns: [],
  idColumn: 'order_id',
};

const requestJson = (row: PlannedRow): string => {
  if (!row.request) throw new Error(`Row ${row.id} has no request.`);
  return canonicalRequestJson(row.request);
};

const fraudCount = (records: readonly DatasetRecord[]): number =>
  records.filter((record) => record.is_fraud === true).length;

describe('defaultRunConfig', () => {
  it('runs small datasets whole and samples larger ones', () => {
    expect(defaultRunConfig(DEFAULT_SAMPLE_SIZE).sampleSize).toBeNull();
    expect(defaultRunConfig(DEFAULT_SAMPLE_SIZE + 1).sampleSize).toBe(DEFAULT_SAMPLE_SIZE);
    expect(defaultRunConfig(240)).toEqual({
      concurrency: 4,
      requestsPerMinute: null,
      sampleSize: 100,
      seed: DEFAULT_EVAL_SEED,
      wallMs: null,
    });
  });

  it('is a valid run config', () => {
    expect(RunConfigSchema.safeParse(defaultRunConfig(240)).success).toBe(true);
    expect(RunConfigSchema.safeParse(defaultRunConfig(12)).success).toBe(true);
  });
});

describe('sampleCount', () => {
  it('is the whole dataset unless a smaller sample is asked for', () => {
    expect(sampleCount(240, null)).toBe(240);
    expect(sampleCount(240, 100)).toBe(100);
    expect(sampleCount(60, 100)).toBe(60);
    expect(sampleCount(240, 0)).toBe(1);
    expect(sampleCount(0, 100)).toBe(0);
  });
});

describe('sampleRecords', () => {
  const records = orders(240, 12);

  it('gives the same sample for the same seed and another for a different seed', () => {
    const first = sampleRecords(records, { sampleSize: 50, seed: 7 });
    expect(sampleRecords(records, { sampleSize: 50, seed: 7 })).toEqual(first);
    expect(first).toHaveLength(50);
    expect(sampleRecords(records, { sampleSize: 50, seed: 8 })).not.toEqual(first);
  });

  it('keeps the dataset order and never repeats a record', () => {
    const sample = sampleRecords(records, { sampleSize: 80, seed: 3, stratifyBy: 'is_fraud' });
    const positions = sample.map((record) => records.indexOf(record));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(new Set(positions).size).toBe(sample.length);
  });

  it('keeps every record when no sample is asked for or the sample is not smaller', () => {
    expect(sampleRecords(records, { sampleSize: null, seed: 1 })).toEqual(records);
    expect(sampleRecords(records, { sampleSize: 240, seed: 1 })).toEqual(records);
    expect(sampleRecords(records, { sampleSize: 5000, seed: 1 })).toEqual(records);
  });

  it('uses the default seed when the seed is null', () => {
    expect(sampleRecords(records, { sampleSize: 30, seed: null })).toEqual(
      sampleRecords(records, { sampleSize: 30, seed: DEFAULT_EVAL_SEED }),
    );
  });

  it('keeps rare positives when stratified', () => {
    const rare = orders(300, 3);
    let missedWithoutStratifying = 0;
    for (let seed = 1; seed <= 25; seed += 1) {
      const stratified = sampleRecords(rare, { sampleSize: 30, seed, stratifyBy: 'is_fraud' });
      expect(stratified).toHaveLength(30);
      expect(fraudCount(stratified)).toBe(1);
      if (fraudCount(sampleRecords(rare, { sampleSize: 30, seed })) === 0)
        missedWithoutStratifying += 1;
    }
    expect(missedWithoutStratifying).toBeGreaterThan(0);
  });

  it('keeps each class in proportion', () => {
    const sample = sampleRecords(orders(200, 40), {
      sampleSize: 50,
      seed: 4,
      stratifyBy: 'is_fraud',
    });
    expect(fraudCount(sample)).toBe(10);
  });

  it('keeps at least one record of every class, also for list and text labels', () => {
    const classes = [
      ...Array.from({ length: 150 }, () => ({ id: 'x', kind: 'ok', flags: [] as string[] })),
      ...Array.from({ length: 40 }, () => ({ id: 'x', kind: 'address', flags: ['new_address'] })),
      ...Array.from({ length: 10 }, () => ({
        id: 'x',
        kind: 'identity',
        flags: ['new_address', 'id_mismatch'],
      })),
    ];
    for (const column of ['kind', 'flags']) {
      const sample = sampleRecords(classes, { sampleSize: 20, seed: 2, stratifyBy: column });
      const counts = new Map<string, number>();
      for (const record of sample)
        counts.set(String(record.kind), (counts.get(String(record.kind)) ?? 0) + 1);
      expect(Object.fromEntries(counts)).toEqual({ ok: 15, address: 4, identity: 1 });
    }
  });

  it('falls back to a plain sample when the column has more values than the sample has records', () => {
    const sample = sampleRecords(records, { sampleSize: 20, seed: 5, stratifyBy: 'order_id' });
    expect(sample).toHaveLength(20);
  });
});

describe('stateForRecord', () => {
  it('renders the template and reports the fields a record lacks', () => {
    expect(stateForRecord(task, { order_id: 'o-1', notes: 'new address' })).toEqual({
      state: 'Order o-1: new address',
      missing: [],
    });
    expect(stateForRecord(task, { order_id: 'o-1' })).toEqual({
      state: 'Order o-1: ',
      missing: ['notes'],
    });
  });

  it('builds a JSON state from the chosen fields, in the chosen order', () => {
    const json: Pick<EvalTask, 'stateMode' | 'stateTemplate' | 'stateFields'> = {
      stateMode: 'json',
      stateTemplate: '',
      stateFields: ['value', 'notes', 'absent'],
    };
    const { state, missing } = stateForRecord(json, { notes: 'late', value: 5, hidden: 'x' });
    expect(Object.keys(state as Record<string, unknown>)).toEqual(['value', 'notes']);
    expect(missing).toEqual(['absent']);
  });
});

describe('planRows', () => {
  const records = orders(240, 12);
  const config = defaultRunConfig(records.length);

  it('plans the same rows and the same requests every time', () => {
    const first = planRows(task, records, config);
    const second = planRows(task, records, config);
    expect(first).toHaveLength(100);
    expect(second.map((row) => row.id)).toEqual(first.map((row) => row.id));
    expect(second.map(requestJson)).toEqual(first.map(requestJson));
  });

  it('sends the rendered state with the task questions', () => {
    const [row] = planRows(task, records, { sampleSize: null, seed: null });
    expect(row?.id).toBe('o-001');
    expect(row?.request).toEqual({
      state: `Order o-001: ${String(records[0]?.notes)}`,
      questions: task.questions,
    });
    expect(row?.problem).toBeUndefined();
  });

  it('keeps the share of the primary target label in the sample', () => {
    const plan = planRows(task, records, config);
    expect(fraudCount(plan.map((row) => row.record))).toBe(5);
  });

  it('runs every record, in dataset order, when no sample is asked for', () => {
    const plan = planRows(task, records, { sampleSize: null, seed: null });
    expect(plan.map((row) => row.record)).toEqual(records);
  });

  it('reports missing template fields without dropping the row', () => {
    const ragged = records.map((record, index) => {
      if (index !== 1) return record;
      const { notes: _notes, ...rest } = record;
      return rest;
    });
    const plan = planRows(task, ragged, { sampleSize: null, seed: null });
    expect(plan).toHaveLength(240);
    expect(plan[1]?.request).toBeNull();
    expect(plan[1]?.problem).toContain('"notes"');
    expect(plan.filter((row) => row.request === null)).toHaveLength(1);
  });

  it('reports a state that renders empty', () => {
    const blank = { ...task, stateTemplate: '{{notes}}' };
    const plan = planRows(blank, [{ order_id: 'o-1', notes: '  ', is_fraud: false }], {
      sampleSize: null,
      seed: null,
    });
    expect(plan[0]?.request).toBeNull();
    expect(plan[0]?.problem).toContain('empty');
  });

  it('sends a JSON state when the task asks for one', () => {
    const json: EvalTask = {
      ...task,
      stateMode: 'json',
      stateTemplate: '',
      stateFields: ['order_id', 'value'],
    };
    const [row] = planRows(json, records, { sampleSize: null, seed: null });
    expect(row?.request?.state).toEqual({ order_id: 'o-001', value: 100 });
  });

  it('numbers rows without an id column and keeps ids unique', () => {
    const noId: EvalTask = { ...task, idColumn: undefined };
    const plan = planRows(noId, records.slice(0, 3), { sampleSize: null, seed: null });
    expect(plan.map((row) => row.id)).toEqual(['row-1', 'row-2', 'row-3']);

    const repeated = planRows(
      task,
      [records[0], records[0], records[0]].filter((record): record is DatasetRecord => !!record),
      {
        sampleSize: null,
        seed: null,
      },
    );
    expect(new Set(repeated.map((row) => row.id)).size).toBe(3);
    expect(repeated[0]?.id).toBe('o-001');
  });
});
