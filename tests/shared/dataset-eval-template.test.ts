import { describe, expect, it } from 'vitest';
import {
  DatasetManifestSchema,
  EvalTaskSchema,
  checkDatasetRecords,
  formatValue,
  parseJsonLines,
  recordToState,
  renderTemplate,
  requestForRecord,
  targetLabel,
  targetQuestions,
  templateFields,
  validateEvalTask,
  type DatasetManifest,
  type DatasetRecord,
  type EvalTask,
} from '@shared/index';

const card = {
  purpose: 'Demonstrate.',
  composition: 'Synthetic.',
  limitations: 'Not real.',
  intendedUse: 'Demos.',
  notIntendedFor: 'Production decisions.',
  labelling: 'Generated together with the record.',
  privacy: 'No personal data.',
};

const manifestInput = {
  id: 'orders-demo',
  title: 'Demo orders',
  description: 'A few synthetic orders.',
  track: 'fraud',
  kind: 'synthetic',
  recordCount: 2,
  generatedBy: 'tests',
  fields: [
    { name: 'order_id', role: 'id', type: 'string', description: 'Order identifier' },
    { name: 'notes', role: 'state', type: 'string', description: 'Free text' },
    { name: 'flags', role: 'state', type: 'string[]', description: 'Red flags' },
    { name: 'is_fraud', role: 'label', type: 'boolean', description: 'Ground truth' },
    { name: 'region', role: 'slice', type: 'string', description: 'Region' },
    { name: 'legacy_score', role: 'baseline', type: 'number', description: 'Current engine score' },
  ],
  idColumn: 'order_id',
  labelColumns: ['is_fraud'],
  sliceColumns: ['region'],
  baselineColumn: 'legacy_score',
  card,
};

const manifest: DatasetManifest = DatasetManifestSchema.parse(manifestInput);

const records: DatasetRecord[] = [
  {
    order_id: 'A1',
    notes: 'Address changed twice',
    flags: ['new_account'],
    is_fraud: true,
    region: 'EU',
    legacy_score: 0.7,
  },
  {
    order_id: 'A2',
    notes: 'Routine reorder',
    flags: [],
    is_fraud: false,
    region: 'US',
    legacy_score: 0.1,
  },
];

const codes = (issues: { code: string }[]): string[] => issues.map((issue) => issue.code);

describe('DatasetManifestSchema', () => {
  it('fills in an empty slice list', () => {
    const { sliceColumns: _slices, ...rest } = manifestInput;
    expect(DatasetManifestSchema.parse(rest).sliceColumns).toEqual([]);
  });

  it.each([
    ['an id with capitals or spaces', { id: 'Orders Demo' }],
    ['a base rate of zero', { suggestedBaseRate: 0 }],
    ['a base rate of one', { suggestedBaseRate: 1 }],
    ['no fields', { fields: [] }],
    ['an unknown key', { surprise: true }],
    ['an unknown track', { track: 'marketing' }],
  ])('rejects %s', (_label, change) => {
    expect(DatasetManifestSchema.safeParse({ ...manifestInput, ...change }).success).toBe(false);
  });

  it('accepts a realistic base rate', () => {
    expect(
      DatasetManifestSchema.safeParse({ ...manifestInput, suggestedBaseRate: 0.02 }).success,
    ).toBe(true);
  });
});

describe('checkDatasetRecords', () => {
  it('is quiet for a consistent dataset', () => {
    expect(checkDatasetRecords(manifest, records)).toEqual([]);
  });

  it('flags manifest columns that are not declared as fields', () => {
    const broken = { ...manifest, labelColumns: ['is_fraud', 'ghost'] };
    expect(checkDatasetRecords(broken, records).map((issue) => [issue.code, issue.path])).toEqual([
      ['dataset.column.undeclared', 'ghost'],
    ]);
  });

  it('flags an empty dataset and a wrong record count', () => {
    expect(codes(checkDatasetRecords(manifest, []))).toEqual(['dataset.empty', 'dataset.count']);
    const issues = checkDatasetRecords({ ...manifest, recordCount: 5 }, records);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: 'dataset.count', severity: 'warning' });
  });

  it('flags missing and duplicate ids', () => {
    const issues = checkDatasetRecords(manifest, [
      { ...records[0]! },
      { ...records[1]!, order_id: 'A1' },
      { ...records[1]!, order_id: '' },
    ]);
    expect(codes(issues)).toEqual(
      expect.arrayContaining(['dataset.id.duplicate', 'dataset.id.missing', 'dataset.count']),
    );
  });

  it('warns about missing and undeclared fields without failing the dataset', () => {
    const { region: _region, ...withoutRegion } = records[0]!;
    const issues = checkDatasetRecords(manifest, [withoutRegion, { ...records[1]!, extra: 1 }]);
    expect(issues.map((issue) => [issue.severity, issue.code, issue.path])).toEqual([
      ['warning', 'dataset.field.missing', 'records[0].region'],
      ['warning', 'dataset.field.undeclared', 'records[1].extra'],
    ]);
  });

  it('stops reporting after 40 issues', () => {
    const many = Array.from({ length: 100 }, (_, index) => ({ order_id: `X${index}` }));
    expect(checkDatasetRecords({ ...manifest, recordCount: 100 }, many)).toHaveLength(40);
  });
});

