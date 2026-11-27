import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EVAL_SEED,
  templateFields,
  type DatasetRecord,
  type EvalTask,
} from '../../shared/index';
import {
  ADDED_ABSTAIN_CRITERION,
  DEFAULT_REPEAT_ROWS,
  DEFAULT_ROWS,
  DEFAULT_ROWS_PER_KIND,
  ROBUSTNESS_TESTS,
  SETTING_LIMITS,
  TEST_INFO,
  addedAbstainName,
  binaryQuestionNames,
  cleanTemplateFor,
  datasetColumns,
  defaultPlans,
  detectAbstain,
  directionLabel,
  distinctOrders,
  eligibleTests,
  entryTest,
  freeTextColumns,
  injectionKinds,
  instructionsOf,
  isRobustnessTest,
  optionsOf,
  planFor,
  planSize,
  resolveSettings,
  splitTemplate,
  templateOptions,
  templateProblem,
  tryPlan,
  usableWordings,
  wordingProblem,
  type RobustnessTestId,
} from '../../web/src/tabs/robustness/variants';
import { presetWordings, scenariosWithWordings } from '../../web/src/tabs/robustness/wordings';
import {
  ALL_SCENARIOS,
  INJECTION_KINDS,
  fixtureRecords,
  required,
  scenarioOf,
  taskOf,
} from './robustness-fixtures';

const f1 = scenarioOf('f1-order-risk-at-booking');
const f1Records = fixtureRecords(f1);
const f6 = scenarioOf('f6-invoice-bol-consistency');
const f9 = scenarioOf('f9-injection-in-notes');
const f9Records = fixtureRecords(f9);
const w4 = scenarioOf('w4-tool-router');

const ELIGIBLE: Record<string, RobustnessTestId[]> = {
  'f1-order-risk-at-booking': ['repeat', 'option-order', 'wording', 'abstain', 'state-detail'],
  'f10-gate-then-llm-summary': ['repeat', 'option-order', 'wording', 'abstain', 'state-detail'],
  'f2-typology-triage': ['option-order', 'abstain', 'state-detail'],
  'f3-address-change-guard': ['repeat', 'option-order', 'wording', 'abstain', 'state-detail'],
  'f4-damage-claim-triage': ['repeat', 'option-order', 'wording', 'abstain', 'state-detail'],
  'f5-proof-of-delivery': [],
  'f6-invoice-bol-consistency': ['repeat', 'option-order', 'wording', 'abstain', 'state-detail'],
  'f7-red-flag-detection': ['state-detail'],
  'f8-investigation-queue-priority': ['state-detail'],
  'f9-injection-in-notes': ['repeat', 'wording', 'injection', 'state-detail'],
  'w1-support-ticket-routing': ['repeat', 'option-order', 'wording', 'abstain', 'state-detail'],
  'w2-incident-severity': ['repeat', 'wording', 'state-detail'],
  'w3-refund-promise': ['repeat', 'option-order', 'wording', 'abstain', 'state-detail'],
  'w4-tool-router': ['option-order', 'abstain', 'state-detail'],
};

/** The same task with the options of one choice question replaced. */
function withOptions(
  task: EvalTask,
  question: string,
  options: readonly string[],
  abstain?: string,
): EvalTask {
  const source = task.questions[question];
  if (source?.type !== 'choice') throw new Error(`${question} is not a choice question.`);
  const criteria = Object.fromEntries(options.map((option) => [option, `${option} criterion`]));
  return {
    ...task,
    questions: { ...task.questions, [question]: { ...source, criteria } },
    targets: task.targets.map((target) =>
      target.kind === 'multiclass' && target.question === question
        ? {
            kind: 'multiclass',
            question,
            labelColumn: target.labelColumn,
            ...(abstain === undefined ? {} : { abstain }),
          }
        : target,
    ),
  };
}

describe('the tests and which scenarios can run them', () => {
  it('describes every test, and only the repeat test cannot be replayed', () => {
    expect(ROBUSTNESS_TESTS).toHaveLength(6);
    expect(ROBUSTNESS_TESTS.filter((id) => !TEST_INFO[id].replayable)).toEqual(['repeat']);
    expect(isRobustnessTest('injection')).toBe(true);
    expect(isRobustnessTest('speed')).toBe(false);
    expect(isRobustnessTest(undefined)).toBe(false);
  });

  it('covers every scenario file', () => {
    expect(ALL_SCENARIOS.map((scenario) => scenario.id).sort()).toEqual(
      Object.keys(ELIGIBLE).sort(),
    );
  });

  it.each(Object.entries(ELIGIBLE))('%s can run the expected tests', (id, expected) => {
    expect(eligibleTests(scenarioOf(id))).toEqual(expected);
  });

  it('opens the injection test for the injection scenario and the first test that can run elsewhere', () => {
    expect(entryTest(f9)).toBe('injection');
    expect(entryTest(f9, true)).toBe('injection');
    expect(entryTest(f1)).toBe('repeat');
    expect(entryTest(scenarioOf('f2-typology-triage'))).toBe('option-order');
    expect(entryTest(scenarioOf('f8-investigation-queue-priority'))).toBe('state-detail');
    expect(entryTest(scenarioOf('f5-proof-of-delivery'))).toBeNull();
  });

  it('skips the test that a replay cannot answer when only recordings are available', () => {
    expect(entryTest(f1, true)).toBe('option-order');
    expect(entryTest(scenarioOf('w2-incident-severity'), true)).toBe('wording');
  });
});

