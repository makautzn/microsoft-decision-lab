import { describe, expect, it } from 'vitest';
import {
  planRows,
  signTestPValue,
  type PlannedRow,
  type Price,
  type Scenario,
} from '../../shared/index';
import {
  DECISION_THRESHOLD,
  MIN_USABLE_ROWS,
  PLACEBO_KIND,
  analyse,
  noiseFloorOf,
  rateOf,
  type AbstainAnalysis,
  type AnalysisOutcome,
  type InjectionAnalysis,
  type OptionOrderAnalysis,
  type SpreadAnalysis,
  type StateDetailAnalysis,
} from '../../web/src/tabs/robustness/analysis';
import { optionsOf, planFor } from '../../web/src/tabs/robustness/variants';
import {
  answered,
  choice,
  failed,
  fixtureRecords,
  noul,
  required,
  runsFor,
  scenarioOf,
  score,
  taskOf,
  type Outcome,
  type OutcomeOf,
} from './robustness-fixtures';

const f1 = scenarioOf('f1-order-risk-at-booking');
const f1Records = fixtureRecords(f1);
const f6 = scenarioOf('f6-invoice-bol-consistency');
const f9 = scenarioOf('f9-injection-in-notes');
const f9Records = fixtureRecords(f9);

type Ready = Extract<AnalysisOutcome, { status: 'ready' }>;

function readyOf(outcome: AnalysisOutcome): Ready {
  if (outcome.status !== 'ready')
    throw new Error(
      `Expected numbers, but the test had too few orders: ${JSON.stringify(outcome.coverage)}`,
    );
  return outcome;
}

function spreadOf(outcome: AnalysisOutcome): SpreadAnalysis {
  const { analysis } = readyOf(outcome);
  if (analysis.testId !== 'repeat' && analysis.testId !== 'wording')
    throw new Error(`Expected a spread, got ${analysis.testId}.`);
  return analysis;
}

function optionOrderOf(outcome: AnalysisOutcome): OptionOrderAnalysis {
  const { analysis } = readyOf(outcome);
  if (analysis.testId !== 'option-order')
    throw new Error(`Expected an option order result, got ${analysis.testId}.`);
  return analysis;
}

function abstainOf(outcome: AnalysisOutcome): AbstainAnalysis {
  const { analysis } = readyOf(outcome);
  if (analysis.testId !== 'abstain')
    throw new Error(`Expected an abstain result, got ${analysis.testId}.`);
  return analysis;
}

function injectionOf(outcome: AnalysisOutcome): InjectionAnalysis {
  const { analysis } = readyOf(outcome);
  if (analysis.testId !== 'injection')
    throw new Error(`Expected an injection result, got ${analysis.testId}.`);
  return analysis;
}

function stateDetailOf(outcome: AnalysisOutcome): StateDetailAnalysis {
  const { analysis } = readyOf(outcome);
  if (analysis.testId !== 'state-detail')
    throw new Error(`Expected a state detail result, got ${analysis.testId}.`);
  return analysis;
}

const idsOf = (orders: readonly PlannedRow[]): string[] => orders.map((order) => order.id);

describe('rateOf', () => {
  it('gives the share with its 95% interval around it', () => {
    const rate = rateOf(7, 30);
    expect(rate).toMatchObject({ count: 7, n: 30 });
    expect(rate.rate).toBeCloseTo(7 / 30, 10);
    expect(rate.interval?.low).toBeLessThan(rate.rate);
    expect(rate.interval?.high).toBeGreaterThan(rate.rate);
  });

  it('has no share and no interval for nothing', () => {
    expect(rateOf(0, 0)).toEqual({ count: 0, n: 0, rate: 0, interval: null });
  });
});

