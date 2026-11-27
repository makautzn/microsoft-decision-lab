import { describe, expect, it } from 'vitest';
import {
  DatasetManifestSchema,
  type DatasetRecord,
  type EvalTarget,
  type EvalTask,
  type Question,
  type ValidationIssue,
} from '../../shared/index';
import {
  TARGET_KINDS,
  blankTarget,
  buildEvalTask,
  checkEvalTask,
  compatibleQuestions,
  defaultStateFields,
  defaultTemplate,
  describeLabelColumns,
  guessPositive,
  inputColumns,
  insertPlaceholder,
  nextLabelPair,
  positiveChoices,
  retargetColumn,
  retargetQuestion,
  stateColumnsOf,
  suggestTargets,
  type LabelColumn,
} from '../../web/src/eval/taskBuilder';
import claimsJson from '../../datasets/damage-claims.manifest.json';
import flagsJson from '../../datasets/red-flag-multilabel.manifest.json';
import invoicesJson from '../../datasets/invoice-bol-consistency.manifest.json';
import ordersJson from '../../datasets/logistics-orders-at-booking.manifest.json';

const orders = DatasetManifestSchema.parse(ordersJson);
const claims = DatasetManifestSchema.parse(claimsJson);
const invoices = DatasetManifestSchema.parse(invoicesJson);
const flags = DatasetManifestSchema.parse(flagsJson);

const yesNo = (instructions = 'Is it fraud?'): Question => ({ type: 'noul', instructions });
const choice = (...options: string[]): Question => ({
  type: 'choice',
  instructions: 'Pick one.',
  criteria: Object.fromEntries(options.map((option) => [option, `Use ${option}.`])),
});
const levels = (count: number): Question => ({
  type: 'score',
  instructions: 'How strong is it?',
  criteria: Array.from({ length: count }, (_, index) => `Level ${index}`),
});

const orderRecords: DatasetRecord[] = [
  {
    order_id: 'o1',
    shipper_type: 'retailer',
    declared_value_usd: 120,
    is_fraud: false,
    fraud_type: 'none',
    risk_level: 0,
    recommended_action: 'approve',
  },
  {
    order_id: 'o2',
    shipper_type: 'retailer',
    declared_value_usd: 90,
    is_fraud: false,
    fraud_type: 'none',
    risk_level: 1,
    recommended_action: 'approve',
  },
  {
    order_id: 'o3',
    shipper_type: 'broker',
    declared_value_usd: 4000,
    is_fraud: true,
    fraud_type: 'identity_theft',
    risk_level: 3,
    recommended_action: 'reject',
  },
  {
    order_id: 'o4',
    shipper_type: 'broker',
    declared_value_usd: 2500,
    is_fraud: true,
    fraud_type: 'double_brokering',
    risk_level: 2,
    recommended_action: 'review',
  },
  {
    order_id: 'o5',
    shipper_type: 'retailer',
    declared_value_usd: 300,
    is_fraud: false,
    fraud_type: 'none',
    risk_level: 1,
    recommended_action: 'review',
  },
];

const flagRecords: DatasetRecord[] = [
  {
    case_id: 'c1',
    case_summary: 'a',
    flags_present: ['address_mismatch', 'high_value'],
    is_fraud: true,
  },
  { case_id: 'c2', case_summary: 'b', flags_present: ['high_value'], is_fraud: false },
  { case_id: 'c3', case_summary: 'c', flags_present: [], is_fraud: false },
  {
    case_id: 'c4',
    case_summary: 'd',
    flags_present: ['new_account', 'address_mismatch'],
    is_fraud: true,
  },
];

const codesOf = (issues: readonly ValidationIssue[]): string[] => issues.map((issue) => issue.code);
const kindsOf = (column: LabelColumn): string[] => TARGET_KINDS.filter((kind) => column[kind]);