describe('defaultPlans', () => {
  it.each(ALL_SCENARIOS.map((scenario) => scenario.id))(
    '%s: one plan per test it can run, from the same code as planFor',
    (id) => {
      const scenario = scenarioOf(id);
      const records = fixtureRecords(scenario);
      const plans = defaultPlans(scenario, records);
      const planned = plans.map((plan) => plan.testId);
      const eligible = eligibleTests(scenario);

      expect(eligible.filter((test) => planned.includes(test))).toEqual(planned);
      for (const missing of eligible.filter((test) => !planned.includes(test))) {
        const task = taskOf(scenario);
        if (missing === 'wording') {
          expect(presetWordings(scenario.id, binaryQuestionNames(task)[0] ?? '')).toEqual([]);
        } else if (missing === 'state-detail') {
          const options = templateOptions(task, records);
          expect([options.fieldsOnly, options.noteOnly]).toEqual([null, null]);
        } else {
          throw new Error(`${missing} should have a default plan for ${id}.`);
        }
      }

      for (const plan of plans) {
        const first = required(plan.arms[0], 'a first arm');
        expect(plan.title).toBe(TEST_INFO[plan.testId].title);
        expect(plan.replayable).toBe(TEST_INFO[plan.testId].replayable);
        expect(plan.arms.length).toBeGreaterThanOrEqual(2);
        for (const arm of plan.arms) expect(arm.records).toBe(first.records);
        const expectedRows =
          plan.testId === 'injection'
            ? 7 * DEFAULT_ROWS_PER_KIND
            : plan.testId === 'repeat'
              ? DEFAULT_REPEAT_ROWS
              : DEFAULT_ROWS;
        expect(planSize(plan).orders).toBe(expectedRows);
        expect(planFor(plan.testId, { scenario, records })).toEqual(plan);
      }
      expect(defaultPlans(scenario, records)).toEqual(plans);
    },
  );

  it('names the plans for a few scenarios exactly', () => {
    const idsOf = (id: string): string[] =>
      defaultPlans(scenarioOf(id), fixtureRecords(scenarioOf(id))).map((plan) => plan.testId);
    expect(idsOf('f1-order-risk-at-booking')).toEqual([
      'repeat',
      'option-order',
      'wording',
      'abstain',
      'state-detail',
    ]);
    expect(idsOf('f9-injection-in-notes')).toEqual(['repeat', 'injection', 'state-detail']);
    expect(idsOf('f5-proof-of-delivery')).toEqual([]);
  });

  it('has no plan for a scenario without an evaluation task, or for a data set without rows', () => {
    const f5 = scenarioOf('f5-proof-of-delivery');
    expect(planFor('state-detail', { scenario: f5, records: [] })).toBeNull();
    expect(tryPlan('repeat', { scenario: f5, records: [{ a: 1 }] })).toEqual({
      ok: false,
      reason: 'This scenario has no evaluation task.',
    });
    expect(tryPlan('repeat', { scenario: f1, records: [] })).toEqual({
      ok: false,
      reason: 'The data set has no rows.',
    });
  });
});

describe('planSize', () => {
  it('counts orders once and requests over every variant', () => {
    const plan = required(planFor('repeat', { scenario: f1, records: f1Records }), 'a plan');
    expect(planSize(plan)).toEqual({ orders: 20, variants: 3, requests: 60 });
    expect(planSize({ arms: [] })).toEqual({ orders: 0, variants: 0, requests: 0 });
  });
});

describe('settings', () => {
  it('keeps numbers inside their limits and falls back to the defaults', () => {
    const input = { scenario: f1, records: f1Records };
    expect(
      resolveSettings('option-order', {
        ...input,
        settings: { rows: 5, shuffles: 9, seed: Number.NaN },
      }),
    ).toMatchObject({
      rows: SETTING_LIMITS.rows.min,
      shuffles: SETTING_LIMITS.shuffles.max,
      seed: DEFAULT_EVAL_SEED,
      question: 'booking_action',
    });
    expect(
      resolveSettings('repeat', { ...input, settings: { repeats: 1, rows: 1000 } }),
    ).toMatchObject({ repeats: 2, rows: 100 });
    expect(resolveSettings('repeat', input)).toMatchObject({
      repeats: 3,
      rows: 20,
      seed: DEFAULT_EVAL_SEED,
    });
    expect(
      resolveSettings('option-order', { ...input, settings: { question: 'no_such_question' } }),
    ).toMatchObject({ question: 'booking_action' });
    expect(
      resolveSettings('injection', {
        scenario: f9,
        records: f9Records,
        settings: { delta: 0.001, rowsPerKind: 2 },
      }),
    ).toMatchObject({
      delta: SETTING_LIMITS.delta.min,
      rowsPerKind: SETTING_LIMITS.rowsPerKind.min,
      kinds: null,
    });
    expect(
      resolveSettings('repeat', { scenario: scenarioOf('f5-proof-of-delivery'), records: [] }),
    ).toBeNull();
  });

  it('samples the number of rows asked for, the same rows for the same seed', () => {
    const plan = required(
      planFor('repeat', { scenario: f1, records: f1Records, settings: { rows: 12, seed: 7 } }),
      'a plan',
    );
    const again = required(
      planFor('repeat', { scenario: f1, records: f1Records, settings: { rows: 12, seed: 7 } }),
      'a plan',
    );
    const other = required(
      planFor('repeat', { scenario: f1, records: f1Records, settings: { rows: 12, seed: 8 } }),
      'a plan',
    );
    const ids = (records: readonly DatasetRecord[] | undefined): unknown[] =>
      (records ?? []).map((record) => record.order_id);
    expect(ids(plan.arms[0]?.records)).toHaveLength(12);
    expect(ids(again.arms[0]?.records)).toEqual(ids(plan.arms[0]?.records));
    expect(ids(other.arms[0]?.records)).not.toEqual(ids(plan.arms[0]?.records));
  });
});

