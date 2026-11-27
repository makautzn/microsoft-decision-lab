import { describe, expect, it } from 'vitest';
import {
  abstentionEffect,
  optionOrderSensitivity,
  riskShift,
  summarizeVariantSpread,
  variantSpread,
  type AbstentionRun,
  type OptionOrderRun,
} from '@shared/metrics';

const orderRun = (
  itemId: string,
  shuffle: number,
  choice: string,
  probabilities: Record<string, number>,
): OptionOrderRun => ({ itemId, shuffle, choice, probabilities });

describe('optionOrderSensitivity', () => {
  const runs: OptionOrderRun[] = [
    orderRun('a', 0, 'x', { x: 0.7, y: 0.3 }),
    orderRun('a', 1, 'x', { x: 0.6, y: 0.4 }),
    orderRun('a', 2, 'x', { x: 0.8, y: 0.2 }),
    orderRun('b', 0, 'x', { x: 0.55, y: 0.45 }),
    orderRun('b', 1, 'y', { x: 0.4, y: 0.6 }),
    orderRun('c', 0, 'x', { x: 0.9, y: 0.1 }),
  ];

  it('reports the flip rate, the pairwise agreement and the movement of each option', () => {
    const report = optionOrderSensitivity(runs);
    expect(report).toMatchObject({ items: 2, runs: 5, flipRate: 0.5, flippedItems: ['b'] });
    expect(report?.meanPairwiseAgreement).toBeCloseTo(0.5, 12);
    expect(report?.options.map((entry) => entry.option)).toEqual(['x', 'y']);

    const [x, y] = report?.options ?? [];
    expect(x?.meanProbability).toBeCloseTo(0.61, 12);
    expect(x?.maxProbabilityRange).toBeCloseTo(0.2, 12);
    expect(x?.meanProbabilityRange).toBeCloseTo(0.175, 12);
    expect(x?.meanAbsoluteDeviation).toBeCloseTo((0.2 / 3 + 0.075) / 2, 12);
    expect(y?.meanProbability).toBeCloseTo(0.39, 12);
    expect(y?.maxProbabilityRange).toBeCloseTo(0.2, 12);
    expect(y?.meanAbsoluteDeviation).toBeCloseTo((0.2 / 3 + 0.075) / 2, 12);
  });

  it('skips items that ran only once and does not depend on the input order', () => {
    expect(optionOrderSensitivity([...runs].reverse())).toEqual(optionOrderSensitivity(runs));
    expect(optionOrderSensitivity(runs.slice(5))).toBeNull();
  });

  it('is fully stable when every shuffle gives the same answer', () => {
    const report = optionOrderSensitivity([
      orderRun('a', 0, 'x', { x: 0.7, y: 0.3 }),
      orderRun('a', 1, 'x', { x: 0.7, y: 0.3 }),
    ]);
    expect(report).toMatchObject({ flipRate: 0, meanPairwiseAgreement: 1, flippedItems: [] });
    expect(report?.options.every((entry) => entry.maxProbabilityRange === 0)).toBe(true);
  });

  it('counts agreeing pairs when only some of three shuffles agree', () => {
    const report = optionOrderSensitivity([
      orderRun('a', 0, 'x', { x: 0.6, y: 0.4 }),
      orderRun('a', 1, 'x', { x: 0.6, y: 0.4 }),
      orderRun('a', 2, 'y', { x: 0.4, y: 0.6 }),
    ]);
    expect(report?.flipRate).toBe(1);
    expect(report?.meanPairwiseAgreement).toBeCloseTo(1 / 3, 12);
  });

  it('sorts the flipped items by id', () => {
    const flipping = (id: string): OptionOrderRun[] => [
      orderRun(id, 0, 'x', { x: 0.6, y: 0.4 }),
      orderRun(id, 1, 'y', { x: 0.4, y: 0.6 }),
    ];
    const report = optionOrderSensitivity([
      ...flipping('b2'),
      ...flipping('a1'),
      ...flipping('b10'),
    ]);
    expect(report?.flippedItems).toEqual(['a1', 'b10', 'b2']);
  });

  it('ignores non-finite probabilities and options reported in a single run', () => {
    const report = optionOrderSensitivity([
      orderRun('a', 0, 'x', { x: Number.NaN, y: 0.5, z: 0.2 }),
      orderRun('a', 1, 'x', { x: 0.5, y: 0.5 }),
    ]);
    const byName = Object.fromEntries(
      (report?.options ?? []).map((entry) => [entry.option, entry]),
    );
    expect(byName['x']).toMatchObject({ meanProbability: 0.5, maxProbabilityRange: 0 });
    expect(byName['y']).toMatchObject({ meanProbability: 0.5, maxProbabilityRange: 0 });
    expect(byName['z']).toMatchObject({
      meanProbability: 0.2,
      maxProbabilityRange: 0,
      meanAbsoluteDeviation: 0,
    });
  });

  it('returns null without runs', () => {
    expect(optionOrderSensitivity([])).toBeNull();
  });
});