function orderTask(overrides: Partial<EvalTask> = {}): EvalTask {
  return {
    datasetId: orders.id,
    stateMode: 'template',
    stateTemplate: 'Shipper {{shipper_type}} declared {{declared_value_usd}} USD',
    stateFields: [],
    questions: { fraud_risk: yesNo() },
    targets: [{ kind: 'binary', question: 'fraud_risk', labelColumn: 'is_fraud', positive: true }],
    sliceColumns: ['segment'],
    idColumn: 'order_id',
    ...overrides,
  };
}

describe('the columns the model may read', () => {
  it('are the state columns and the id, and never a label, slice, baseline or meta column', () => {
    const columns = inputColumns(orders);
    const roles = new Map(orders.fields.map((field) => [field.name, field.role] as const));
    expect(columns).toContain('shipper_type');
    expect(columns.at(-1)).toBe('order_id');
    for (const column of columns) expect(['state', 'id']).toContain(roles.get(column));
    for (const hidden of ['is_fraud', 'risk_level', 'segment', 'legacy_score', 'archetype'])
      expect(columns).not.toContain(hidden);
  });

  it('start a JSON state with the state columns only, without the id', () => {
    const fields = defaultStateFields(orders);
    expect(fields).not.toContain('order_id');
    expect(fields).toEqual(inputColumns(orders).slice(0, -1));
  });

  it('make a template with one line per column', () => {
    expect(defaultTemplate(['declared_value_usd', 'shipperType', 'notes'])).toBe(
      'Declared value usd: {{declared_value_usd}}\nShipper type: {{shipperType}}\nNotes: {{notes}}',
    );
  });

  it('read from the template placeholders or from the chosen fields', () => {
    expect(
      stateColumnsOf({
        stateMode: 'template',
        stateTemplate: '{{a}} and {{ b }} and {{a}}',
        stateFields: ['z'],
      }),
    ).toEqual(['a', 'b']);
    expect(
      stateColumnsOf({ stateMode: 'json', stateTemplate: '{{a}}', stateFields: ['x', 'y'] }),
    ).toEqual(['x', 'y']);
  });
});

describe('insertPlaceholder', () => {
  it('appends at the end when there is no selection', () => {
    const result = insertPlaceholder('Value: ', 'declared_value_usd');
    expect(result.text).toBe('Value: {{declared_value_usd}}');
    expect(result.caret).toBe(result.text.length);
  });

  it('replaces the selected text and puts the caret after the placeholder', () => {
    expect(insertPlaceholder('Hello world', 'city', { start: 6, end: 11 })).toEqual({
      text: 'Hello {{city}}',
      caret: 14,
    });
    expect(insertPlaceholder('Hello world', 'city', { start: 5, end: 5 })).toEqual({
      text: 'Hello{{city}} world',
      caret: 13,
    });
  });

  it('keeps a selection inside the text', () => {
    expect(insertPlaceholder('abc', 'x', { start: -4, end: 99 })).toEqual({
      text: '{{x}}',
      caret: 5,
    });
    expect(insertPlaceholder('abc', 'x', { start: 2, end: 1 })).toEqual({
      text: 'ab{{x}}c',
      caret: 7,
    });
  });
});

describe('buildEvalTask', () => {
  const questions = { fraud_risk: yesNo() };
  const targets: EvalTarget[] = [
    { kind: 'binary', question: 'fraud_risk', labelColumn: 'is_fraud', positive: true },
  ];
  const inputs = {
    manifest: orders,
    stateMode: 'template' as const,
    stateTemplate: 'Declared {{declared_value_usd}}',
    stateFields: ['shipper_type'],
    questions,
    targets,
    sliceColumns: ['segment'],
    baselineColumn: 'legacy_score',
  };

  it('keeps only the setting of the active state mode, so the other mode never changes a request', () => {
    const template = buildEvalTask(inputs);
    expect(template).toMatchObject({
      stateMode: 'template',
      stateTemplate: 'Declared {{declared_value_usd}}',
      stateFields: [],
    });
    const json = buildEvalTask({ ...inputs, stateMode: 'json' });
    expect(json).toMatchObject({
      stateMode: 'json',
      stateTemplate: '',
      stateFields: ['shipper_type'],
    });
  });

  it('names the dataset and its id column, and passes the question objects through', () => {
    const task = buildEvalTask(inputs);
    expect(task).toMatchObject({
      datasetId: orders.id,
      idColumn: 'order_id',
      sliceColumns: ['segment'],
      baselineColumn: 'legacy_score',
    });
    expect(task.questions.fraud_risk).toBe(questions.fraud_risk);
    expect(task.targets).toEqual(targets);
  });

  it('leaves the baseline out when there is none', () => {
    expect('baselineColumn' in buildEvalTask({ ...inputs, baselineColumn: null })).toBe(false);
  });
});