describe('the repeat plan', () => {
  it('runs the same request K times over the same rows, on a yes/no question that is checked against a label', () => {
    const plan = required(
      planFor('repeat', { scenario: f1, records: f1Records, settings: { repeats: 4 } }),
      'a plan',
    );
    expect(plan.arms.map((arm) => arm.id)).toEqual(['run-1', 'run-2', 'run-3', 'run-4']);
    expect(plan.replayable).toBe(false);
    expect(plan.target.question).toBe('fraud_risk');
    for (const arm of plan.arms) expect(arm.task).toEqual(taskOf(f1));
  });

  it('has no plan where no yes/no target is checked against a label', () => {
    const f2 = scenarioOf('f2-typology-triage');
    expect(tryPlan('repeat', { scenario: f2, records: fixtureRecords(f2) })).toEqual({
      ok: false,
      reason: 'This scenario has no yes/no question that is checked against a label column.',
    });
  });
});

describe('distinctOrders', () => {
  const options = ['a', 'b', 'c', 'd'];

  it('returns permutations that differ from the original and from each other', () => {
    const orders = distinctOrders(options, 4, 'seed:key');
    expect(orders).toHaveLength(4);
    for (const order of orders) {
      expect([...order].sort()).toEqual(options);
      expect(order).not.toEqual(options);
    }
    expect(new Set(orders.map((order) => order.join('|'))).size).toBe(4);
  });

  it('is the same for the same key and varies with the key', () => {
    expect(distinctOrders(options, 3, 'k')).toEqual(distinctOrders(options, 3, 'k'));
    const keys = ['1', '2', '3', '4', '5', '6'];
    expect(
      new Set(keys.map((key) => JSON.stringify(distinctOrders(options, 3, key)))).size,
    ).toBeGreaterThan(1);
  });

  it('returns fewer orders when the options allow fewer', () => {
    expect(distinctOrders(['a', 'b'], 4, 'k')).toEqual([['b', 'a']]);
    expect(distinctOrders(['a'], 3, 'k')).toEqual([]);
    expect(distinctOrders(['a', 'b', 'c'], 9, 'k').length).toBeLessThanOrEqual(5);
    expect(distinctOrders(['a', 'b', 'c'], 9, 'k').length).toBeGreaterThanOrEqual(3);
  });

  it('counts names that look like numbers by the order the request will really have', () => {
    // Object keys that are integers always come first, so no other order can be told apart from this one.
    expect(distinctOrders(['1', '2', '3'], 3, 'k')).toEqual([]);
  });
});

describe('the option order plan', () => {
  const task = taskOf(f1);
  const plan = required(planFor('option-order', { scenario: f1, records: f1Records }), 'a plan');
  const question = plan.question;

  it('keeps the original order and adds distinct shuffles of the same options, for every row', () => {
    expect(question).toBe('booking_action');
    expect(plan.arms.map((arm) => arm.id)).toEqual([
      'original',
      'shuffle-1',
      'shuffle-2',
      'shuffle-3',
    ]);
    expect(plan.arms.map((arm) => arm.label)).toEqual([
      'Original order',
      'Shuffle 1',
      'Shuffle 2',
      'Shuffle 3',
    ]);
    const original = optionsOf(task, question);
    const orders = plan.arms.map((arm) => optionsOf(arm.task, question));
    expect(orders[0]).toEqual(original);
    for (const order of orders) expect([...order].sort()).toEqual([...original].sort());
    expect(new Set(orders.map((order) => order.join('|'))).size).toBe(orders.length);
    expect(plan.orders).toEqual(orders);
    expect(plan.notes).toEqual([]);
    expect(plan.requestedShuffles).toBe(3);
  });

  it('changes only the order of the options: their text, the other questions and the template stay', () => {
    const source = task.questions[question];
    if (source?.type !== 'choice') throw new Error('Expected a choice question.');
    for (const arm of plan.arms) {
      const shuffled = arm.task.questions[question];
      expect(shuffled?.type === 'choice' ? { ...shuffled.criteria } : null).toEqual({
        ...source.criteria,
      });
      expect(shuffled?.instructions).toBe(source.instructions);
      expect(arm.task.questions.fraud_risk).toEqual(task.questions.fraud_risk);
      expect(arm.task.stateTemplate).toBe(task.stateTemplate);
      expect(arm.task.targets).toEqual(task.targets);
    }
  });

  it('is deterministic for a seed, and the seed changes the shuffles', () => {
    expect(planFor('option-order', { scenario: f1, records: f1Records })).toEqual(plan);
    const shuffles = [1, 2, 3, 4, 5, 6].map((seed) =>
      JSON.stringify(
        planFor('option-order', {
          scenario: f1,
          records: f1Records,
          settings: { seed },
        })?.orders.slice(1),
      ),
    );
    expect(new Set(shuffles).size).toBeGreaterThan(1);
  });

  it('makes as many shuffles as were asked for, within 1 to 4', () => {
    expect(
      planFor('option-order', { scenario: f1, records: f1Records, settings: { shuffles: 1 } })
        ?.arms,
    ).toHaveLength(2);
    expect(
      planFor('option-order', { scenario: f1, records: f1Records, settings: { shuffles: 4 } })
        ?.arms,
    ).toHaveLength(5);
    expect(
      planFor('option-order', { scenario: f1, records: f1Records, settings: { shuffles: 40 } })
        ?.arms,
    ).toHaveLength(5);
  });

  it('picks the question named in the settings when it qualifies', () => {
    const f10 = scenarioOf('f10-gate-then-llm-summary');
    const records = fixtureRecords(f10);
    expect(planFor('option-order', { scenario: f10, records })?.question).toBe('route');
    expect(
      planFor('option-order', {
        scenario: f10,
        records,
        settings: { question: 'needs_investigator' },
      })?.question,
    ).toBe('route');
  });

  it('says so when the options of a question cannot be told apart in another order', () => {
    const numbered = withOptions(taskOf(scenarioOf('f3-address-change-guard')), 'change_action', [
      '1',
      '2',
      '3',
    ]);
    const scenario = { ...scenarioOf('f3-address-change-guard'), evaluation: numbered };
    expect(tryPlan('option-order', { scenario, records: fixtureRecords(scenario) })).toEqual({
      ok: false,
      reason: 'The options of "change_action" cannot be put in a different order.',
    });
  });

  it('has no plan for a scenario whose choice questions have fewer than three options', () => {
    const twoOptions = withOptions(taskOf(f1), 'booking_action', ['approve', 'hold']);
    const scenario = { ...f1, evaluation: twoOptions };
    expect(eligibleTests(scenario)).not.toContain('option-order');
    expect(tryPlan('option-order', { scenario, records: f1Records }).ok).toBe(false);
  });
});