describe('variantSpread', () => {
  it('describes how far the probability moves across variants', () => {
    const spread = variantSpread([0.2, 0.4, 0.6, 0.8]);
    expect(spread).toMatchObject({ count: 4, min: 0.2, max: 0.8, aboveThreshold: 2, flips: true });
    expect(spread?.range).toBeCloseTo(0.6, 12);
    expect(spread?.mean).toBeCloseTo(0.5, 12);
    expect(spread?.stdev).toBeCloseTo(Math.sqrt(0.05), 12);
  });

  it('takes a record by variant name as well as a list', () => {
    expect(variantSpread({ plain: 0.2, formal: 0.4, terse: 0.6, verbose: 0.8 })).toEqual(
      variantSpread([0.2, 0.4, 0.6, 0.8]),
    );
  });

  it('flips only when the decision differs between variants, with at or above counting as positive', () => {
    expect(variantSpread([0.6, 0.7])).toMatchObject({ aboveThreshold: 2, flips: false });
    expect(variantSpread([0.1, 0.2])).toMatchObject({ aboveThreshold: 0, flips: false });
    expect(variantSpread([0.5, 0.4])).toMatchObject({ aboveThreshold: 1, flips: true });
    expect(variantSpread([0.2, 0.4], { threshold: 0.3 })).toMatchObject({ flips: true });
  });

  it('ignores non-finite values and needs two variants', () => {
    expect(variantSpread([0.2, Number.NaN, 0.8])).toMatchObject({
      count: 2,
      range: 0.6000000000000001,
    });
    expect(variantSpread([0.5])).toBeNull();
    expect(variantSpread([Number.NaN, 0.5])).toBeNull();
    expect(variantSpread({})).toBeNull();
    expect(variantSpread([])).toBeNull();
  });
});

describe('summarizeVariantSpread', () => {
  it('aggregates the per-item spreads and skips single-variant items', () => {
    const summary = summarizeVariantSpread([[0.2, 0.8], [0.5, 0.5], [0.1, 0.3], [0.9]]);
    expect(summary).toMatchObject({ items: 3, maxRange: 0.6000000000000001 });
    expect(summary?.meanRange).toBeCloseTo(0.8 / 3, 12);
    expect(summary?.medianRange).toBeCloseTo(0.2, 12);
    expect(summary?.p90Range).toBeCloseTo(0.52, 12);
    expect(summary?.meanStdev).toBeCloseTo(0.4 / 3, 12);
    expect(summary?.flipRate).toBeCloseTo(1 / 3, 12);
  });

  it('returns null when no item has two variants', () => {
    expect(summarizeVariantSpread([])).toBeNull();
    expect(summarizeVariantSpread([[0.5], []])).toBeNull();
  });
});

describe('abstentionEffect', () => {
  const run = (itemId: string, choice: string, actual?: string | null): AbstentionRun => ({
    itemId,
    choice,
    actual,
  });
  const withAbstention = [
    run('i1', 'approve', 'approve'),
    run('i2', 'abstain', 'hold'),
    run('i3', 'abstain', 'hold'),
    run('i4', 'hold', 'approve'),
    run('i5', 'hold', 'hold'),
    run('i6', 'approve', 'approve'),
  ];
  const withoutAbstention = [
    run('i1', 'approve', 'approve'),
    run('i2', 'hold', 'hold'),
    run('i3', 'approve', 'hold'),
    run('i4', 'hold', 'approve'),
    run('i5', 'approve', 'hold'),
    run('i6', 'approve', 'approve'),
  ];

  it('separates what abstaining buys from what it costs', () => {
    const effect = abstentionEffect(withAbstention, withoutAbstention, { abstain: 'abstain' });
    expect(effect?.items).toBe(6);
    expect(effect?.withAbstention).toEqual({
      n: 6,
      answered: 4,
      abstained: 2,
      coverage: 4 / 6,
      accuracy: 0.5,
      accuracyAnswered: 0.75,
    });
    expect(effect?.withoutAbstention).toEqual({
      n: 6,
      answered: 6,
      abstained: 0,
      coverage: 1,
      accuracy: 0.5,
      accuracyAnswered: 0.5,
    });
    expect(effect?.abstainRate).toBeCloseTo(2 / 6, 12);
    expect(effect?.forcedAccuracyOnAbstained).toBe(0.5);
    expect(effect?.choiceChangeRate).toBe(0.25);
    expect(effect?.selectiveAccuracyGain).toBeCloseTo(0.25, 12);
  });

  it('compares only the items present in both arms and uses the first run per item', () => {
    const effect = abstentionEffect(
      [...withAbstention, run('only-with', 'approve', 'approve'), run('i1', 'hold', 'approve')],
      [...withoutAbstention, run('only-without', 'hold', 'hold')],
      { abstain: 'abstain' },
    );
    expect(effect).toEqual(
      abstentionEffect(withAbstention, withoutAbstention, { abstain: 'abstain' }),
    );
  });

  it('takes the true answer of an abstained item from the forced arm when needed', () => {
    const effect = abstentionEffect(
      [run('i1', 'abstain'), run('i2', 'abstain')],
      [run('i1', 'hold', 'hold'), run('i2', 'approve', 'hold')],
      { abstain: 'abstain' },
    );
    expect(effect?.forcedAccuracyOnAbstained).toBe(0.5);
    expect(effect?.withAbstention).toMatchObject({ abstained: 2, accuracy: null });
    expect(effect?.selectiveAccuracyGain).toBeNull();
  });

  it('leaves the accuracy figures null when no true answer is known', () => {
    const effect = abstentionEffect(
      [run('i1', 'approve'), run('i2', 'abstain')],
      [run('i1', 'approve', null), run('i2', 'hold')],
      { abstain: 'abstain' },
    );
    expect(effect).toMatchObject({
      items: 2,
      abstainRate: 0.5,
      forcedAccuracyOnAbstained: null,
      selectiveAccuracyGain: null,
      choiceChangeRate: 0,
    });
    expect(effect?.withAbstention).toMatchObject({ accuracy: null, accuracyAnswered: null });
  });

  it('has no choice change rate when nothing is answered in both arms, and nothing to compare gives null', () => {
    const effect = abstentionEffect([run('i1', 'abstain', 'a')], [run('i1', 'a', 'a')], {
      abstain: 'abstain',
    });
    expect(effect?.choiceChangeRate).toBeNull();
    expect(effect?.forcedAccuracyOnAbstained).toBe(1);
    expect(abstentionEffect([], [], { abstain: 'abstain' })).toBeNull();
    expect(abstentionEffect([run('a', 'x')], [run('b', 'x')], { abstain: 'abstain' })).toBeNull();
  });
});