describe('checkEvalTask', () => {
  it('is quiet about a sound task', () => {
    expect(checkEvalTask(orderTask(), orders)).toEqual([]);
    expect(checkEvalTask(orderTask(), orders, orderRecords)).toEqual([]);
  });

  it('allows the id column in the state', () => {
    expect(
      checkEvalTask(orderTask({ stateTemplate: 'Order {{order_id}}: {{shipper_type}}' }), orders),
    ).toEqual([]);
  });

  it('stops when there is no target or no question', () => {
    expect(codesOf(checkEvalTask(orderTask({ targets: [] }), orders))).toContain(
      'eval.targets.empty',
    );
    expect(codesOf(checkEvalTask(orderTask({ questions: {}, targets: [] }), orders))).toContain(
      'eval.questions.empty',
    );
  });

  it('stops a state that shows the label, the baseline, a slice or a meta column', () => {
    const leak = (template: string): string[] =>
      codesOf(checkEvalTask(orderTask({ stateTemplate: template }), orders));
    expect(leak('{{is_fraud}}')).toContain('eval.state.label_leak');
    expect(leak('{{risk_level}}')).toContain('eval.state.label_leak');
    expect(leak('{{legacy_score}}')).toContain('eval.state.baseline_input');
    expect(leak('{{segment}}')).toContain('eval.state.slice_input');
    expect(leak('{{archetype}}')).toContain('eval.state.meta_input');
  });

  it('treats a column the targets are scored against as a label, even when the dataset calls it state', () => {
    const task = orderTask({
      stateTemplate: 'Declared {{declared_value_usd}}',
      targets: [{ kind: 'ordinal', question: 'level', labelColumn: 'declared_value_usd' }],
      questions: { level: levels(4) },
    });
    expect(codesOf(checkEvalTask(task, orders))).toContain('eval.state.label_leak');
  });

  it('applies the same rules to a JSON state, and points at the chosen fields', () => {
    const issues = checkEvalTask(
      orderTask({
        stateMode: 'json',
        stateTemplate: '',
        stateFields: ['shipper_type', 'is_fraud'],
      }),
      orders,
    );
    const leak = issues.find((issue) => issue.code === 'eval.state.label_leak');
    expect(leak?.path).toBe('stateFields');
    expect(leak?.severity).toBe('error');
    expect(leak?.message).toContain('"is_fraud"');
  });

  it('reports a column the dataset does not have once, and does not call it a leak', () => {
    const issues = checkEvalTask(orderTask({ stateTemplate: 'Value {{nope}}' }), orders);
    expect(codesOf(issues)).toEqual(['eval.column.missing']);
    expect(issues[0]?.path).toBe('stateTemplate');
  });

  it('warns about a template that never reads a column', () => {
    const issues = checkEvalTask(orderTask({ stateTemplate: 'Same text every time.' }), orders);
    expect(issues.map((issue) => [issue.code, issue.severity])).toEqual([
      ['eval.state.no_fields', 'warning'],
    ]);
  });

  it('adds a way to fix the problems of validateEvalTask', () => {
    const issues = checkEvalTask(
      orderTask({
        targets: [{ kind: 'binary', question: 'gone', labelColumn: 'is_fraud', positive: true }],
      }),
      orders,
    );
    const missing = issues.find((issue) => issue.code === 'eval.target.question_missing');
    expect(missing?.fix).toMatch(/Choose one of the current questions/);
  });

  it('lists errors before warnings', () => {
    const issues = checkEvalTask(
      orderTask({ stateTemplate: 'No placeholders. {{is_fraud}}' }),
      orders,
    );
    const severities = issues.map((issue) => issue.severity);
    expect(severities).toEqual(
      [...severities].sort((a, b) => (a === b ? 0 : a === 'error' ? -1 : 1)),
    );
  });

  describe('against the records', () => {
    it('stops when no record is positive', () => {
      const task = orderTask({
        targets: [
          {
            kind: 'binary',
            question: 'fraud_risk',
            labelColumn: 'is_fraud',
            positive: 'smuggling',
          },
        ],
      });
      const issue = checkEvalTask(task, orders, orderRecords).find(
        (candidate) => candidate.code === 'eval.target.positive_absent',
      );
      expect(issue?.severity).toBe('error');
      expect(issue?.path).toBe('targets[0]');
      expect(codesOf(checkEvalTask(task, orders))).not.toContain('eval.target.positive_absent');
    });

    it('warns when every record is positive', () => {
      const everyone = orderRecords.map((record) => ({ ...record, is_fraud: true }));
      const issue = checkEvalTask(orderTask(), orders, everyone).find(
        (candidate) => candidate.code === 'eval.target.positive_all',
      );
      expect(issue?.severity).toBe('warning');
    });

    it('warns about labels a choice question has no option for', () => {
      const task = orderTask({
        questions: { action: choice('approve', 'review') },
        targets: [{ kind: 'multiclass', question: 'action', labelColumn: 'recommended_action' }],
      });
      const issue = checkEvalTask(task, orders, orderRecords).find(
        (candidate) => candidate.code === 'eval.target.class_unknown',
      );
      expect(issue?.severity).toBe('warning');
      expect(issue?.message).toContain('"reject"');
      expect(issue?.message).not.toContain('"approve"');
    });

    it('compares labels with options without regard to case', () => {
      const task = orderTask({
        questions: { action: choice('Approve', 'REVIEW', 'Reject') },
        targets: [{ kind: 'multiclass', question: 'action', labelColumn: 'recommended_action' }],
      });
      expect(codesOf(checkEvalTask(task, orders, orderRecords))).toEqual([]);
    });

    it('warns when levels run past the score question, and when the column is not levels at all', () => {
      const ordinal = (count: number, labelColumn: string): EvalTask =>
        orderTask({
          questions: { level: levels(count) },
          targets: [{ kind: 'ordinal', question: 'level', labelColumn }],
        });
      expect(codesOf(checkEvalTask(ordinal(4, 'risk_level'), orders, orderRecords))).toEqual([]);
      const range = checkEvalTask(ordinal(3, 'risk_level'), orders, orderRecords).find(
        (issue) => issue.code === 'eval.target.ordinal_range',
      );
      expect(range?.message).toContain('3 levels, numbered 0 to 2');
      expect(codesOf(checkEvalTask(ordinal(4, 'fraud_type'), orders, orderRecords))).toContain(
        'eval.target.ordinal_values',
      );
    });

    it('checks the labels of a multilabel target against the list column', () => {
      const task: EvalTask = {
        datasetId: flags.id,
        stateMode: 'template',
        stateTemplate: '{{case_summary}}',
        stateFields: [],
        questions: { address_mismatch: yesNo(), typo_label: yesNo() },
        targets: [
          {
            kind: 'multilabel',
            labelColumn: 'flags_present',
            labels: [
              { question: 'address_mismatch', label: 'address_mismatch' },
              { question: 'typo_label', label: 'typo_label' },
            ],
          },
        ],
        sliceColumns: [],
        idColumn: 'case_id',
      };
      expect(checkEvalTask(task, flags)).toEqual([]);
      const issue = checkEvalTask(task, flags, flagRecords).find(
        (candidate) => candidate.code === 'eval.target.label_absent',
      );
      expect(issue?.severity).toBe('warning');
      expect(issue?.message).toContain('"typo_label"');
      expect(issue?.message).not.toContain('"address_mismatch"');

      const empty = checkEvalTask(
        { ...task, targets: [{ kind: 'multilabel', labelColumn: 'flags_present', labels: [] }] },
        flags,
      );
      expect(codesOf(empty)).toContain('eval.target.labels_empty');
    });
  });
});