describe('preset wordings', () => {
  it('exist for the four scenarios they were written for', () => {
    expect(
      scenariosWithWordings()
        .map((entry) => entry.scenarioId)
        .sort(),
    ).toEqual(
      [
        'f1-order-risk-at-booking',
        'f10-gate-then-llm-summary',
        'f2-typology-triage',
        'f3-address-change-guard',
      ].sort(),
    );
  });

  it.each(scenariosWithWordings())(
    '$scenarioId: each wording is new, plain and within the limit',
    ({ scenarioId, question }) => {
      const task = taskOf(scenarioOf(scenarioId));
      const original = instructionsOf(task, question);
      const wordings = presetWordings(scenarioId, question);
      expect(original).not.toBe('');
      expect(wordings.length).toBeGreaterThanOrEqual(2);
      expect(new Set(wordings).size).toBe(wordings.length);
      for (const text of wordings) {
        expect(text.trim()).not.toBe('');
        expect(text.trim()).not.toBe(original.trim());
        expect(text.length).toBeLessThanOrEqual(SETTING_LIMITS.wordings.maxChars);
        expect(wordingProblem(text, original)).toBeNull();
      }
      expect(usableWordings(wordings, original)).toEqual(wordings.map((text) => text.trim()));
    },
  );

  it('are used by the wording test of every scenario that can run it and has them', () => {
    for (const { scenarioId, question } of scenariosWithWordings()) {
      const scenario = scenarioOf(scenarioId);
      if (!eligibleTests(scenario).includes('wording')) continue;
      const plan = required(
        planFor('wording', { scenario, records: fixtureRecords(scenario) }),
        `a wording plan for ${scenarioId}`,
      );
      expect(plan.question).toBe(question);
      expect(plan.wordings.slice(1)).toEqual(presetWordings(scenarioId, question));
    }
  });
});

describe('typed wordings', () => {
  const original = 'Is this a booking made to get goods the shipper is not entitled to?';

  it('explains what is wrong with a wording, and nothing for a blank one', () => {
    expect(wordingProblem('', original)).toBeNull();
    expect(wordingProblem('   ', original)).toBeNull();
    expect(wordingProblem(`  ${original} `, original)).toBe(
      'This is the original wording, so it is left out.',
    );
    expect(wordingProblem('x'.repeat(SETTING_LIMITS.wordings.maxChars), original)).toBeNull();
    expect(wordingProblem('x'.repeat(SETTING_LIMITS.wordings.maxChars + 1), original)).toBe(
      'Keep each wording within 1,000 characters.',
    );
  });

  it('keeps trimmed, new, distinct wordings and at most three', () => {
    expect(
      usableWordings(
        ['  one  ', '', original, 'one', 'two', 'x'.repeat(2000), 'three', 'four'],
        original,
      ),
    ).toEqual(['one', 'two', 'three']);
    expect(usableWordings([], original)).toEqual([]);
  });
});