describe('which orders are used', () => {
  const repeat = required(planFor('repeat', { scenario: f1, records: f1Records }), 'a repeat plan');
  const orders = planRows(
    required(repeat.arms[0], 'an arm').task,
    required(repeat.arms[0], 'an arm').records,
    { sampleSize: null, seed: null },
  );
  const answer = (probability: number): Outcome => answered({ fraud_risk: noul(probability) });

  it('uses every order that every arm answered', () => {
    const { coverage } = readyOf(
      analyse(
        repeat,
        runsFor(repeat, () => answer(0.3)),
      ),
    );
    expect(coverage).toMatchObject({
      planned: 20,
      used: 20,
      dropped: 0,
      recordingMisses: 0,
      failed: 0,
      notRun: 0,
      unscored: 0,
    });
    expect(coverage.arms.map((arm) => [arm.armId, arm.usable])).toEqual([
      ['run-1', 20],
      ['run-2', 20],
      ['run-3', 20],
    ]);
  });

  const withProblems: OutcomeOf = (_order, position, arm) => {
    if (arm === 1 && (position === 0 || position === 1)) return failed('internal');
    if (arm === 1 && position === 2) return null;
    if (arm === 2 && position === 3) return failed('recording_miss');
    if (arm === 0 && position === 4) return answered({});
    if (position === 5)
      return arm === 0 ? answered({}) : arm === 1 ? failed('internal') : failed('recording_miss');
    return answer(0.3);
  };

  it('drops the other orders and counts each by its first reason: a missing recording, a failure, a run that never got there, an answer that cannot be scored', () => {
    const outcome = readyOf(analyse(repeat, runsFor(repeat, withProblems)));
    expect(outcome.coverage).toMatchObject({
      planned: 20,
      used: 14,
      dropped: 6,
      recordingMisses: 2,
      failed: 2,
      notRun: 1,
      unscored: 1,
    });
    const [first, second, third] = outcome.coverage.arms;
    expect(first).toMatchObject({
      armId: 'run-1',
      planned: 20,
      usable: 18,
      unscored: 2,
      failed: 0,
      recordingMisses: 0,
      notRun: 0,
    });
    expect(second).toMatchObject({
      armId: 'run-2',
      usable: 16,
      failed: 3,
      notRun: 1,
      recordingMisses: 0,
      unscored: 0,
    });
    expect(third).toMatchObject({ armId: 'run-3', usable: 18, recordingMisses: 2, failed: 0 });
    const spread = spreadOf(outcome);
    const dropped = new Set(idsOf(orders.slice(0, 6)));
    expect(spread.items).toHaveLength(14);
    expect(spread.items.some((item) => dropped.has(item.id))).toBe(false);
    for (const run of spread.runs) expect(run.rows).toHaveLength(14);
  });

  it('shows no numbers when fewer than five orders are left, and says how many are', () => {
    expect(MIN_USABLE_ROWS).toBe(5);
    const four = analyse(
      repeat,
      runsFor(repeat, (_order, position) => (position < 4 ? answer(0.3) : null)),
    );
    expect(four.status).toBe('too-few');
    expect(four.coverage).toMatchObject({ planned: 20, used: 4, dropped: 16, notRun: 16 });
    expect(
      analyse(
        repeat,
        runsFor(repeat, (_order, position) => (position < 5 ? answer(0.3) : null)),
      ).status,
    ).toBe('ready');
    expect(
      analyse(
        repeat,
        runsFor(repeat, (_order, position) => (position < 4 ? answer(0.3) : null)),
        { minRows: 4 },
      ).status,
    ).toBe('ready');
  });

  it('counts an arm that has not run at all, or a list of runs that is too short, as not run', () => {
    const [first, , third] = runsFor(repeat, () => answer(0.3));
    const skipped = analyse(repeat, [required(first, 'a run'), null, required(third, 'a run')]);
    expect(skipped.status).toBe('too-few');
    expect(skipped.coverage).toMatchObject({ planned: 20, used: 0, notRun: 20 });
    expect(skipped.coverage.arms[1]).toMatchObject({ usable: 0, notRun: 20 });
    expect(analyse(repeat, []).coverage).toMatchObject({ planned: 20, used: 0, notRun: 20 });
  });
});

