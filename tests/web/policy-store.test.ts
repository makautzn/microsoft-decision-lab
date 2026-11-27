import { beforeEach, describe, expect, it } from 'vitest';
import { optimizeBands, type BinaryPoint } from '@shared/index';
import {
  BAND_OFF,
  BASE_RATE_MAX,
  BASE_RATE_MIN,
  DEFAULT_BANDS,
  DEFAULT_BASE_RATE,
  DEFAULT_CAPACITY,
  ILLUSTRATIVE_COSTS,
} from '../../web/src/tabs/policy/defaults';
import {
  FIELD_NAMES,
  RATE_SLIDER_MAX,
  THRESHOLD_SLIDER_MAX,
  clampBaseRate,
  describeValue,
  fieldProblem,
  floorThreshold,
  formatField,
  parseField,
  positionToRate,
  positionToThreshold,
  rateToPosition,
  thresholdToPosition,
  type FieldName,
} from '../../web/src/tabs/policy/fields';
import {
  editField,
  enterPolicyScope,
  getPolicyStore,
  rememberDatasetRate,
  rememberDatasetRates,
  resetPolicyStore,
  selectTarget,
  setBands,
  setFieldValue,
  subscribePolicyStore,
  targetChoice,
} from '../../web/src/tabs/policy/policyStore';

/** The number a field text parses to, or the message that says why it does not. */
function read(name: FieldName, text: string): number | string {
  const result = parseField(name, text);
  return result.ok ? result.value : result.message;
}

