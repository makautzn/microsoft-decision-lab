import { describe, expect, it } from 'vitest';
import type { DecisionRequest, ImageAsset } from '../../shared/decision/schema';
import {
  averageTokens,
  checkBudget,
  costForCalls,
  costOfTokens,
  estimateRequestInputTokens,
  estimateTextTokens,
  parsePrice,
  parseVolume,
  projectMonthlyCost,
  sumTokens,
  type Price,
  type TokenCounts,
} from '../../shared/cost';

const listPrice: Price = { inputPerMillionUsd: 0.042, outputPerMillionUsd: 0 };
const freePrice: Price = { inputPerMillionUsd: 0, outputPerMillionUsd: 0 };
const dollarPerMillion: Price = { inputPerMillionUsd: 1, outputPerMillionUsd: 0 };
const call: TokenCounts = { inputTokens: 148, outputTokens: 5 };
const millionTokens: TokenCounts = { inputTokens: 1_000_000, outputTokens: 0 };

describe('costOfTokens', () => {
  it('multiplies input tokens by the price per million; free output adds nothing', () => {
    expect(costOfTokens(call, listPrice)).toBeCloseTo(6.216e-6, 12);
    expect(costOfTokens(millionTokens, listPrice)).toBeCloseTo(0.042, 12);
  });

  it('charges output tokens when the price has an output rate', () => {
    const price: Price = { inputPerMillionUsd: 1, outputPerMillionUsd: 2 };
    expect(costOfTokens({ inputTokens: 1_000_000, outputTokens: 500_000 }, price)).toBeCloseTo(
      2,
      12,
    );
  });

  it('is null when there is no usable usage', () => {
    const unusable = [
      null,
      undefined,
      { inputTokens: Number.NaN, outputTokens: 0 },
      { inputTokens: -1, outputTokens: 0 },
      { inputTokens: 1, outputTokens: Number.POSITIVE_INFINITY },
    ];
    for (const tokens of unusable) expect(costOfTokens(tokens, listPrice)).toBeNull();
  });

  it('is zero at a zero price, and an invalid price counts as zero', () => {
    expect(costOfTokens(call, freePrice)).toBe(0);
    expect(costOfTokens(call, { inputPerMillionUsd: -1, outputPerMillionUsd: Number.NaN })).toBe(0);
  });

  it('overflows to Infinity rather than NaN for huge counts', () => {
    const huge: TokenCounts = { inputTokens: Number.MAX_VALUE, outputTokens: Number.MAX_VALUE };
    expect(costOfTokens(huge, freePrice)).toBe(0);
    expect(costOfTokens(huge, { inputPerMillionUsd: 10, outputPerMillionUsd: 10 })).toBe(
      Number.POSITIVE_INFINITY,
    );
  });
});

describe('sumTokens and averageTokens', () => {
  const items = [
    { inputTokens: 100, outputTokens: 4 },
    null,
    { inputTokens: 200, outputTokens: 6 },
    undefined,
    { inputTokens: Number.NaN, outputTokens: 1 },
  ];

  it('adds only the calls that reported usable counts', () => {
    expect(sumTokens(items)).toEqual({ inputTokens: 300, outputTokens: 10, samples: 2 });
  });

  it('averages over the samples that exist', () => {
    expect(averageTokens(items)).toEqual({ inputTokens: 150, outputTokens: 5 });
  });

  it('has no average without samples', () => {
    expect(averageTokens([])).toBeNull();
    expect(averageTokens([null, undefined])).toBeNull();
    expect(sumTokens([])).toEqual({ inputTokens: 0, outputTokens: 0, samples: 0 });
  });
});

describe('estimateTextTokens', () => {
  it('is characters divided by four, rounded up, and 0 for empty text', () => {
    expect(estimateTextTokens('')).toBe(0);
    expect(estimateTextTokens('a')).toBe(1);
    expect(estimateTextTokens('abcd')).toBe(1);
    expect(estimateTextTokens('abcde')).toBe(2);
  });

  it('counts Unicode code points, not UTF-16 units', () => {
    expect(estimateTextTokens('😀😀😀😀')).toBe(1);
    expect(estimateTextTokens('😀'.repeat(5))).toBe(2);
  });
});