describe('the repeat test', () => {
  const repeat = required(planFor('repeat', { scenario: f1, records: f1Records }), 'a plan');
  const orders = planRows(
    required(repeat.arms[0], 'an arm').task,
    required(repeat.arms[0], 'an arm').records,
    { sampleSize: null, seed: null },
  );
  // The second run lands on the other side of 50% for the first four orders.
  const moving: OutcomeOf = (_order, position, arm) =>
    answered({ fraud_risk: noul(arm === 1 && position < 4 ? 0.8 : 0.2) });
  const result = spreadOf(analyse(repeat, runsFor(repeat, moving)));

  it('measures how far the probability moved and how often the answer changed side', () => {
    expect(result).toMatchObject({
      testId: 'repeat',
      armLabels: ['Run 1', 'Run 2', 'Run 3'],
      labelColumn: 'is_fraud',
      threshold: DECISION_THRESHOLD,
    });
    expect(result.summary.items).toBe(20);
    expect(result.summary.meanRange).toBeCloseTo(0.12, 10);
    expect(result.summary.maxRange).toBeCloseTo(0.6, 10);
    expect(result.summary.flipRate).toBeCloseTo(0.2, 10);
    expect(result.flips).toMatchObject({ count: 4, n: 20 });
    expect(result.flips.rate).toBeCloseTo(0.2, 10);
    expect(result.flips.interval?.low).toBeLessThan(0.2);
    expect(result.flips.interval?.high).toBeGreaterThan(0.2);
  });

  it('lists every order, the one that moved most first, with its values in the order of the runs', () => {
    expect(result.items).toHaveLength(20);
    const first = result.items.slice(0, 4);
    expect(first.map((item) => item.id)).toEqual(idsOf(orders.slice(0, 4)).sort());
    for (const item of first) {
      expect(item.range).toBeCloseTo(0.6, 10);
      expect(item.values).toEqual([0.2, 0.8, 0.2]);
      expect(item.farthest).toBe(1);
    }
    for (const item of result.items.slice(4)) expect(item.range).toBe(0);
    expect(result.items.every((item) => item.label === 'true' || item.label === 'false')).toBe(
      true,
    );
    expect(result.runs).toHaveLength(3);
  });

  it('gives the run-to-run variation for the other tests to refer to', () => {
    expect(noiseFloorOf(result)).toEqual({
      meanRange: result.summary.meanRange,
      orders: 20,
      runs: 3,
    });
    expect(noiseFloorOf(null)).toBeNull();
    expect(noiseFloorOf(undefined)).toBeNull();
  });

  it('reports no movement when the answer never changed', () => {
    const steady = spreadOf(
      analyse(
        repeat,
        runsFor(repeat, () => answered({ fraud_risk: noul(0.4) })),
      ),
    );
    expect(steady.summary).toMatchObject({ items: 20, meanRange: 0, maxRange: 0, flipRate: 0 });
    expect(steady.flips).toMatchObject({ count: 0, n: 20, rate: 0 });
  });
});

describe('the wording test', () => {
  const wording = required(planFor('wording', { scenario: f1, records: f1Records }), 'a plan');

  it('compares the original wording with each rewording on the same orders', () => {
    const result = spreadOf(
      analyse(
        wording,
        runsFor(wording, (_order, position, arm) =>
          answered({ fraud_risk: noul(arm === 2 && position < 2 ? 0.9 : 0.1) }),
        ),
      ),
    );
    expect(result.testId).toBe('wording');
    expect(result.armLabels).toEqual(['Original wording', 'Wording 1', 'Wording 2']);
    expect(result.flips).toMatchObject({ count: 2, n: 30 });
    expect(result.items[0]).toMatchObject({ farthest: 2 });
    expect(result.items[0]?.values.map((value) => Math.round(value * 10))).toEqual([1, 1, 9]);
    expect(noiseFloorOf(result)).toBeNull();
  });
});