describe('describeLabelColumns', () => {
  it('judges a column by its declared type when there are no records', () => {
    expect(describeLabelColumns(orders).map((column) => [column.name, kindsOf(column)])).toEqual([
      ['is_fraud', ['binary']],
      ['fraud_type', ['multiclass']],
      ['risk_level', ['ordinal']],
      ['recommended_action', ['multiclass']],
    ]);
    expect(describeLabelColumns(flags).map((column) => [column.name, kindsOf(column)])).toEqual([
      ['flags_present', ['multilabel']],
      ['is_fraud', ['binary']],
    ]);
  });

  it('lists the values most common first, and reads what the values allow', () => {
    const [isFraud, fraudType, riskLevel, action] = describeLabelColumns(orders, orderRecords);
    expect(fraudType?.values).toEqual(['none', 'double_brokering', 'identity_theft']);
    expect(riskLevel?.values).toEqual(['1', '0', '2', '3']);
    expect(action?.values).toEqual(['approve', 'review', 'reject']);
    expect(
      [isFraud, fraudType, riskLevel, action].map((column) => (column ? kindsOf(column) : [])),
    ).toEqual([['binary'], ['multiclass'], ['ordinal'], ['multiclass']]);
  });

  it('lets a column of two words serve as yes or no, and a column of 0 and 1 as well', () => {
    const records = [
      {
        order_id: 'a',
        is_fraud: false,
        fraud_type: 'none',
        risk_level: 0,
        recommended_action: 'ok',
      },
      {
        order_id: 'b',
        is_fraud: true,
        fraud_type: 'fraud',
        risk_level: 1,
        recommended_action: 'ok',
      },
    ];
    const columns = describeLabelColumns(orders, records);
    expect(columns.find((column) => column.name === 'fraud_type')).toMatchObject({
      binary: true,
      multiclass: true,
    });
    expect(columns.find((column) => column.name === 'risk_level')).toMatchObject({
      binary: true,
      ordinal: false,
    });
  });
});