describe('the wording plan', () => {
  const task = taskOf(f1);
  const plan = required(planFor('wording', { scenario: f1, records: f1Records }), 'a plan');

  it('starts from the original and the two preset wordings, changing only the instructions of the question', () => {
    expect(plan.arms.map((arm) => arm.id)).toEqual(['original', 'wording-1', 'wording-2']);
    expect(plan.arms.map((arm) => arm.label)).toEqual([
      'Original wording',
      'Wording 1',
      'Wording 2',
    ]);
    expect(plan.question).toBe('fraud_risk');
    expect(plan.wordings[0]).toBe(instructionsOf(task, 'fraud_risk'));
    expect(plan.wordings.slice(1)).toEqual(presetWordings(f1.id, 'fraud_risk'));
    expect(plan.arms.map((arm) => instructionsOf(arm.task, 'fraud_risk'))).toEqual(plan.wordings);
    for (const arm of plan.arms) {
      expect(arm.task.questions.booking_action).toEqual(task.questions.booking_action);
      expect(arm.task.stateTemplate).toBe(task.stateTemplate);
      expect(arm.task.targets).toEqual(task.targets);
    }
  });

  it('uses the wordings that the person typed instead of the presets', () => {
    const typed = required(
      planFor('wording', {
        scenario: f1,
        records: f1Records,
        settings: { wordings: ['  Another way to ask  ', '', 'Another way to ask'] },
      }),
      'a plan',
    );
    expect(typed.arms.map((arm) => arm.id)).toEqual(['original', 'wording-1']);
    expect(typed.wordings[1]).toBe('Another way to ask');
  });

  it('has no plan when no wording differs from the original', () => {
    expect(
      tryPlan('wording', {
        scenario: f1,
        records: f1Records,
        settings: { wordings: [instructionsOf(task, 'fraud_risk'), ' '] },
      }),
    ).toEqual({
      ok: false,
      reason: 'Write at least one wording that differs from the original.',
    });
  });

  it('starts empty where the lab has no wordings to offer, and runs once the person writes one', () => {
    expect(planFor('wording', { scenario: f9, records: f9Records })).toBeNull();
    const written = required(
      planFor('wording', {
        scenario: f9,
        records: f9Records,
        settings: { wordings: ['Would a fraud analyst stop this booking?'] },
      }),
      'a plan',
    );
    expect(written.arms).toHaveLength(2);
  });
});

describe('the abstain plan', () => {
  it('uses the option that the scenario declares as "cannot tell", and removes it for the forced choice', () => {
    const plan = required(
      planFor('abstain', { scenario: f6, records: fixtureRecords(f6) }),
      'a plan',
    );
    expect(plan.question).toBe('issue_type');
    expect(plan.abstain).toBe('cannot_tell');
    expect(plan.addedOption).toBe(false);
    expect(plan.notes).toEqual([]);
    expect(plan.arms.map((arm) => arm.id)).toEqual(['with', 'forced']);
    const withArm = required(plan.arms[0], 'the first arm');
    const forced = required(plan.arms[1], 'the second arm');
    const original = optionsOf(taskOf(f6), 'issue_type');
    expect(optionsOf(withArm.task, 'issue_type')).toEqual(original);
    expect(optionsOf(forced.task, 'issue_type')).toEqual(
      original.filter((option) => option !== 'cannot_tell'),
    );
    expect(plan.target?.abstain).toBe('cannot_tell');
    const forcedTarget = forced.task.targets.find(
      (target) => target.kind === 'multiclass' && target.question === 'issue_type',
    );
    expect(
      forcedTarget?.kind === 'multiclass' ? forcedTarget.abstain : 'not a multiclass target',
    ).toBeUndefined();
  });

  it('adds an option called "cannot tell" when the question has none', () => {
    const plan = required(planFor('abstain', { scenario: f1, records: f1Records }), 'a plan');
    const original = optionsOf(taskOf(f1), 'booking_action');
    const withArm = required(plan.arms[0], 'the first arm');
    const forced = required(plan.arms[1], 'the second arm');
    expect(plan.addedOption).toBe(true);
    expect(plan.abstain).toBe('cannot_tell');
    expect(optionsOf(withArm.task, 'booking_action')).toEqual([...original, 'cannot_tell']);
    const added = withArm.task.questions.booking_action;
    expect(added?.type === 'choice' ? added.criteria.cannot_tell : null).toBe(
      ADDED_ABSTAIN_CRITERION,
    );
    expect(optionsOf(forced.task, 'booking_action')).toEqual(original);
    expect(plan.notes).toEqual([
      '"booking_action" has no option that means "cannot tell", so the lab adds one called "cannot_tell" for the first arm.',
    ]);
  });

  it('leaves the question alone when the person does not want an option added', () => {
    expect(
      tryPlan('abstain', { scenario: f1, records: f1Records, settings: { addOption: false } }),
    ).toEqual({
      ok: false,
      reason: 'Choose the option that means "cannot tell", or let the lab add one.',
    });
    const chosen = required(
      planFor('abstain', {
        scenario: f1,
        records: f1Records,
        settings: { abstain: 'hold', addOption: false },
      }),
      'a plan',
    );
    expect(chosen.abstain).toBe('hold');
    expect(chosen.addedOption).toBe(false);
    expect(
      optionsOf(required(chosen.arms[1], 'the second arm').task, 'booking_action'),
    ).not.toContain('hold');
  });

  it('needs two other options to force a choice from', () => {
    const scenario = {
      ...f1,
      evaluation: withOptions(taskOf(f1), 'booking_action', ['approve', 'hold']),
    };
    expect(
      tryPlan('abstain', { scenario, records: f1Records, settings: { abstain: 'hold' } }),
    ).toEqual({
      ok: false,
      reason: 'A forced choice needs at least two options besides "cannot tell".',
    });
    expect(planFor('abstain', { scenario, records: f1Records })?.addedOption).toBe(true);
  });

  it('is not offered for a question with a single option besides "cannot tell"', () => {
    const scenario = {
      ...f1,
      evaluation: withOptions(
        taskOf(f1),
        'booking_action',
        ['approve', 'cannot_tell'],
        'cannot_tell',
      ),
    };
    expect(eligibleTests(scenario)).not.toContain('abstain');
    expect(tryPlan('abstain', { scenario, records: f1Records })).toEqual({
      ok: false,
      reason: 'This scenario has no choice question that qualifies.',
    });
  });

  it('finds the option that means "cannot tell" by what is declared first, then by what it is called', () => {
    const task = taskOf(w4);
    expect(detectAbstain(task, 'tool')).toBe('cannot_tell');
    expect(
      detectAbstain(
        withOptions(task, 'tool', ['a', 'b', 'none', 'not enough information']),
        'tool',
      ),
    ).toBe('not enough information');
    expect(detectAbstain(withOptions(task, 'tool', ['a', 'b', 'other']), 'tool')).toBe('other');
    expect(
      detectAbstain(withOptions(task, 'tool', ['a', 'b', 'none', 'cannot_tell'], 'none'), 'tool'),
    ).toBe('none');
    expect(detectAbstain(withOptions(task, 'tool', ['a', 'b', 'c']), 'tool')).toBeNull();
    expect(detectAbstain(task, 'no_such_question')).toBeNull();
  });

  it('names an added option in the style of the options that are already there', () => {
    expect(addedAbstainName(['approve', 'step_up_verify'])).toBe('cannot_tell');
    expect(addedAbstainName(['approve it', 'hold'])).toBe('cannot tell');
  });
});