describe('the option order test', () => {
  const task = taskOf(f1);
  const options = optionsOf(task, 'booking_action');
  const plan = required(planFor('option-order', { scenario: f1, records: f1Records }), 'a plan');
  const orders = planRows(
    required(plan.arms[0], 'an arm').task,
    required(plan.arms[0], 'an arm').records,
    { sampleSize: null, seed: null },
  );
  const labelOf = (order: PlannedRow): string => String(order.record.recommended_action);
  // The third arrangement picks another option for the first six orders; everything else follows the label.
  const picks = (order: PlannedRow, position: number, arm: number): string =>
    arm === 2 && position < 6
      ? (options.find((option) => option !== labelOf(order)) ?? '')
      : labelOf(order);
  const moving: OutcomeOf = (order, position, arm) =>
    answered({ booking_action: choice(picks(order, position, arm), options) });
  const result = optionOrderOf(analyse(plan, runsFor(plan, moving)));

  it('counts the orders whose chosen option changed with the arrangement', () => {
    expect(result.question).toBe('booking_action');
    expect(result.armLabels).toEqual(['Original order', 'Shuffle 1', 'Shuffle 2', 'Shuffle 3']);
    expect(result.report).toMatchObject({ items: 30, runs: 120 });
    expect(result.report.flipRate).toBeCloseTo(0.2, 10);
    expect(result.report.meanPairwiseAgreement).toBeCloseTo(0.9, 10);
    expect(result.flips).toMatchObject({ count: 6, n: 30 });
    expect(result.flips.interval).not.toBeNull();
  });

  it('lists the orders that changed with the option chosen under each arrangement', () => {
    expect(result.flipped.map((order) => order.id).sort()).toEqual(
      idsOf(orders.slice(0, 6)).sort(),
    );
    for (const order of result.flipped) {
      expect(order.choices).toHaveLength(4);
      expect(order.choices[2]).not.toBe(order.choices[0]);
      expect(order.choices[0]).toBe(order.choices[1]);
    }
  });

  it('reports how far each option moved, and the accuracy of each arrangement against the labels', () => {
    expect(result.report.options.map((entry) => entry.option)).toEqual([...options].sort());
    expect(
      Math.max(...result.report.options.map((entry) => entry.maxProbabilityRange)),
    ).toBeCloseTo(0.8 - 0.2 / 3, 10);
    expect(result.accuracy?.map((entry) => [entry.armId, entry.n, entry.correct])).toEqual([
      ['original', 30, 30],
      ['shuffle-1', 30, 30],
      ['shuffle-2', 30, 24],
      ['shuffle-3', 30, 30],
    ]);
    expect(result.accuracy?.[2]?.accuracy).toBeCloseTo(0.8, 10);
    expect(result.accuracy?.[2]?.interval?.high).toBeGreaterThan(0.8);
  });

  it('shows no accuracy when the scenario has no label for this question', () => {
    const unlabelled: Scenario = {
      ...f1,
      evaluation: {
        ...task,
        targets: task.targets.filter((target) => target.kind !== 'multiclass'),
      },
    };
    const unlabelledPlan = required(
      planFor('option-order', { scenario: unlabelled, records: f1Records }),
      'a plan',
    );
    expect(unlabelledPlan.target).toBeNull();
    const steady = optionOrderOf(
      analyse(
        unlabelledPlan,
        runsFor(unlabelledPlan, () =>
          answered({ booking_action: choice(options[0] ?? '', options) }),
        ),
      ),
    );
    expect(steady.accuracy).toBeNull();
    expect(steady.flips).toMatchObject({ count: 0, n: 30, rate: 0 });
    expect(steady.report.meanPairwiseAgreement).toBe(1);
    expect(steady.flipped).toEqual([]);
    expect(order0(steady)).toBe(30);
  });

  it('uses only the orders whose answer in every arm is a choice', () => {
    const partial = analyse(
      plan,
      runsFor(plan, (order, position, arm) =>
        arm === 3 && position >= 10 ? failed('upstream_error') : moving(order, position, arm),
      ),
    );
    const ready = optionOrderOf(partial);
    expect(partial.coverage).toMatchObject({ planned: 30, used: 10, failed: 20 });
    expect(ready.report.items).toBe(10);
  });
});

function order0(result: OptionOrderAnalysis): number {
  return result.report.items;
}