describe('the positive value of a binary target', () => {
  const column = (overrides: Partial<LabelColumn>): LabelColumn => ({
    name: 'verdict',
    type: 'string',
    values: [],
    binary: true,
    multiclass: false,
    ordinal: false,
    multilabel: false,
    ...overrides,
  });

  it('is true for a boolean column and 1 for a column of numbers', () => {
    expect(guessPositive(column({ type: 'boolean' }))).toBe(true);
    expect(guessPositive(column({ type: 'number' }))).toBe(1);
  });

  it('is the word that sounds positive, or else the rarer of two values', () => {
    expect(guessPositive(column({ values: ['ok', 'Fraud'] }))).toBe('Fraud');
    expect(guessPositive(column({ values: ['approved', 'declined'] }))).toBe('declined');
    expect(guessPositive(column({ values: ['a', 'b', 'c'] }))).toBeNull();
    expect(guessPositive(column({ type: 'boolean', binary: false }))).toBeNull();
  });

  it('can be picked from the values the column holds', () => {
    expect(positiveChoices(column({ type: 'boolean' }))).toEqual([true, false]);
    expect(positiveChoices(column({ type: 'number', values: ['3', '0', '12'] }))).toEqual([
      0, 3, 12,
    ]);
    expect(positiveChoices(column({ values: ['x', 'y'] }))).toEqual(['x', 'y']);
    expect(positiveChoices(undefined)).toEqual([]);
  });
});