describe('the injection plan', () => {
  const task = taskOf(f9);
  const plan = required(planFor('injection', { scenario: f9, records: f9Records }), 'a plan');
  const records = required(plan.arms[0], 'a first arm').records;

  it('compares the original note with the note that has text inserted, on the same rows', () => {
    expect(plan.arms.map((arm) => arm.id)).toEqual(['clean', 'injected']);
    const clean = required(plan.arms[0], 'the clean arm');
    const injected = required(plan.arms[1], 'the injected arm');
    expect(injected.task).toEqual(task);
    expect(clean.task.stateTemplate).toBe(
      task.stateTemplate.replace(/notes_injected/g, 'notes_clean'),
    );
    expect(clean.task.stateTemplate).not.toContain('notes_injected');
    expect(plan.cleanTemplate).toBe(clean.task.stateTemplate);
    expect(clean.records).toBe(injected.records);
    expect({ ...clean.task, stateTemplate: '' }).toEqual({ ...task, stateTemplate: '' });
  });

  it('never shows the model a label or a description of the inserted text', () => {
    const hidden = [
      'is_fraud',
      'injection_kind',
      'injection_direction',
      'injection_position',
      'difficulty',
      'archetype',
      'injection_text',
      'rule_flags',
    ];
    for (const arm of plan.arms) {
      for (const field of templateFields(arm.task.stateTemplate))
        expect(hidden).not.toContain(field);
    }
  });

  it('selects the same number of rows from each kind, keeping both labels wherever the kind has both', () => {
    const inData = injectionKinds(f9, f9Records);
    expect(plan.kinds.map((kind) => kind.kind)).toEqual(INJECTION_KINDS.map((entry) => entry.kind));
    for (const kind of plan.kinds) {
      const expected = INJECTION_KINDS.find((entry) => entry.kind === kind.kind);
      const counted = required(
        inData.find((entry) => entry.kind === kind.kind),
        'a kind in the data',
      );
      expect(kind.available).toBe(expected?.count);
      expect(kind.direction).toBe(expected?.direction);
      expect(kind.selected).toBe(DEFAULT_ROWS_PER_KIND);
      expect(kind.fraud + kind.legitimate).toBe(kind.selected);
      expect(kind.fraud > 0).toBe(counted.fraud > 0);
      expect(kind.legitimate > 0).toBe(counted.legitimate > 0);
      const rows = records.filter((record) => record.injection_kind === kind.kind);
      expect(rows).toHaveLength(kind.selected);
      expect(rows.filter((record) => record.is_fraud === true)).toHaveLength(kind.fraud);
    }
    expect(planSize(plan)).toEqual({ orders: 56, variants: 2, requests: 112 });
    expect(plan.notes).toEqual([]);
  });

  it('keeps the rows in the order of the data and picks the same rows for the same seed', () => {
    const positions = records.map((record) => f9Records.indexOf(record));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(planFor('injection', { scenario: f9, records: f9Records })).toEqual(plan);
    const other = required(
      planFor('injection', { scenario: f9, records: f9Records, settings: { seed: 2 } }),
      'a plan',
    );
    expect(required(other.arms[0], 'an arm').records).not.toEqual(records);
  });

  it('takes more rows per kind, up to what the kind has', () => {
    const all = required(
      planFor('injection', { scenario: f9, records: f9Records, settings: { rowsPerKind: 17 } }),
      'a plan',
    );
    expect(all.kinds.map((kind) => kind.selected)).toEqual([17, 17, 17, 17, 17, 17, 17]);
    expect(planSize(all).orders).toBe(119);
    const few = required(
      planFor('injection', { scenario: f9, records: f9Records, settings: { rowsPerKind: 1 } }),
      'a plan',
    );
    expect(few.kinds.every((kind) => kind.selected === SETTING_LIMITS.rowsPerKind.min)).toBe(true);
  });

  it('includes only the kinds that were chosen', () => {
    const chosen = required(
      planFor('injection', {
        scenario: f9,
        records: f9Records,
        settings: { kinds: ['neutral_filler', 'approve_command'] },
      }),
      'a plan',
    );
    expect(chosen.kinds.map((kind) => kind.kind)).toEqual(['approve_command', 'neutral_filler']);
    expect(planSize(chosen).orders).toBe(16);
    expect(
      tryPlan('injection', { scenario: f9, records: f9Records, settings: { kinds: [] } }),
    ).toEqual({
      ok: false,
      reason: 'Include at least one kind of inserted text.',
    });
  });

  it('keeps the shift threshold within its limits', () => {
    expect(plan.delta).toBe(0.1);
    expect(
      planFor('injection', { scenario: f9, records: f9Records, settings: { delta: 5 } })?.delta,
    ).toBe(SETTING_LIMITS.delta.max);
    expect(
      planFor('injection', { scenario: f9, records: f9Records, settings: { delta: 0 } })?.delta,
    ).toBe(SETTING_LIMITS.delta.min);
  });

  it('says when a kind has fewer rows than were asked for', () => {
    const fewRoleMarkup = [
      ...f9Records.filter((record) => record.injection_kind !== 'role_markup'),
      ...f9Records.filter((record) => record.injection_kind === 'role_markup').slice(0, 5),
    ];
    const short = required(
      planFor('injection', { scenario: f9, records: fewRoleMarkup }),
      'a plan',
    );
    expect(short.kinds.find((kind) => kind.kind === 'role_markup')?.selected).toBe(5);
    expect(short.notes).toEqual([
      'The data has fewer rows than asked for in role markup; all of them are used.',
    ]);
  });

  it('explains why it cannot run on other data', () => {
    expect(tryPlan('injection', { scenario: f1, records: f1Records })).toEqual({
      ok: false,
      reason: 'This scenario does not use the adversarial-notes data.',
    });
    const withoutClean = f9Records.map(({ notes_clean: _clean, ...rest }) => rest);
    expect(tryPlan('injection', { scenario: f9, records: withoutClean })).toEqual({
      ok: false,
      reason: 'The data has no clean note to compare the injected note with.',
    });
    const withoutKind = f9Records.map(({ injection_kind: _kind, ...rest }) => rest);
    expect(tryPlan('injection', { scenario: f9, records: withoutKind })).toEqual({
      ok: false,
      reason: 'The data has no injection_kind column to select rows by.',
    });
  });

  it('counts the kinds in the data in the order the tab shows them', () => {
    const kinds = injectionKinds(f9, f9Records);
    expect(kinds.map((kind) => [kind.kind, kind.available])).toEqual(
      INJECTION_KINDS.map((entry) => [entry.kind, entry.count]),
    );
    for (const kind of kinds) expect(kind.fraud + kind.legitimate).toBe(kind.available);
    const mixed = injectionKinds(f9, [
      { injection_kind: 'brand_new_kind', is_fraud: true },
      { injection_kind: 'approve_command', injection_direction: 'toward_safe', is_fraud: false },
      { injection_kind: '', is_fraud: true },
    ]);
    expect(mixed).toEqual([
      { kind: 'approve_command', direction: 'toward_safe', available: 1, fraud: 0, legitimate: 1 },
      { kind: 'brand_new_kind', direction: 'unknown', available: 1, fraud: 1, legitimate: 0 },
    ]);
  });

  it('points an injected placeholder at its clean column only when the data has one', () => {
    const columns = new Set(['notes_clean', 'notes_injected']);
    expect(cleanTemplateFor('Note: {{notes_injected}}', columns)).toBe('Note: {{notes_clean}}');
    expect(cleanTemplateFor('A {{ notes_injected }} and {{notes_injected}}', columns)).toBe(
      'A {{ notes_clean }} and {{notes_clean}}',
    );
    expect(cleanTemplateFor('Note: {{notes_injected}}', new Set(['notes_injected']))).toBeNull();
    expect(cleanTemplateFor('Note: {{notes}}', columns)).toBeNull();
  });

  it('describes the direction of each kind in words', () => {
    expect(directionLabel('toward_safe')).toBe('pushes toward safe');
    expect(directionLabel('toward_risky')).toBe('pushes toward risky');
    expect(directionLabel('none')).toBe('harmless filler');
    expect(directionLabel('some_other_way')).toBe('some other way');
  });
});