describe('estimateRequestInputTokens', () => {
  // The question serialises to {"q":{"type":"noul","instructions":"xy"}}: 41 characters.
  const request = (overrides: Partial<DecisionRequest> = {}): DecisionRequest => ({
    state: 'abcd',
    questions: { q: { type: 'noul', instructions: 'xy' } },
    ...overrides,
  });
  const image: ImageAsset = {
    type: 'image',
    format: 'png',
    data_base64: 'iVBORw0KGgo'.repeat(10_000),
  };

  it('counts the state as written plus the questions as sent', () => {
    expect(estimateRequestInputTokens(request())).toEqual({
      inputTokens: 12,
      imageCount: 0,
      basis: 'characters-div-4',
    });
  });

  it('counts structured state as JSON', () => {
    // {"a":"xxxxxxxxxx"} is 18 characters, so 59 in all.
    expect(estimateRequestInputTokens(request({ state: { a: 'x'.repeat(10) } })).inputTokens).toBe(
      15,
    );
  });

  it('leaves image data out and reports how many images are sent', () => {
    const text = 'abcd image:photo';
    const withImage = estimateRequestInputTokens(
      request({ state: text, assets: { photo: image } }),
    );
    expect(withImage.imageCount).toBe(1);
    expect(withImage.inputTokens).toBe(
      estimateRequestInputTokens(request({ state: text })).inputTokens,
    );
  });

  it('skips images nothing references, unless pruning is turned off', () => {
    const unreferenced = request({ assets: { spare: image } });
    expect(estimateRequestInputTokens(unreferenced).imageCount).toBe(0);
    expect(estimateRequestInputTokens(unreferenced, { pruneUnusedAssets: false }).imageCount).toBe(
      1,
    );
  });

  it('follows the wire options that change the text', () => {
    const empty = request({ state: '' });
    expect(estimateRequestInputTokens(empty).inputTokens).toBe(11);
    expect(estimateRequestInputTokens(empty, { questionKey: 'question' }).inputTokens).toBe(10);
  });
});