describe('parseJsonLines', () => {
  it('reads one object per line and skips blank lines, including CRLF endings', () => {
    const { records: parsed, issues } = parseJsonLines('{"a":1}\r\n\r\n{"a":2}\n');
    expect(parsed).toEqual([{ a: 1 }, { a: 2 }]);
    expect(issues).toEqual([]);
  });

  it('reports the line that failed, counting blank lines', () => {
    const { records: parsed, issues } = parseJsonLines('{"a":1}\n\n{"a":\n[1]\n7');
    expect(parsed).toEqual([{ a: 1 }]);
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['jsonl.syntax', 'line 3'],
      ['jsonl.not_object', 'line 4'],
      ['jsonl.not_object', 'line 5'],
    ]);
  });
});

describe('templates', () => {
  it('lists the fields a template uses, once each', () => {
    expect(templateFields('{{a}} then {{ b }} then {{a}} and {{customer.name}}')).toEqual([
      'a',
      'b',
      'customer.name',
    ]);
    expect(templateFields('no placeholders')).toEqual([]);
  });

  it('formats values for a prompt', () => {
    expect(formatValue(null)).toBe('n/a');
    expect(formatValue(undefined)).toBe('n/a');
    expect(formatValue([])).toBe('none');
    expect(formatValue(['a', 'b'])).toBe('a, b');
    expect(formatValue(true)).toBe('true');
    expect(formatValue(0)).toBe('0');
  });

  it('renders a record and lists the fields it does not have', () => {
    const { text, missing } = renderTemplate(
      'Order {{order_id}}: {{notes}} [{{flags}}] {{nope}} {{nope}}',
      records[0]!,
    );
    expect(text).toBe('Order A1: Address changed twice [new_account]  ');
    expect(missing).toEqual(['nope']);
  });

  it('builds a text state in template mode', () => {
    const { state, missing } = recordToState(
      { stateMode: 'template', stateTemplate: '{{order_id}}/{{notes}}', stateFields: [] },
      records[1]!,
    );
    expect(state).toBe('A2/Routine reorder');
    expect(missing).toEqual([]);
  });

  it('builds an object state from the chosen fields in json mode', () => {
    const { state, missing } = recordToState(
      { stateMode: 'json', stateTemplate: '', stateFields: ['notes', 'flags', 'ghost'] },
      records[0]!,
    );
    expect(state).toEqual({ notes: 'Address changed twice', flags: ['new_account'] });
    expect(missing).toEqual(['ghost']);
  });
});