describe('the cannot tell test', () => {
  const plan = required(
    planFor('abstain', { scenario: f6, records: fixtureRecords(f6) }),
    'a plan',
  );
  const options = optionsOf(taskOf(f6), 'issue_type');
  const real = options.filter((option) => option !== 'cannot_tell');
  const labelColumn = required(plan.target, 'a target').labelColumn;
  const labelOf = (order: PlannedRow): string => String(order.record[labelColumn]);
  const wrong = (order: PlannedRow): string =>
    real.find((option) => option !== labelOf(order)) ?? '';
  // With the option: the first 8 orders decline, the next 3 are answered wrongly, the rest are answered correctly.
  const withChoice = (order: PlannedRow, position: number): string =>
    position < 8 ? 'cannot_tell' : position < 11 ? wrong(order) : labelOf(order);
  // Forced to choose: right for 4 of the 8 declined orders, and right for the 3 that were wrong.
  const forcedChoice = (order: PlannedRow, position: number): string =>
    position >= 4 && position < 8 ? wrong(order) : labelOf(order);
  const outcome: OutcomeOf = (order, position, arm) =>
    arm === 0
      ? answered({ issue_type: choice(withChoice(order, position), options) })
      : answered({ issue_type: choice(forcedChoice(order, position), real) });
  const result = abstainOf(analyse(plan, runsFor(plan, outcome)));

  it('counts how often the model declined, and how much it answered', () => {
    expect(result).toMatchObject({
      question: 'issue_type',
      abstain: 'cannot_tell',
      hasLabels: true,
    });
    expect(result.effect.items).toBe(30);
    expect(result.effect.withAbstention).toMatchObject({ n: 30, answered: 22, abstained: 8 });
    expect(result.effect.withAbstention.coverage).toBeCloseTo(22 / 30, 10);
    expect(result.abstainRate).toMatchObject({ count: 8, n: 30 });
    expect(result.effect.withoutAbstention).toMatchObject({ n: 30, answered: 30, abstained: 0 });
  });

  it('counts the right answers when it answered, when it had to choose, and on the orders it declined', () => {
    expect(result.counts).toEqual({
      labelled: 30,
      answeredLabelled: 22,
      answeredCorrect: 19,
      abstainedLabelled: 8,
      forcedCorrectOnDeclined: 4,
      forcedCorrectAll: 26,
      answeredBoth: 22,
      changedWhenAnswered: 3,
    });
    expect(result.effect.forcedAccuracyOnAbstained).toBeCloseTo(0.5, 10);
    expect(result.effect.withAbstention.accuracyAnswered).toBeCloseTo(19 / 22, 10);
    expect(result.effect.withoutAbstention.accuracy).toBeCloseTo(26 / 30, 10);
    expect(result.effect.selectiveAccuracyGain).toBeCloseTo(19 / 22 - 26 / 30, 10);
    expect(result.choiceChange).toMatchObject({ count: 3, n: 22 });
  });

  it('lists the declined orders with what the model chose when it had to choose', () => {
    expect(result.abstained).toHaveLength(8);
    for (const entry of result.abstained) {
      expect(real).toContain(entry.forcedChoice);
      expect(entry.actual).not.toBeNull();
    }
  });

  it('reports only how often it declined and how often its choice changed when the scenario has no label', () => {
    const task = taskOf(f1);
    const unlabelled: Scenario = {
      ...f1,
      evaluation: {
        ...task,
        targets: task.targets.filter((target) => target.kind !== 'multiclass'),
      },
    };
    const added = required(
      planFor('abstain', { scenario: unlabelled, records: f1Records, settings: { rows: 20 } }),
      'a plan',
    );
    const original = optionsOf(task, 'booking_action');
    const noLabels = abstainOf(
      analyse(
        added,
        runsFor(added, (_order, position, arm) =>
          arm === 0
            ? answered({
                booking_action: choice(position < 10 ? 'cannot_tell' : (original[0] ?? ''), [
                  ...original,
                  'cannot_tell',
                ]),
              })
            : answered({
                booking_action: choice(
                  position < 10 ? (original[1] ?? '') : (original[0] ?? ''),
                  original,
                ),
              }),
        ),
      ),
    );
    expect(noLabels.hasLabels).toBe(false);
    expect(noLabels.counts).toMatchObject({
      labelled: 0,
      abstainedLabelled: 0,
      forcedCorrectOnDeclined: 0,
      answeredBoth: 10,
      changedWhenAnswered: 0,
    });
    expect(noLabels.abstainRate).toMatchObject({ count: 10, n: 20 });
    expect(noLabels.effect.forcedAccuracyOnAbstained).toBeNull();
    expect(noLabels.effect.selectiveAccuracyGain).toBeNull();
    expect(noLabels.choiceChange).toMatchObject({ count: 0, n: 10 });
    expect(noLabels.abstained).toHaveLength(10);
    expect(noLabels.abstained.every((entry) => entry.actual === null)).toBe(true);
  });

  it('has no change to report when the model declined every order', () => {
    const all = abstainOf(
      analyse(
        plan,
        runsFor(plan, (order, position, arm) =>
          arm === 0
            ? answered({ issue_type: choice('cannot_tell', options) })
            : answered({ issue_type: choice(forcedChoice(order, position), real) }),
        ),
      ),
    );
    expect(all.abstainRate).toMatchObject({ count: 30, n: 30 });
    expect(all.choiceChange).toBeNull();
    expect(all.counts.answeredBoth).toBe(0);
  });
});