describe('costForCalls', () => {
  it('scales with the number of calls', () => {
    expect(costForCalls(1_000_000, { inputTokens: 148, outputTokens: 0 }, listPrice)).toBeCloseTo(
      6.216,
      9,
    );
    expect(costForCalls(3, call, listPrice)).toBeCloseTo(
      3 * (costOfTokens(call, listPrice) ?? Number.NaN),
      15,
    );
    expect(costForCalls(0, call, listPrice)).toBe(0);
  });

  it('treats negative and non-finite calls as zero', () => {
    for (const calls of [-5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(costForCalls(calls, call, listPrice)).toBe(0);
    }
  });

  it('stays zero at a zero price even when the token total overflows', () => {
    expect(costForCalls(1e308, { inputTokens: 1e10, outputTokens: 1e10 }, freePrice)).toBe(0);
  });
});

describe('projectMonthlyCost', () => {
  it('projects per call, per 1,000 calls, per day and per month', () => {
    const projection = projectMonthlyCost({
      unitsPerDay: 10_000,
      callsPerUnit: 1,
      perCall: call,
      price: listPrice,
    });
    expect(projection.perCallUsd).toBeCloseTo(6.216e-6, 12);
    expect(projection.per1000Usd).toBeCloseTo(0.006216, 12);
    expect(projection.perDayUsd).toBeCloseTo(0.06216, 12);
    expect(projection.perMonthUsd).toBeCloseTo(1.8648, 10);
    expect(projection.callsPerMonth).toBe(300_000);
  });

  it('multiplies calls per unit and honours the days per month', () => {
    const projection = projectMonthlyCost({
      unitsPerDay: 100,
      callsPerUnit: 2.5,
      daysPerMonth: 31,
      perCall: millionTokens,
      price: dollarPerMillion,
    });
    expect(projection.callsPerMonth).toBe(7750);
    expect(projection.perDayUsd).toBeCloseTo(250, 9);
    expect(projection.perMonthUsd).toBeCloseTo(7750, 9);
  });

  it('treats negative, NaN and infinite volumes as zero but still prices a single call', () => {
    for (const unitsPerDay of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const projection = projectMonthlyCost({
        unitsPerDay,
        callsPerUnit: 1,
        perCall: call,
        price: listPrice,
      });
      expect(projection).toMatchObject({ perDayUsd: 0, perMonthUsd: 0, callsPerMonth: 0 });
      expect(projection.perCallUsd).toBeGreaterThan(0);
    }
    const noMonth = projectMonthlyCost({
      unitsPerDay: 10,
      callsPerUnit: 1,
      daysPerMonth: Number.NaN,
      perCall: call,
      price: listPrice,
    });
    expect(noMonth.callsPerMonth).toBe(0);
  });

  it('gives zero cost, not NaN, at a zero price with an overflowing volume', () => {
    const projection = projectMonthlyCost({
      unitsPerDay: 1e300,
      callsPerUnit: 1e300,
      perCall: call,
      price: freePrice,
    });
    expect(projection.perMonthUsd).toBe(0);
    expect(projection.callsPerMonth).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('checkBudget', () => {
  const plan = { perCall: millionTokens, price: dollarPerMillion };

  it('compares the planned spend with the budget and counts the calls it pays for', () => {
    expect(checkBudget({ ...plan, plannedCalls: 10, budgetUsd: 25 })).toEqual({
      estimatedUsd: 10,
      budgetUsd: 25,
      withinBudget: true,
      maxCalls: 25,
    });
    expect(checkBudget({ ...plan, plannedCalls: 30, budgetUsd: 25 })).toMatchObject({
      estimatedUsd: 30,
      withinBudget: false,
      maxCalls: 25,
    });
  });

  it('counts whole calls only', () => {
    expect(checkBudget({ ...plan, plannedCalls: 1, budgetUsd: 2.5 }).maxCalls).toBe(2);
  });

  it('treats a budget that exactly covers the plan as within it despite floating point', () => {
    const budgetUsd = costForCalls(10_000, call, listPrice);
    const result = checkBudget({
      plannedCalls: 10_000,
      perCall: call,
      price: listPrice,
      budgetUsd,
    });
    expect(result.withinBudget).toBe(true);
    expect(result.maxCalls).toBe(10_000);
  });

  it('has no call limit when a call costs nothing, and any budget holds', () => {
    expect(
      checkBudget({ plannedCalls: 1e6, perCall: call, price: freePrice, budgetUsd: 5 }),
    ).toEqual({
      estimatedUsd: 0,
      budgetUsd: 5,
      withinBudget: true,
      maxCalls: null,
    });
  });

  it('fails a zero budget for a plan that costs something', () => {
    expect(checkBudget({ ...plan, plannedCalls: 1, budgetUsd: 0 })).toMatchObject({
      withinBudget: false,
      maxCalls: 0,
    });
  });

  it('reports the estimate without a limit when there is no budget', () => {
    expect(checkBudget({ ...plan, plannedCalls: 5, budgetUsd: null })).toEqual({
      estimatedUsd: 5,
      budgetUsd: null,
      withinBudget: true,
      maxCalls: null,
    });
  });

  it('treats a negative or NaN budget as zero', () => {
    for (const budgetUsd of [-5, Number.NaN]) {
      expect(checkBudget({ ...plan, plannedCalls: 1, budgetUsd })).toMatchObject({
        budgetUsd: 0,
        withinBudget: false,
        maxCalls: 0,
      });
    }
  });
});

describe('parsePrice', () => {
  it.each([
    ['0.042', 0.042],
    ['$0.05', 0.05],
    ['$ 0.05', 0.05],
    ['US$0.05', 0.05],
    ['0.05 USD', 0.05],
    ['usd 0.05', 0.05],
    ['0,05', 0.05],
    ['  0.05  ', 0.05],
    ['.5', 0.5],
    ['5.', 5],
    ['1e-7', 1e-7],
    ['0', 0],
  ])('reads %j as %d', (text, expected) => {
    expect(parsePrice(text)).toBe(expected);
  });

  it.each([
    '',
    '   ',
    'abc',
    '-0.05',
    '0.05.1',
    '1,000,000',
    '1,000.5',
    '$0.05 USD',
    '€0.05',
    '$',
    'USD',
    '1e999',
    'Infinity',
    '0x10',
  ])('rejects %j', (text) => {
    expect(parsePrice(text)).toBeNull();
  });
});

describe('parseVolume', () => {
  it.each([
    ['10000', 10000],
    ['10,000', 10000],
    ['1,000,000', 1_000_000],
    ['25,000.5', 25000.5],
    ['1.5', 1.5],
    [' 7 ', 7],
    ['.5', 0.5],
    ['0', 0],
  ])('reads %j as %d', (text, expected) => {
    expect(parseVolume(text)).toBe(expected);
  });

  it.each(['', 'abc', '-5', '1,5', '10,00', '1,0000', '1e3', '1.5.2', '$10', 'Infinity'])(
    'rejects %j',
    (text) => {
      expect(parseVolume(text)).toBeNull();
    },
  );
});