describe('parseField', () => {
  it.each<[FieldName, string, number]>([
    ['missedFraud', '250', 250],
    ['missedFraud', '0', 0],
    ['missedFraud', ' $1,250.50 ', 1250.5],
    ['missedFraud', '.5', 0.5],
    ['missedFraud', '5.', 5],
    ['reviewCase', '8', 8],
    ['falseHold', '1000000000', 1e9],
    ['reviewerRecall', '90', 0.9],
    ['reviewerRecall', '100%', 1],
    ['reviewerRecall', '33.3', 0.333],
    ['baseRate', '1', 0.01],
    ['baseRate', '0.01', 0.0001],
    ['baseRate', '99.9', 0.999],
    ['reviewFrom', '30', 0.3],
    ['reviewFrom', '12.5', 0.125],
    ['reviewFrom', '0', 0],
    ['holdFrom', '100', 1],
    ['holdFrom', ' OFF ', BAND_OFF],
    ['ordersPerDay', '5,000', 5000],
    ['reviewsPerDay', '0', 0],
  ])('reads %s from "%s"', (name, text, expected) => {
    expect(read(name, text)).toBe(expected);
  });

  it.each<[FieldName, string, string]>([
    ['missedFraud', '', 'Enter a number.'],
    ['missedFraud', '   ', 'Enter a number.'],
    ['missedFraud', '-', 'Enter a number.'],
    ['missedFraud', '$', 'Enter a number.'],
    ['missedFraud', '12abc', 'Use digits only, for example 250.'],
    ['missedFraud', '1e3', 'Use digits only, for example 250.'],
    ['missedFraud', 'NaN', 'Use digits only, for example 250.'],
    ['missedFraud', '1,2,3', 'Use digits only, for example 250.'],
    ['missedFraud', '-5', 'Use 0 or more.'],
    ['missedFraud', '1000000001', 'Use 1 billion or less.'],
    ['missedFraud', '9'.repeat(400), 'Enter a smaller number.'],
    ['reviewerRecall', '101', 'Use a number from 0 to 100.'],
    ['reviewerRecall', 'high', 'Use digits only, for example 90.'],
    ['baseRate', '0', 'Use a number from 0.01 to 99.9.'],
    ['baseRate', '100', 'Use a number from 0.01 to 99.9.'],
    ['baseRate', 'x', 'Use digits only, for example 1.'],
    ['reviewFrom', '', 'Enter a number from 0 to 100, or Off.'],
    ['reviewFrom', '101', 'Use a number from 0 to 100, or Off.'],
    ['holdFrom', '-1', 'Use a number from 0 to 100, or Off.'],
    ['holdFrom', 'abc', 'Use digits only, for example 30, or Off.'],
    ['ordersPerDay', '0', 'Use 1 or more.'],
    ['ordersPerDay', '1.5', 'Use a whole number, for example 5000.'],
    ['reviewsPerDay', '-1', 'Use 0 or more.'],
    ['reviewsPerDay', '2.5', 'Use a whole number, for example 150.'],
    ['reviewsPerDay', '2000000000', 'Use 1 billion or less.'],
  ])('says what is wrong with %s "%s"', (name, text, message) => {
    expect(read(name, text)).toBe(message);
  });

  it('never yields NaN or Infinity, whatever is typed', () => {
    const junk = [
      '',
      ' ',
      '-',
      '+',
      '.',
      '$',
      '%',
      'abc',
      'NaN',
      'Infinity',
      '-Infinity',
      '1e3',
      '1e400',
      '0x10',
      '1,2,3',
      '1.2.3',
      '--5',
      '+-1',
      '5%%',
      '\u0663',
      '1_000',
      'null',
      '9'.repeat(400),
    ];
    for (const name of FIELD_NAMES) {
      for (const text of junk) {
        const result = parseField(name, text);
        if (result.ok) expect(Number.isFinite(result.value)).toBe(true);
        else expect(result.message.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('formatField and describeValue', () => {
  it.each<[FieldName, number, string]>([
    ['missedFraud', 250, '250'],
    ['missedFraud', 1234.567, '1234.57'],
    ['reviewerRecall', 0.9, '90'],
    ['reviewerRecall', 0.333, '33.3'],
    ['baseRate', 0.01, '1'],
    ['baseRate', 0.0123, '1.23'],
    ['baseRate', 0.5, '50'],
    ['reviewFrom', 0.125, '12.5'],
    ['holdFrom', BAND_OFF, 'Off'],
    ['ordersPerDay', 5000, '5000'],
    ['reviewsPerDay', 149.6, '150'],
  ])('writes %s %d as "%s"', (name, value, text) => {
    expect(formatField(name, value)).toBe(text);
  });

  it('gives text that parses back to the same number', () => {
    const values: [FieldName, number][] = [
      ['missedFraud', 250],
      ['missedFraud', 12.5],
      ['reviewerRecall', 0],
      ['reviewerRecall', 0.9],
      ['reviewerRecall', 1],
      ['baseRate', 0.0123],
      ['baseRate', 0.5],
      ['reviewFrom', 0],
      ['reviewFrom', 0.3],
      ['reviewFrom', 0.125],
      ['holdFrom', 1],
      ['holdFrom', BAND_OFF],
      ['ordersPerDay', 5000],
      ['reviewsPerDay', 0],
    ];
    for (const [name, value] of values) {
      expect(read(name, formatField(name, value))).toBe(value);
    }
  });

  it('adds the unit to a value for sentences', () => {
    expect(describeValue('missedFraud', 250)).toBe('$250');
    expect(describeValue('reviewerRecall', 0.9)).toBe('90 percent');
    expect(describeValue('baseRate', 0.0123)).toBe('1.23 percent');
    expect(describeValue('reviewFrom', 0.125)).toBe('12.5 percent');
    expect(describeValue('holdFrom', BAND_OFF)).toBe('Off');
    expect(describeValue('ordersPerDay', 5000)).toBe('5000');
  });

  it('names the problem next to a field and the number still in use', () => {
    expect(fieldProblem('missedFraud', '', 250)).toBe(
      'Enter a number. The calculation still uses $250.',
    );
    expect(fieldProblem('missedFraud', '300', 250)).toBeNull();
    expect(fieldProblem('reviewerRecall', '120', 0.9)).toBe(
      'Use a number from 0 to 100. The calculation still uses 90 percent.',
    );
    expect(fieldProblem('holdFrom', 'abc', BAND_OFF)).toBe(
      'Use digits only, for example 30, or Off. The calculation still uses Off.',
    );
  });
});

describe('base rate and threshold helpers', () => {
  it('keeps the base rate inside what the model accepts', () => {
    expect(clampBaseRate(0.02)).toBe(0.02);
    expect(clampBaseRate(0)).toBe(BASE_RATE_MIN);
    expect(clampBaseRate(-3)).toBe(BASE_RATE_MIN);
    expect(clampBaseRate(1)).toBe(BASE_RATE_MAX);
    expect(clampBaseRate(5)).toBe(BASE_RATE_MAX);
    expect(clampBaseRate(NaN)).toBe(DEFAULT_BASE_RATE);
    expect(clampBaseRate(Infinity)).toBe(DEFAULT_BASE_RATE);
  });

  it('rounds a threshold down to the 0.1 percent the inputs show', () => {
    expect(floorThreshold(0.12345)).toBe(0.123);
    expect(floorThreshold(0.9999)).toBe(0.999);
    for (const value of [0.05, 0.07, 0.123, 0.29, 0.3, 0.57, 0.58, 0.8]) {
      expect(floorThreshold(value)).toBe(value);
    }
  });

  it('puts 1 percent in the middle of the logarithmic base-rate slider', () => {
    expect(rateToPosition(0.01)).toBe(RATE_SLIDER_MAX / 2);
    expect(rateToPosition(BASE_RATE_MIN)).toBe(0);
    expect(rateToPosition(BASE_RATE_MAX)).toBe(RATE_SLIDER_MAX);
    expect(rateToPosition(NaN)).toBe(rateToPosition(DEFAULT_BASE_RATE));
    expect(positionToRate(0)).toBe(BASE_RATE_MIN);
    expect(positionToRate(RATE_SLIDER_MAX)).toBe(BASE_RATE_MAX);
    expect(positionToRate(RATE_SLIDER_MAX / 2)).toBeCloseTo(0.01, 4);
    expect(positionToRate(NaN)).toBe(BASE_RATE_MIN);
    expect(positionToRate(-10)).toBe(BASE_RATE_MIN);
    expect(positionToRate(10_000)).toBe(BASE_RATE_MAX);
  });

  it('never lets the base-rate slider go backwards or leave the accepted range', () => {
    let previous = 0;
    for (let position = 0; position <= RATE_SLIDER_MAX; position++) {
      const rate = positionToRate(position);
      expect(rate).toBeGreaterThanOrEqual(previous);
      expect(rate).toBeGreaterThanOrEqual(BASE_RATE_MIN);
      expect(rate).toBeLessThanOrEqual(BASE_RATE_MAX);
      previous = rate;
    }
  });

  it('runs the threshold sliders from 0 to 100 percent, then Off', () => {
    expect(thresholdToPosition(BAND_OFF)).toBe(THRESHOLD_SLIDER_MAX);
    expect(thresholdToPosition(7)).toBe(THRESHOLD_SLIDER_MAX);
    expect(thresholdToPosition(0.3)).toBeCloseTo(30, 9);
    expect(thresholdToPosition(-1)).toBe(0);
    expect(thresholdToPosition(NaN)).toBe(0);
    expect(positionToThreshold(THRESHOLD_SLIDER_MAX)).toBe(BAND_OFF);
    expect(positionToThreshold(500)).toBe(BAND_OFF);
    expect(positionToThreshold(30)).toBe(0.3);
    expect(positionToThreshold(30.4)).toBe(0.3);
    expect(positionToThreshold(-4)).toBe(0);
    expect(positionToThreshold(NaN)).toBe(0);
    for (let position = 0; position <= 100; position++) {
      expect(thresholdToPosition(positionToThreshold(position))).toBeCloseTo(position, 9);
    }
  });
});

describe('policy store', () => {
  beforeEach(resetPolicyStore);

  it('starts from the illustrative costs, 1 percent fraud, the default bands and the default capacity', () => {
    const { values, texts, scope } = getPolicyStore();
    expect(values).toEqual({
      missedFraud: ILLUSTRATIVE_COSTS.missedFraud,
      reviewCase: ILLUSTRATIVE_COSTS.reviewCase,
      falseHold: ILLUSTRATIVE_COSTS.falseHold,
      reviewerRecall: ILLUSTRATIVE_COSTS.reviewerRecall,
      baseRate: DEFAULT_BASE_RATE,
      reviewFrom: DEFAULT_BANDS.reviewFrom,
      holdFrom: DEFAULT_BANDS.holdFrom,
      ordersPerDay: DEFAULT_CAPACITY.ordersPerDay,
      reviewsPerDay: DEFAULT_CAPACITY.reviewsPerDay,
    });
    expect(texts).toEqual({
      missedFraud: '250',
      reviewCase: '8',
      falseHold: '40',
      reviewerRecall: '90',
      baseRate: '1',
      reviewFrom: '30',
      holdFrom: '90',
      ordersPerDay: '5000',
      reviewsPerDay: '150',
    });
    expect(scope).toBeNull();
  });

  describe('editField', () => {
    it('keeps what was typed and calculates with the last valid number while the text is invalid', () => {
      expect(editField('missedFraud', '400')).toEqual({ ok: true, value: 400 });
      expect(editField('missedFraud', '4x0').ok).toBe(false);
      expect(getPolicyStore().texts.missedFraud).toBe('4x0');
      expect(getPolicyStore().values.missedFraud).toBe(400);
      editField('missedFraud', '');
      expect(getPolicyStore().texts.missedFraud).toBe('');
      expect(getPolicyStore().values.missedFraud).toBe(400);
      editField('missedFraud', '450.');
      expect(getPolicyStore().values.missedFraud).toBe(450);
    });

    it('leaves every value finite after any text in any field', () => {
      for (const name of FIELD_NAMES) {
        for (const text of ['', '-', 'abc', '1e9', 'NaN', '9'.repeat(400), '$', '1.2.3'])
          editField(name, text);
      }
      for (const name of FIELD_NAMES) {
        expect(Number.isFinite(getPolicyStore().values[name])).toBe(true);
      }
      expect(getPolicyStore().values.holdFrom).toBe(DEFAULT_BANDS.holdFrom);
    });

    it('tells nobody and keeps the same state object when nothing changes', () => {
      let calls = 0;
      const unsubscribe = subscribePolicyStore(() => {
        calls += 1;
      });
      const before = getPolicyStore();
      editField('missedFraud', '250');
      setFieldValue('missedFraud', 250);
      expect(getPolicyStore()).toBe(before);
      expect(calls).toBe(0);
      editField('missedFraud', '260');
      expect(calls).toBe(1);
      unsubscribe();
      editField('missedFraud', '270');
      expect(calls).toBe(1);
    });
  });

  describe('setFieldValue', () => {
    it('writes a value from a slider or a button in the form the input shows', () => {
      setFieldValue('baseRate', 0.0123);
      expect(getPolicyStore().texts.baseRate).toBe('1.23');
      expect(getPolicyStore().values.baseRate).toBe(0.0123);
      setFieldValue('reviewerRecall', 0.755);
      expect(getPolicyStore().texts.reviewerRecall).toBe('75.5');
      expect(getPolicyStore().values.reviewerRecall).toBe(0.755);
    });

    it('ignores a value the field cannot hold', () => {
      const before = getPolicyStore();
      setFieldValue('missedFraud', -5);
      setFieldValue('missedFraud', NaN);
      setFieldValue('reviewFrom', NaN);
      setFieldValue('baseRate', 0.000001);
      setFieldValue('ordersPerDay', 0);
      expect(getPolicyStore()).toBe(before);
    });
  });

  describe('setBands', () => {
    it('sets both thresholds and never moves one to fit the other', () => {
      setBands({ reviewFrom: 0.8, holdFrom: 0.5 });
      expect(getPolicyStore().values).toMatchObject({ reviewFrom: 0.8, holdFrom: 0.5 });
      setFieldValue('holdFrom', 0.4);
      expect(getPolicyStore().values.reviewFrom).toBe(0.8);
      editField('reviewFrom', '95');
      expect(getPolicyStore().values).toMatchObject({ reviewFrom: 0.95, holdFrom: 0.4 });
    });

    it('keeps the 0.1 percent the inputs show and ignores a pair that contains a bad number', () => {
      setBands({ reviewFrom: 0.1234, holdFrom: BAND_OFF });
      expect(getPolicyStore().values).toMatchObject({ reviewFrom: 0.123, holdFrom: BAND_OFF });
      expect(getPolicyStore().texts).toMatchObject({ reviewFrom: '12.3', holdFrom: 'Off' });
      const before = getPolicyStore();
      setBands({ reviewFrom: NaN, holdFrom: 0.7 });
      expect(getPolicyStore()).toBe(before);
    });

    it('stores every threshold the cheapest-bands search can return exactly', () => {
      for (let step = 0; step <= 101; step++) {
        const threshold = step / 100;
        setBands({ reviewFrom: threshold, holdFrom: threshold });
        expect(getPolicyStore().values.reviewFrom).toBe(threshold);
        expect(getPolicyStore().values.holdFrom).toBe(threshold);
      }
    });

    it('stores the cheapest bands for some scored orders as they were found', () => {
      const points: BinaryPoint[] = [
        { score: 0.95, positive: true },
        { score: 0.8, positive: true },
        { score: 0.4, positive: true },
        { score: 0.2, positive: true },
        { score: 0.9, positive: false },
        { score: 0.6, positive: false },
        { score: 0.35, positive: false },
        { score: 0.3, positive: false },
        { score: 0.1, positive: false },
        { score: 0.05, positive: false },
      ];
      const cheapest = optimizeBands(
        points,
        { missedFraud: 100, reviewCase: 10, falseHold: 50, reviewerRecall: 0.5 },
        {
          baseRate: 0.2,
        },
      );
      expect(cheapest).not.toBeNull();
      if (!cheapest) return;
      setBands(cheapest.policy);
      expect(getPolicyStore().values.reviewFrom).toBe(cheapest.policy.reviewFrom);
      expect(getPolicyStore().values.holdFrom).toBe(cheapest.policy.holdFrom);
    });
  });

  describe('target choice', () => {
    it('defaults to the first target and keeps the choice inside the targets that exist', () => {
      expect(targetChoice(getPolicyStore(), 'run-1', 3)).toBe(0);
      selectTarget('run-1', 2);
      expect(targetChoice(getPolicyStore(), 'run-1', 3)).toBe(2);
      expect(targetChoice(getPolicyStore(), 'run-1', 2)).toBe(1);
      expect(targetChoice(getPolicyStore(), 'run-1', 0)).toBe(0);
      selectTarget('run-1', -4);
      expect(targetChoice(getPolicyStore(), 'run-1', 3)).toBe(0);
      selectTarget('run-1', 1.9);
      expect(targetChoice(getPolicyStore(), 'run-1', 3)).toBe(1);
    });

    it('remembers a choice per run, and is safe for ids that name object properties', () => {
      selectTarget('__proto__', 1);
      selectTarget('run-2', 2);
      expect(targetChoice(getPolicyStore(), '__proto__', 3)).toBe(1);
      expect(targetChoice(getPolicyStore(), 'run-2', 3)).toBe(2);
      expect(targetChoice(getPolicyStore(), 'constructor', 3)).toBe(0);
    });

    it('does not announce the same choice twice', () => {
      selectTarget('run-1', 1);
      const before = getPolicyStore();
      selectTarget('run-1', 1);
      expect(getPolicyStore()).toBe(before);
    });
  });

  describe('dataset rates', () => {
    it('keeps a usable rate, and anything else as "no suggestion"', () => {
      rememberDatasetRates([
        ['orders', 0.01],
        ['upload', undefined],
        ['zero', 0],
        ['one', 1],
        ['nan', NaN],
        ['empty', null],
      ]);
      const { datasetRates } = getPolicyStore();
      expect(datasetRates.get('orders')).toBe(0.01);
      for (const id of ['upload', 'zero', 'one', 'nan', 'empty']) {
        expect(datasetRates.has(id)).toBe(true);
        expect(datasetRates.get(id)).toBeNull();
      }
      expect(datasetRates.has('not-fetched')).toBe(false);
    });

    it('tells nobody when the rates are already known', () => {
      rememberDatasetRate('orders', 0.01);
      let calls = 0;
      const unsubscribe = subscribePolicyStore(() => {
        calls += 1;
      });
      const before = getPolicyStore();
      rememberDatasetRate('orders', 0.01);
      rememberDatasetRates([['orders', 0.01]]);
      expect(calls).toBe(0);
      expect(getPolicyStore()).toBe(before);
      rememberDatasetRate('orders', 0.02);
      expect(calls).toBe(1);
      unsubscribe();
    });
  });

  describe('enterPolicyScope', () => {
    it('resets the fraud share and the bands for a new run and target, and keeps costs and capacity', () => {
      editField('missedFraud', '500');
      editField('reviewsPerDay', '200');
      const applied = enterPolicyScope('run-1:0', {
        baseRate: 0.0123,
        bandsFor: () => ({ reviewFrom: 0.12, holdFrom: 0.85 }),
      });
      expect(applied).toBe(true);
      const { values, texts, scope } = getPolicyStore();
      expect(scope).toBe('run-1:0');
      expect(values).toMatchObject({
        baseRate: 0.0123,
        reviewFrom: 0.12,
        holdFrom: 0.85,
        missedFraud: 500,
        reviewsPerDay: 200,
      });
      expect(texts).toMatchObject({
        baseRate: '1.23',
        reviewFrom: '12',
        holdFrom: '85',
        missedFraud: '500',
      });
    });

    it('does nothing for the scope it is already in, so the person\u2019s edits survive coming back', () => {
      enterPolicyScope('run-1:0', {
        baseRate: 0.02,
        bandsFor: () => ({ reviewFrom: 0.1, holdFrom: 0.5 }),
      });
      setBands({ reviewFrom: 0.5, holdFrom: 0.6 });
      editField('baseRate', '5');
      const before = getPolicyStore();
      const applied = enterPolicyScope('run-1:0', {
        baseRate: 0.3,
        bandsFor: () => ({ reviewFrom: 0.9, holdFrom: 0.95 }),
      });
      expect(applied).toBe(false);
      expect(getPolicyStore()).toBe(before);
      expect(getPolicyStore().values).toMatchObject({
        baseRate: 0.05,
        reviewFrom: 0.5,
        holdFrom: 0.6,
      });
    });

    it('works out the bands from the values that include the new fraud share', () => {
      let seen: number | null = null;
      enterPolicyScope('run-1:0', {
        baseRate: 0.05,
        bandsFor: (values) => {
          seen = values.baseRate;
          return null;
        },
      });
      expect(seen).toBe(0.05);
      expect(getPolicyStore().values).toMatchObject(DEFAULT_BANDS);
    });

    it('keeps the fraud share inside what the model accepts', () => {
      enterPolicyScope('a', { baseRate: 5, bandsFor: () => null });
      expect(getPolicyStore().values.baseRate).toBe(BASE_RATE_MAX);
      enterPolicyScope('b', { baseRate: 0, bandsFor: () => null });
      expect(getPolicyStore().values.baseRate).toBe(BASE_RATE_MIN);
      expect(getPolicyStore().texts.baseRate).toBe('0.01');
      enterPolicyScope('c', { baseRate: NaN, bandsFor: () => null });
      expect(getPolicyStore().values.baseRate).toBe(DEFAULT_BASE_RATE);
    });

    it('falls back to the default for a band that is not a number', () => {
      enterPolicyScope('a', {
        baseRate: 0.02,
        bandsFor: () => ({ reviewFrom: NaN, holdFrom: 0.8 }),
      });
      expect(getPolicyStore().values).toMatchObject({
        reviewFrom: DEFAULT_BANDS.reviewFrom,
        holdFrom: 0.8,
      });
    });
  });
});