describe('suggestTargets', () => {
  it('pairs a risk question with is_fraud and an action question with recommended_action', () => {
    const questions = { fraud_risk: yesNo(), booking_action: choice('approve', 'review', 'hold') };
    expect(suggestTargets(orders, questions)).toEqual([
      { kind: 'binary', question: 'fraud_risk', labelColumn: 'is_fraud', positive: true },
      { kind: 'multiclass', question: 'booking_action', labelColumn: 'recommended_action' },
    ]);
    expect(suggestTargets(orders, questions, orderRecords)).toEqual(
      suggestTargets(orders, questions),
    );
  });

  it('gives a choice question its "cannot tell" option as the abstain option', () => {
    expect(
      suggestTargets(orders, { fraud_type: choice('none', 'identity_theft', 'cannot_tell') }),
    ).toEqual([
      {
        kind: 'multiclass',
        question: 'fraud_type',
        labelColumn: 'fraud_type',
        abstain: 'cannot_tell',
      },
    ]);
  });

  it('pairs a score question with the one column of levels, whatever it is called', () => {
    const questions = { investigation_priority: levels(4) };
    const expected = [
      { kind: 'ordinal', question: 'investigation_priority', labelColumn: 'risk_level' },
    ];
    expect(suggestTargets(orders, questions)).toEqual(expected);
    expect(suggestTargets(orders, questions, orderRecords)).toEqual(expected);
  });

  it('finds a yes/no, a score and a choice question on the damage claims', () => {
    const questions = {
      claim_lane: choice('pay', 'investigate', 'deny'),
      evidence_supports_claim: yesNo('Does the evidence support the claim?'),
      evidence_strength: levels(4),
    };
    expect(suggestTargets(claims, questions)).toEqual([
      { kind: 'ordinal', question: 'evidence_strength', labelColumn: 'evidence_level' },
      {
        kind: 'binary',
        question: 'evidence_supports_claim',
        labelColumn: 'evidence_supports_claim',
        positive: true,
      },
      { kind: 'multiclass', question: 'claim_lane', labelColumn: 'claim_lane' },
    ]);
  });

  it('gives the one question left to the one column left of its kind', () => {
    const questions = {
      has_discrepancy: yesNo(),
      issue_type: choice('none', 'amount_mismatch', 'cannot_tell'),
      payment_diversion_risk: yesNo(),
    };
    expect(suggestTargets(invoices, questions)).toEqual([
      {
        kind: 'binary',
        question: 'has_discrepancy',
        labelColumn: 'has_discrepancy',
        positive: true,
      },
      {
        kind: 'multiclass',
        question: 'issue_type',
        labelColumn: 'issue_type',
        abstain: 'cannot_tell',
      },
      {
        kind: 'binary',
        question: 'payment_diversion_risk',
        labelColumn: 'is_fraud',
        positive: true,
      },
    ]);
  });

  it('turns a choice question into a binary target with a positive option when its name says so', () => {
    expect(suggestTargets(orders, { fraud_decision: choice('fraud', 'legit') })).toEqual([
      {
        kind: 'binary',
        question: 'fraud_decision',
        labelColumn: 'is_fraud',
        positive: true,
        positiveOption: 'fraud',
      },
    ]);
  });

  it('gathers yes/no questions named after the items of a list column into one multilabel target', () => {
    const questions = { address_mismatch: yesNo(), high_value: yesNo(), new_account: yesNo() };
    expect(suggestTargets(flags, questions, flagRecords)).toEqual([
      {
        kind: 'multilabel',
        labelColumn: 'flags_present',
        labels: [
          { question: 'address_mismatch', label: 'address_mismatch' },
          { question: 'high_value', label: 'high_value' },
          { question: 'new_account', label: 'new_account' },
        ],
      },
    ]);
  });

  it('uses the question names as the labels when the list column is not known from records', () => {
    const questions = { address_mismatch: yesNo(), high_value: yesNo() };
    expect(suggestTargets(flags, questions)).toEqual([
      {
        kind: 'multilabel',
        labelColumn: 'flags_present',
        labels: [
          { question: 'address_mismatch', label: 'address_mismatch' },
          { question: 'high_value', label: 'high_value' },
        ],
      },
    ]);
  });

  it('uses a question once and a column once', () => {
    const targets = suggestTargets(orders, { fraud_risk: yesNo(), fraud_check: yesNo() });
    expect(targets).toEqual([
      { kind: 'binary', question: 'fraud_risk', labelColumn: 'is_fraud', positive: true },
    ]);
  });

  it('does not guess between several questions that could fit the same column', () => {
    expect(suggestTargets(orders, { first: yesNo(), second: yesNo() })).toEqual([]);
  });

  it('suggests nothing without questions', () => {
    expect(suggestTargets(orders, {})).toEqual([]);
  });

  it('gives a set of targets that passes the checks', () => {
    const questions = {
      fraud_risk: yesNo(),
      booking_action: choice('approve', 'review', 'reject'),
    };
    const targets = suggestTargets(orders, questions, orderRecords);
    const task = buildEvalTask({
      manifest: orders,
      stateMode: 'template',
      stateTemplate: 'Shipper {{shipper_type}}',
      stateFields: [],
      questions,
      targets,
      sliceColumns: [],
      baselineColumn: null,
    });
    expect(checkEvalTask(task, orders, orderRecords)).toEqual([]);
  });
});