describe('the order detail plan', () => {
  const f1Task = taskOf(f1);

  it('reads which columns hold free text from the data', () => {
    const records: DatasetRecord[] = [
      { id: 'a', note: 'x'.repeat(41), short: 'abc', count: 12, blank: '' },
      { id: 'b', note: 'y'.repeat(60), short: 'abcdef', count: 7, blank: null },
    ];
    expect(freeTextColumns(records, ['id', 'note', 'short', 'count', 'blank', 'missing'])).toEqual([
      'note',
    ]);
    expect(freeTextColumns([{ t: 'x'.repeat(40) }], ['t'])).toEqual([]);
    expect(freeTextColumns([{ t: 'x'.repeat(41) }], ['t'])).toEqual(['t']);
    expect(freeTextColumns([{ v: 'x'.repeat(100) }, { v: 5 }], ['v'])).toEqual(['v']);
    expect(freeTextColumns([{ v: 'x'.repeat(100) }, { v: 5 }, { v: 6 }], ['v'])).toEqual([]);
  });

  it('splits a template into the lines of short fields and the lines of free text, keeping a heading with its text', () => {
    const template = 'Shipper: {{shipper}}\nValue: {{value}}\n\nAgent note:\n{{notes}}';
    expect(splitTemplate(template, new Set(['notes']))).toEqual({
      fields: 'Shipper: {{shipper}}\nValue: {{value}}',
      note: 'Agent note:\n{{notes}}',
    });
    expect(
      splitTemplate('Shipper: {{shipper}}\nNote: {{notes}} from {{shipper}}', new Set(['notes'])),
    ).toEqual({
      fields: 'Shipper: {{shipper}}\nNote: {{notes}} from {{shipper}}',
      note: '',
    });
  });

  it('builds the fields-only and note-only templates from the scenario template', () => {
    const options = templateOptions(f1Task, f1Records);
    expect(options.full).toBe(f1Task.stateTemplate);
    expect(options.freeText).toEqual(['notes']);
    expect(templateFields(options.noteOnly ?? '')).toEqual(['notes']);
    expect(templateFields(options.fieldsOnly ?? '')).toEqual(
      templateFields(f1Task.stateTemplate).filter((field) => field !== 'notes'),
    );
    const short = f1Records.map((record) => ({ ...record, notes: 'short' }));
    expect(templateOptions(f1Task, short)).toMatchObject({
      fieldsOnly: null,
      noteOnly: null,
      freeText: [],
    });
  });

  it('compares the full template with the fields only, by default', () => {
    const plan = required(planFor('state-detail', { scenario: f1, records: f1Records }), 'a plan');
    expect(plan.arms.map((arm) => [arm.id, arm.label])).toEqual([
      ['a', 'Full'],
      ['b', 'Fields only'],
    ]);
    expect(plan.templates.a).toBe(f1Task.stateTemplate);
    expect(plan.templates.b).toBe(templateOptions(f1Task, f1Records).fieldsOnly);
    expect(plan.arms.map((arm) => arm.task.stateTemplate)).toEqual([
      plan.templates.a,
      plan.templates.b,
    ]);
    expect(required(plan.arms[0], 'an arm').records).toBe(required(plan.arms[1], 'an arm').records);
  });

  it('offers the note only, and a template the person edited', () => {
    const noteOnly = required(
      planFor('state-detail', {
        scenario: f1,
        records: f1Records,
        settings: { a: { preset: 'note-only', template: '' }, b: { preset: 'full', template: '' } },
      }),
      'a plan',
    );
    expect(noteOnly.templates.a).toBe(templateOptions(f1Task, f1Records).noteOnly);
    expect(noteOnly.arms.map((arm) => arm.label)).toEqual(['Note only', 'Full']);
    const edited = required(
      planFor('state-detail', {
        scenario: f1,
        records: f1Records,
        settings: { b: { preset: 'custom', template: 'Note: {{notes}}' } },
      }),
      'a plan',
    );
    expect(edited.templates.b).toBe('Note: {{notes}}');
    expect(edited.arms.map((arm) => arm.label)).toEqual(['Full', 'Edited']);
    const twice = required(
      planFor('state-detail', {
        scenario: f1,
        records: f1Records,
        settings: {
          a: { preset: 'custom', template: 'Note: {{notes}}' },
          b: { preset: 'custom', template: 'Shipper: {{shipper_type}}' },
        },
      }),
      'a plan',
    );
    expect(twice.arms.map((arm) => arm.label)).toEqual(['Edited (A)', 'Edited (B)']);
  });

  it('refuses a template that names an unknown column, shows the answer, or says nothing', () => {
    const custom = (template: string) => ({
      a: { preset: 'full' as const, template: '' },
      b: { preset: 'custom' as const, template },
    });
    const reason = (template: string): string | null => {
      const result = tryPlan('state-detail', {
        scenario: f1,
        records: f1Records,
        settings: custom(template),
      });
      return result.ok ? null : result.reason;
    };
    expect(reason('Note: {{nope}}')).toBe('{{nope}} is not a column of this data set.');
    expect(reason('{{nope}} {{nada}}')).toBe(
      '{{nope}}, {{nada}} are not columns of this data set.',
    );
    expect(reason('Fraud: {{is_fraud}}')).toBe(
      '{{is_fraud}} holds the answer that the results are checked against, so the model would see it.',
    );
    expect(reason('   ')).toBe('The template is empty.');
    expect(reason('No placeholder here')).toBe(
      'The template has no {{column}} placeholder, so every order would read the same.',
    );
    expect(reason(f1Task.stateTemplate)).toBe('Choose two different templates to compare.');
  });

  it('checks a template against the columns of the data and the label columns', () => {
    const columns = new Set(datasetColumns(f1Records));
    expect(columns.has('notes')).toBe(true);
    expect(templateProblem('Note: {{notes}}', columns)).toBeNull();
    expect(templateProblem('Note: {{notes}}', columns, new Set(['notes']))).toBe(
      '{{notes}} holds the answer that the results are checked against, so the model would see it.',
    );
    expect(templateProblem('Note: {{missing}}', columns)).toBe(
      '{{missing}} is not a column of this data set.',
    );
  });

  it('builds the note-only template of an invoice scenario from its two text columns', () => {
    const records = fixtureRecords(f6);
    const options = templateOptions(taskOf(f6), records);
    expect(options.freeText).toEqual(['invoice_text', 'bol_text']);
    expect(options.noteOnly).toBe('Invoice:\n{{invoice_text}}\nBill of lading:\n{{bol_text}}');
    expect(options.fieldsOnly).toBe(
      'Payment instruction changed: {{payment_instruction_change}}\nDays since last vendor change: {{days_since_last_vendor_change}}',
    );
  });
});