describe('validateEvalTask', () => {
  const task: EvalTask = EvalTaskSchema.parse({
    datasetId: 'orders-demo',
    stateMode: 'template',
    stateTemplate: 'Order {{order_id}}: {{notes}}',
    questions: {
      fraud: { type: 'noul', instructions: 'Is this order fraudulent?' },
      lane: {
        type: 'choice',
        instructions: 'Which lane?',
        criteria: { fast: null, review: null, cannot_tell: null },
      },
      severity: { type: 'score', criteria: ['Low', 'Medium', 'High'] },
    },
    targets: [{ kind: 'binary', question: 'fraud', labelColumn: 'is_fraud', positive: true }],
    sliceColumns: ['region'],
    baselineColumn: 'legacy_score',
    idColumn: 'order_id',
  });

  const withTargets = (...targets: EvalTask['targets']): EvalTask => ({ ...task, targets });

  it('accepts a consistent task, with and without the dataset to check columns against', () => {
    expect(validateEvalTask(task, manifest)).toEqual([]);
    expect(validateEvalTask(task)).toEqual([]);
  });

  it('requires questions and a state definition', () => {
    expect(codes(validateEvalTask({ ...task, questions: {} }))).toEqual(
      expect.arrayContaining(['eval.questions.empty', 'eval.target.question_missing']),
    );
    expect(codes(validateEvalTask({ ...task, stateTemplate: '  ' }))).toEqual([
      'eval.state.template_empty',
    ]);
    expect(codes(validateEvalTask({ ...task, stateMode: 'json', stateFields: [] }))).toEqual([
      'eval.state.fields_empty',
    ]);
  });

  it('requires targets to point at existing questions', () => {
    const issues = validateEvalTask(
      withTargets({ kind: 'binary', question: 'ghost', labelColumn: 'is_fraud', positive: true }),
    );
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['eval.target.question_missing', 'targets[0]'],
    ]);
  });

  it('requires the question type each target kind needs', () => {
    expect(
      codes(
        validateEvalTask(withTargets({ kind: 'multiclass', question: 'fraud', labelColumn: 'x' })),
      ),
    ).toEqual(['eval.target.question_type']);
    expect(
      codes(validateEvalTask(withTargets({ kind: 'ordinal', question: 'lane', labelColumn: 'x' }))),
    ).toEqual(['eval.target.question_type']);
    expect(
      codes(
        validateEvalTask(
          withTargets({
            kind: 'multilabel',
            labelColumn: 'x',
            labels: [{ question: 'lane', label: 'a' }],
          }),
        ),
      ),
    ).toEqual(['eval.target.question_type']);
    expect(
      validateEvalTask(withTargets({ kind: 'multiclass', question: 'lane', labelColumn: 'x' })),
    ).toEqual([]);
    expect(
      validateEvalTask(withTargets({ kind: 'ordinal', question: 'severity', labelColumn: 'x' })),
    ).toEqual([]);
    expect(
      validateEvalTask(
        withTargets({
          kind: 'multilabel',
          labelColumn: 'x',
          labels: [{ question: 'fraud', label: 'a' }],
        }),
      ),
    ).toEqual([]);
  });

  it('needs a valid positive option when a binary target uses a choice question', () => {
    const base = {
      kind: 'binary',
      question: 'lane',
      labelColumn: 'is_fraud',
      positive: true,
    } as const;
    expect(codes(validateEvalTask(withTargets(base)))).toEqual(['eval.target.positive_option']);
    expect(codes(validateEvalTask(withTargets({ ...base, positiveOption: 'ghost' })))).toEqual([
      'eval.target.positive_option',
    ]);
    expect(validateEvalTask(withTargets({ ...base, positiveOption: 'review' }))).toEqual([]);
  });

  it('warns when a positive option is given for a question that has no options', () => {
    const issues = validateEvalTask(
      withTargets({
        kind: 'binary',
        question: 'fraud',
        positiveOption: 'x',
        labelColumn: 'is_fraud',
        positive: true,
      }),
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      code: 'eval.target.positive_option_ignored',
      severity: 'warning',
    });
  });

  it('warns when the abstention option is not one of the options', () => {
    const issues = validateEvalTask(
      withTargets({ kind: 'multiclass', question: 'lane', labelColumn: 'x', abstain: 'unsure' }),
    );
    expect(issues[0]).toMatchObject({ code: 'eval.target.abstain', severity: 'warning' });
  });

  it('checks every column against the dataset', () => {
    const broken: EvalTask = {
      ...task,
      stateTemplate: 'Order {{order_id}}: {{missing_one}}',
      stateFields: ['missing_two'],
      sliceColumns: ['missing_three'],
      baselineColumn: 'missing_four',
      idColumn: 'missing_five',
      targets: [{ kind: 'binary', question: 'fraud', labelColumn: 'missing_six', positive: true }],
    };
    const issues = validateEvalTask(broken, manifest);
    expect(issues.every((issue) => issue.code === 'eval.column.missing')).toBe(true);
    expect(issues.map((issue) => issue.path).sort()).toEqual([
      'baselineColumn',
      'idColumn',
      'sliceColumns[0]',
      'stateFields[0]',
      'stateTemplate',
      'targets[0].labelColumn',
    ]);
  });
});

describe('eval helpers', () => {
  it('lists the questions a target depends on', () => {
    expect(
      targetQuestions({ kind: 'binary', question: 'a', labelColumn: 'x', positive: 1 }),
    ).toEqual(['a']);
    expect(
      targetQuestions({
        kind: 'multilabel',
        labelColumn: 'x',
        labels: [
          { question: 'p', label: 'P' },
          { question: 'q', label: 'Q' },
        ],
      }),
    ).toEqual(['p', 'q']);
  });

  it('names a target after its custom name, its question or its label column', () => {
    expect(
      targetLabel({ kind: 'binary', name: 'Fraud', question: 'a', labelColumn: 'x', positive: 1 }),
    ).toBe('Fraud');
    expect(targetLabel({ kind: 'ordinal', question: 'severity', labelColumn: 'x' })).toBe(
      'severity',
    );
    expect(
      targetLabel({
        kind: 'multilabel',
        labelColumn: 'flags',
        labels: [{ question: 'p', label: 'P' }],
      }),
    ).toBe('flags');
  });

  it('builds the request for one record', () => {
    const questions = { q: { type: 'noul' as const, instructions: 'Ok?' } };
    expect(requestForRecord({ questions }, 'state')).toEqual({ state: 'state', questions });
  });

  it('rejects a task with no targets', () => {
    expect(
      EvalTaskSchema.safeParse({ datasetId: 'd', stateMode: 'json', questions: {}, targets: [] })
        .success,
    ).toBe(false);
  });
});