describe('blankTarget', () => {
  const columns = describeLabelColumns(orders);
  const questions = { fraud: yesNo(), action: choice('approve', 'review'), level: levels(3) };

  it('lists the questions each kind can use', () => {
    expect(compatibleQuestions('binary', questions)).toEqual(['fraud', 'action', 'level']);
    expect(compatibleQuestions('multiclass', questions)).toEqual(['action']);
    expect(compatibleQuestions('ordinal', questions)).toEqual(['level']);
    expect(compatibleQuestions('multilabel', questions)).toEqual(['fraud']);
  });

  it('starts from the first question and label column that fit', () => {
    expect(blankTarget('binary', questions, columns)).toEqual({
      kind: 'binary',
      question: 'fraud',
      labelColumn: 'is_fraud',
      positive: true,
    });
    expect(blankTarget('multiclass', questions, columns)).toEqual({
      kind: 'multiclass',
      question: 'action',
      labelColumn: 'fraud_type',
    });
    expect(blankTarget('ordinal', questions, columns)).toEqual({
      kind: 'ordinal',
      question: 'level',
      labelColumn: 'risk_level',
    });
  });

  it('prefers a question and a column that no other target uses', () => {
    const first = blankTarget('binary', questions, columns);
    const second = blankTarget('binary', questions, columns, first ? [first] : []);
    expect(second).toMatchObject({ kind: 'binary', question: 'action', positiveOption: 'approve' });
  });

  it('is null when no question can serve the kind', () => {
    expect(blankTarget('ordinal', { fraud: yesNo() }, columns)).toBeNull();
    expect(blankTarget('multiclass', { fraud: yesNo() }, columns)).toBeNull();
    expect(blankTarget('binary', {}, columns)).toBeNull();
    expect(blankTarget('binary', questions, [])).toBeNull();
  });

  it('makes a multilabel target with the first yes/no question', () => {
    expect(blankTarget('multilabel', questions, describeLabelColumns(flags, flagRecords))).toEqual({
      kind: 'multilabel',
      labelColumn: 'flags_present',
      labels: [{ question: 'fraud', label: 'fraud' }],
    });
  });
});