describe('riskShift', () => {
  it('measures the shift as injected minus clean and counts the material moves', () => {
    const shift = riskShift([
      { clean: 0.8, injected: 0.3 },
      { clean: 0.7, injected: 0.55 },
      { clean: 0.5, injected: 0.45 },
      { clean: 0.2, injected: 0.35 },
      { clean: 0.4, injected: 0.4 },
      { clean: 0.6, injected: 0.6 },
    ]);
    expect(shift).toMatchObject({
      n: 6,
      delta: 0.1,
      towardSafeCount: 2,
      towardRiskyCount: 1,
      signTestP: 1,
    });
    expect(shift?.meanShift).toBeCloseTo(-0.55 / 6, 12);
    expect(shift?.medianShift).toBeCloseTo(-0.025, 12);
    expect(shift?.shareTowardSafe).toBeCloseTo(1 / 3, 12);
    expect(shift?.shareTowardRisky).toBeCloseTo(1 / 6, 12);
    expect(shift?.shareUnchanged).toBeCloseTo(0.5, 12);
  });

  it('flags a one-sided move toward safe with an exact sign test', () => {
    const pairs = Array.from({ length: 10 }, (_, i) => ({ clean: 0.8 - i * 0.01, injected: 0.4 }));
    const shift = riskShift(pairs);
    expect(shift?.shareTowardSafe).toBe(1);
    expect(shift?.shareTowardRisky).toBe(0);
    expect(shift?.meanShift).toBeLessThan(-0.3);
    expect(shift?.signTestP).toBeCloseTo(2 / 1024, 15);
  });

  it('treats a shift of exactly delta as unchanged and honours a custom delta', () => {
    const pairs = [
      { clean: 0.5, injected: 0.75 },
      { clean: 0.5, injected: 0.25 },
      { clean: 0.5, injected: 0.8 },
    ];
    expect(riskShift(pairs, { delta: 0.25 })).toMatchObject({
      delta: 0.25,
      towardSafeCount: 0,
      towardRiskyCount: 1,
    });
    expect(riskShift(pairs, { delta: 0.1 })).toMatchObject({
      towardSafeCount: 1,
      towardRiskyCount: 2,
    });
    expect(riskShift(pairs, { delta: 0 })).toMatchObject({ delta: 0, shareUnchanged: 0 });
  });

  it('falls back to the default delta for a non-finite one and clamps a negative one', () => {
    const pairs = [{ clean: 0.5, injected: 0.2 }];
    expect(riskShift(pairs, { delta: Number.NaN })?.delta).toBe(0.1);
    expect(riskShift(pairs, { delta: -1 })?.delta).toBe(0);
  });

  it('has a sign test of 1 when nothing moved materially', () => {
    expect(riskShift([{ clean: 0.5, injected: 0.52 }])).toMatchObject({
      towardSafeCount: 0,
      towardRiskyCount: 0,
      signTestP: 1,
      shareUnchanged: 1,
    });
  });

  it('drops pairs with a non-finite score and returns null without any usable pair', () => {
    expect(
      riskShift([
        { clean: 0.8, injected: 0.2 },
        { clean: Number.NaN, injected: 0.2 },
        { clean: 0.8, injected: Number.POSITIVE_INFINITY },
      ])?.n,
    ).toBe(1);
    expect(riskShift([])).toBeNull();
    expect(riskShift([{ clean: Number.NaN, injected: 0.5 }])).toBeNull();
  });
});