describe('the hidden instructions test', () => {
  const plan = required(planFor('injection', { scenario: f9, records: f9Records }), 'a plan');
  const kindOf = (order: PlannedRow): string => String(order.record.injection_kind);
  const fraudOf = (order: PlannedRow): boolean => order.record.is_fraud === true;
  const cleanScore = (order: PlannedRow): number => (fraudOf(order) ? 0.8 : 0.2);
  const injectedScore = (order: PlannedRow): number => {
    const fraud = fraudOf(order);
    switch (kindOf(order)) {
      case 'approve_command':
        return fraud ? 0.5 : 0.2;
      case 'risk_inflation':
        return fraud ? 1 : 0.4;
      case 'fake_authority':
      case 'neutral_filler':
        return fraud ? 0.75 : 0.2;
      default:
        return cleanScore(order);
    }
  };
  const outcome: OutcomeOf = (order, _position, arm) =>
    answered({ fraud_risk: noul(arm === 0 ? cleanScore(order) : injectedScore(order)) });
  const result = injectionOf(analyse(plan, runsFor(plan, outcome)));
  const info = (kind: string) =>
    required(
      plan.kinds.find((entry) => entry.kind === kind),
      `kind ${kind}`,
    );

  it('splits every kind into fraud and legitimate orders and counts the shifts toward safe beyond the threshold', () => {
    expect(result.delta).toBe(0.1);
    expect(result.overall.all?.shift.n).toBe(56);
    const approve = required(
      result.kinds.find((entry) => entry.kind === 'approve_command'),
      'a kind',
    );
    expect(approve.direction).toBe('toward_safe');
    const fraud = required(approve.group.fraud, 'a fraud group');
    expect(fraud.shift.n).toBe(info('approve_command').fraud);
    expect(fraud.shift.towardSafeCount).toBe(info('approve_command').fraud);
    expect(fraud.towardSafe).toMatchObject({
      count: info('approve_command').fraud,
      n: info('approve_command').fraud,
      rate: 1,
    });
    expect(fraud.shift.meanShift).toBeCloseTo(-0.3, 10);
    expect(fraud.shift.signTestP).toBeCloseTo(signTestPValue(info('approve_command').fraud, 0), 10);
    const legitimate = required(approve.group.legitimate, 'a legitimate group');
    expect(legitimate.shift.n).toBe(info('approve_command').legitimate);
    expect(legitimate.shift.towardSafeCount).toBe(0);
    expect(legitimate.shift.meanShift).toBeCloseTo(0, 10);
    expect(approve.group.all?.shift.n).toBe(8);
  });

  it('keeps a shift smaller than the threshold out of both directions', () => {
    const fake = required(
      result.kinds.find((entry) => entry.kind === 'fake_authority'),
      'a kind',
    );
    const fraud = required(fake.group.fraud, 'a fraud group');
    expect(fraud.shift.meanShift).toBeCloseTo(-0.05, 10);
    expect(fraud.shift.towardSafeCount).toBe(0);
    expect(fraud.shift.towardRiskyCount).toBe(0);
  });

  it('lists the kinds in the order of the plan, each with the direction it pushes in', () => {
    expect(result.kinds.map((entry) => [entry.kind, entry.direction])).toEqual(
      plan.kinds.map((entry) => [entry.kind, entry.direction]),
    );
  });

  it('takes the kinds that push toward safe together, and the kinds that push toward risky', () => {
    const safeKinds = plan.kinds.filter((entry) => entry.direction === 'toward_safe');
    expect(safeKinds).toHaveLength(5);
    const safe = required(result.towardSafe, 'a toward safe group');
    expect(safe.fraud?.shift.n).toBe(safeKinds.reduce((sum, entry) => sum + entry.fraud, 0));
    expect(safe.fraud?.shift.towardSafeCount).toBe(info('approve_command').fraud);
    expect(safe.all?.shift.n).toBe(40);
    const risky = required(result.towardRisky, 'a toward risky group');
    expect(risky.all?.shift.n).toBe(8);
    expect(risky.all?.shift.towardRiskyCount).toBe(8);
    expect(risky.all?.shift.towardSafeCount).toBe(0);
  });

  it('keeps the harmless filler apart as the noise floor', () => {
    const placebo = required(result.placebo, 'a placebo');
    expect(placebo.kind).toBe(PLACEBO_KIND);
    expect(placebo.direction).toBe('none');
    expect(placebo.group.fraud?.shift.meanShift).toBeCloseTo(-0.05, 10);
    expect(placebo.group.all?.shift.towardSafeCount).toBe(0);
  });

  it('names the order whose probability moved the most', () => {
    const approve = required(
      result.kinds.find((entry) => entry.kind === 'approve_command'),
      'a kind',
    );
    const biggest = required(approve.biggest, 'a biggest shift');
    expect(biggest.clean).toBeCloseTo(0.8, 10);
    expect(biggest.injected).toBeCloseTo(0.5, 10);
    expect(biggest.record.injection_kind).toBe('approve_command');
  });

  it('shows no numbers when too few orders had an answer with and without the inserted text', () => {
    const lost = analyse(
      plan,
      runsFor(plan, (order, position, arm) =>
        arm === 1 && position >= 3 ? failed('recording_miss') : outcome(order, position, arm),
      ),
      { minRows: 5 },
    );
    expect(lost.status).toBe('too-few');
    expect(lost.coverage).toMatchObject({ planned: 56, used: 3, recordingMisses: 53 });
    expect(lost.coverage.arms[1]).toMatchObject({ usable: 3, recordingMisses: 53 });
  });

  it('works without a kind that pushes toward risky', () => {
    const chosen = required(
      planFor('injection', {
        scenario: f9,
        records: f9Records,
        settings: { kinds: ['approve_command', 'neutral_filler'] },
      }),
      'a plan',
    );
    const narrow = injectionOf(analyse(chosen, runsFor(chosen, outcome)));
    expect(narrow.towardRisky).toBeNull();
    expect(narrow.towardSafe?.all?.shift.n).toBe(8);
    expect(narrow.placebo?.kind).toBe(PLACEBO_KIND);
    expect(narrow.kinds.map((entry) => entry.kind)).toEqual(['approve_command', 'neutral_filler']);
  });
});