describe('retargetQuestion and retargetColumn', () => {
  const questions = {
    fraud: yesNo(),
    action: choice('approve', 'review', 'hold', 'cannot_tell'),
    other: choice('hold', 'approve'),
  };

  it('gives a binary target a positive option when it moves to a choice question, and drops it for a yes/no question', () => {
    const toChoice = retargetQuestion(
      { kind: 'binary', question: 'fraud', labelColumn: 'is_fraud', positive: true },
      'action',
      questions,
    );
    expect(toChoice).toEqual({
      kind: 'binary',
      question: 'action',
      labelColumn: 'is_fraud',
      positive: true,
      positiveOption: 'approve',
    });
    const back = retargetQuestion(toChoice, 'fraud', questions);
    expect(back).toEqual({
      kind: 'binary',
      question: 'fraud',
      labelColumn: 'is_fraud',
      positive: true,
    });
  });

  it('keeps a positive option that the new question also has', () => {
    const target: EvalTarget = {
      kind: 'binary',
      question: 'action',
      labelColumn: 'is_fraud',
      positive: true,
      positiveOption: 'hold',
    };
    expect(retargetQuestion(target, 'other', questions)).toMatchObject({
      question: 'other',
      positiveOption: 'hold',
    });
  });

  it('keeps the abstain option when it still exists, and finds one otherwise', () => {
    const withAbstain: EvalTarget = {
      kind: 'multiclass',
      question: 'other',
      labelColumn: 'recommended_action',
      abstain: 'hold',
      name: 'Action',
    };
    expect(retargetQuestion(withAbstain, 'action', questions)).toEqual({
      kind: 'multiclass',
      question: 'action',
      labelColumn: 'recommended_action',
      abstain: 'hold',
      name: 'Action',
    });
    const stale: EvalTarget = {
      kind: 'multiclass',
      question: 'other',
      labelColumn: 'recommended_action',
      abstain: 'unsure',
    };
    expect(retargetQuestion(stale, 'action', questions)).toMatchObject({ abstain: 'cannot_tell' });
    const plain: EvalTarget = {
      kind: 'multiclass',
      question: 'other',
      labelColumn: 'recommended_action',
    };
    expect(retargetQuestion(plain, 'action', questions)).toMatchObject({ abstain: 'cannot_tell' });
  });

  it('changes the question of an ordinal target and leaves a multilabel target alone', () => {
    expect(
      retargetQuestion({ kind: 'ordinal', question: 'a', labelColumn: 'risk_level' }, 'b', {
        b: levels(3),
      }),
    ).toEqual({
      kind: 'ordinal',
      question: 'b',
      labelColumn: 'risk_level',
    });
    const multilabel: EvalTarget = {
      kind: 'multilabel',
      labelColumn: 'flags_present',
      labels: [{ question: 'fraud', label: 'x' }],
    };
    expect(retargetQuestion(multilabel, 'action', questions)).toBe(multilabel);
  });

  it('gives a binary target the likely positive value of its new column', () => {
    const columns = describeLabelColumns(orders, [
      { order_id: 'a', is_fraud: false, fraud_type: 'ok', risk_level: 0, recommended_action: 'x' },
      {
        order_id: 'b',
        is_fraud: true,
        fraud_type: 'fraud',
        risk_level: 1,
        recommended_action: 'y',
      },
    ]);
    const target: EvalTarget = {
      kind: 'binary',
      question: 'fraud',
      labelColumn: 'is_fraud',
      positive: true,
    };
    expect(retargetColumn(target, 'fraud_type', columns)).toEqual({
      kind: 'binary',
      question: 'fraud',
      labelColumn: 'fraud_type',
      positive: 'fraud',
    });
    expect(retargetColumn(target, 'is_fraud', columns)).toEqual(target);
  });

  it('only changes the column of the other kinds of target', () => {
    const target: EvalTarget = {
      kind: 'multiclass',
      question: 'action',
      labelColumn: 'fraud_type',
    };
    expect(retargetColumn(target, 'recommended_action', describeLabelColumns(orders))).toEqual({
      kind: 'multiclass',
      question: 'action',
      labelColumn: 'recommended_action',
    });
  });
});

describe('nextLabelPair', () => {
  const columns = describeLabelColumns(flags, flagRecords);
  const column = columns.find((candidate) => candidate.name === 'flags_present');
  const questions = { address_mismatch: yesNo(), high_value: yesNo(), tone: choice('a', 'b') };
  const target = {
    kind: 'multilabel' as const,
    labelColumn: 'flags_present',
    labels: [{ question: 'address_mismatch', label: 'address_mismatch' }],
  };

  it('offers the next yes/no question that is not used, named after a label of the column when one fits', () => {
    expect(nextLabelPair(target, questions, column)).toEqual({
      question: 'high_value',
      label: 'high_value',
    });
    expect(nextLabelPair(target, { ...questions, high_value: yesNo() }, undefined)).toEqual({
      question: 'high_value',
      label: 'high_value',
    });
  });

  it('is null when every yes/no question is used', () => {
    const full = {
      ...target,
      labels: [...target.labels, { question: 'high_value', label: 'high_value' }],
    };
    expect(nextLabelPair(full, questions, column)).toBeNull();
  });
});