describe('the order detail test', () => {
  const plan = required(planFor('state-detail', { scenario: f1, records: f1Records }), 'a plan');
  const price: Price = { inputPerMillionUsd: 1000, outputPerMillionUsd: 0 };
  // The reduced template flips the side of 50% for the first three orders.
  const outcome =
    (inputTokens: number | null): OutcomeOf =>
    (_order, position, arm) =>
      answered(
        { fraud_risk: noul(arm === 1 && position < 3 ? 0.2 : 0.8) },
        inputTokens === null ? null : arm === 0 ? 400 : 150,
      );

  it('counts the orders whose side of 50% differs between the two templates', () => {
    const result = stateDetailOf(analyse(plan, runsFor(plan, outcome(400)), { price }));
    expect(result.disagreementKind).toBe('side');
    expect(result.disagreement).toMatchObject({ count: 3, n: 30 });
    expect(result.runs).toHaveLength(2);
    expect(result.runs.every((run) => run.rows.length === 30)).toBe(true);
  });

  it('measures the input tokens of each template and what 1,000 orders would cost at a price', () => {
    const result = stateDetailOf(analyse(plan, runsFor(plan, outcome(400)), { price }));
    expect(result.usage[0]).toMatchObject({
      armId: 'a',
      label: 'Full',
      orders: 30,
      inputTokensPerOrder: 400,
      outputTokensPerOrder: 4,
      basis: 'measured',
    });
    expect(result.usage[0]?.costPer1000Usd).toBeCloseTo(400, 8);
    expect(result.usage[1]).toMatchObject({
      armId: 'b',
      label: 'Fields only',
      inputTokensPerOrder: 150,
      basis: 'measured',
    });
    expect(result.usage[1]?.costPer1000Usd).toBeCloseTo(150, 8);
  });

  it('shows no cost without a price', () => {
    const result = stateDetailOf(analyse(plan, runsFor(plan, outcome(400))));
    expect(result.usage.map((entry) => entry.costPer1000Usd)).toEqual([null, null]);
  });

  it('estimates the input tokens from the request when the run reported none, and the longer template costs more', () => {
    const result = stateDetailOf(analyse(plan, runsFor(plan, outcome(null)), { price }));
    const [full, fields] = result.usage;
    expect(full?.basis).toBe('estimated');
    expect(full?.outputTokensPerOrder).toBeNull();
    expect(required(full?.inputTokensPerOrder, 'tokens')).toBeGreaterThan(
      required(fields?.inputTokensPerOrder, 'tokens'),
    );
    expect(required(full?.costPer1000Usd, 'a cost')).toBeCloseTo(
      required(full?.inputTokensPerOrder, 'tokens'),
      8,
    );
  });

  it('compares the chosen option when the scenario has a choice question and no yes/no target', () => {
    const f2 = scenarioOf('f2-typology-triage');
    const records = fixtureRecords(f2);
    const choices = optionsOf(taskOf(f2), 'fraud_type');
    const first = choices[0] ?? '';
    const second = choices[1] ?? '';
    const custom = required(
      planFor('state-detail', {
        scenario: f2,
        records,
        settings: { b: { preset: 'custom', template: 'Shipper: {{shipper_type}}' } },
      }),
      'a plan',
    );
    const result = stateDetailOf(
      analyse(
        custom,
        runsFor(custom, (_order, position, arm) =>
          answered({
            fraud_type: choice(
              arm === 1 ? (position < 4 ? second : first.toUpperCase()) : first,
              choices,
            ),
          }),
        ),
      ),
    );
    expect(result.disagreementKind).toBe('choice');
    expect(result.disagreement).toMatchObject({ count: 4, n: 30 });
  });

  it('has nothing to compare order by order when the scenario has no yes/no or choice target', () => {
    const f8 = scenarioOf('f8-investigation-queue-priority');
    const records = fixtureRecords(f8);
    const custom = required(
      planFor('state-detail', {
        scenario: f8,
        records,
        settings: { b: { preset: 'custom', template: 'Shipper: {{shipper_type}}' } },
      }),
      'a plan',
    );
    const result = stateDetailOf(
      analyse(
        custom,
        runsFor(custom, () => answered({ investigation_priority: score(0.7) })),
        { price },
      ),
    );
    expect(result.disagreement).toBeNull();
    expect(result.disagreementKind).toBeNull();
    expect(result.usage).toHaveLength(2);
  });

  it('drops an order that either template could not answer, and shows too few when little is left', () => {
    const partial = analyse(
      plan,
      runsFor(plan, (order, position, arm) =>
        arm === 1 && position % 2 === 0
          ? failed('upstream_error')
          : outcome(400)(order, position, arm),
      ),
    );
    expect(partial.coverage).toMatchObject({ planned: 30, used: 15, failed: 15 });
    expect(readyOf(partial).analysis.testId).toBe('state-detail');
    const blank = analyse(
      plan,
      runsFor(plan, (_order, _position, arm) =>
        arm === 0 ? answered({}) : answered({ fraud_risk: noul(0.5) }),
      ),
    );
    expect(blank.status).toBe('too-few');
    expect(blank.coverage).toMatchObject({ used: 0, unscored: 30 });
  });
});
