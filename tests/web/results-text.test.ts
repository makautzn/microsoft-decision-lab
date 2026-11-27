import { describe, expect, it } from 'vitest';
import { summarizeRun, type CoverageNote } from '@shared/index';
import {
  coverageSentence,
  countOf,
  entityNoun,
  failureWords,
  formatPoints,
  formatPointsInterval,
  formatPValue,
  formatRelativeChange,
  formatShare,
  formatSignedNumber,
  formatSignedPoints,
  formatThreshold,
  formatWallTime,
  latencyBasis,
  modeName,
  modeNote,
  outOf,
  upperFirst,
} from '../../web/src/eval/results/text';
import { makeSavedRun } from '../helpers/savedRun';

const MINUS = '\u2212';

describe('failureWords', () => {
  it('words a known code in plain language', () => {
    expect(failureWords('timeout')).toBe('The call timed out');
    expect(failureWords('rate_limited')).toBe('Rate limit reached');
    expect(failureWords('unknown')).toBe('No reason was recorded');
  });

  it('shows a code from a newer build as it is, and never reads the prototype', () => {
    expect(failureWords('brand_new_code')).toBe('brand_new_code');
    expect(failureWords('constructor')).toBe('constructor');
    expect(failureWords('toString')).toBe('toString');
  });
});

describe('mode wording', () => {
  it('names the two modes and says what each measures', () => {
    expect(modeName('live')).toBe('Live calls');
    expect(modeName('recorded')).toBe('Recorded replay');
    expect(modeNote('live')).toContain('during the run');
    expect(modeNote('recorded')).toContain("today's model");
    expect(latencyBasis('live')).toBe('Measured by the lab server for each call.');
    expect(latencyBasis('recorded')).toContain('Recorded upstream latency');
    expect(latencyBasis('recorded')).toContain('not the speed of this replay');
  });
});

describe('formatWallTime', () => {
  it('uses seconds under a minute, then minutes, then hours', () => {
    expect(formatWallTime(0)).toBe('0 ms');
    expect(formatWallTime(450)).toBe('450 ms');
    expect(formatWallTime(1500)).toBe('1.50 s');
    expect(formatWallTime(60_000)).toBe('1 min 0 s');
    expect(formatWallTime(125_000)).toBe('2 min 5 s');
    expect(formatWallTime(3_840_000)).toBe('1 h 4 min');
  });

  it('says so when the time was not recorded', () => {
    expect(formatWallTime(null)).toBe('Not recorded');
    expect(formatWallTime(undefined)).toBe('Not recorded');
    expect(formatWallTime(Number.NaN)).toBe('Not recorded');
    expect(formatWallTime(-5)).toBe('Not recorded');
  });
});

describe('nouns and counts', () => {
  it('calls a row an order when the dataset is about orders, and a row otherwise', () => {
    expect(entityNoun('logistics-orders-at-booking')).toEqual({ one: 'order', many: 'orders' });
    expect(entityNoun('Customer-Orders')).toEqual({ one: 'order', many: 'orders' });
    expect(entityNoun('payments')).toEqual({ one: 'row', many: 'rows' });
  });

  it('counts with the right plural and thousands separators', () => {
    const orders = entityNoun('orders');
    expect(countOf(1, orders)).toBe('1 order');
    expect(countOf(0, orders)).toBe('0 orders');
    expect(countOf(1240, orders)).toBe('1,240 orders');
  });

  it('writes part of a whole and capitalises a first letter', () => {
    expect(outOf(38, 60)).toBe('38 of 60');
    expect(outOf(1200, 3000)).toBe('1,200 of 3,000');
    expect(upperFirst('orders by class')).toBe('Orders by class');
    expect(upperFirst('')).toBe('');
  });
});

describe('formatShare', () => {
  it('drops the decimal for a whole percentage and keeps one otherwise', () => {
    expect(formatShare(0.05)).toBe('5%');
    expect(formatShare(0.01)).toBe('1%');
    expect(formatShare(0.07)).toBe('7%');
    expect(formatShare(0.2)).toBe('20%');
    expect(formatShare(0.025)).toBe('2.5%');
  });
});

describe('signed figures use a real minus sign', () => {
  it('formatSignedNumber', () => {
    expect(formatSignedNumber(1.5)).toBe('+1.5');
    expect(formatSignedNumber(-0.25)).toBe(`${MINUS}0.25`);
    expect(formatSignedNumber(0)).toBe('0');
    expect(formatSignedNumber(0.001)).toBe('0');
    expect(formatSignedNumber(null)).toBe('–');
    expect(formatSignedNumber(Number.POSITIVE_INFINITY)).toBe('–');
  });

  it('formatPoints writes a share as percentage points', () => {
    expect(formatPoints(0.032)).toBe('3.2 percentage points');
    expect(formatPoints(0.7)).toBe('70 percentage points');
    expect(formatPoints(0.01)).toBe('1 percentage point');
    expect(formatPoints(0)).toBe('0 percentage points');
    expect(formatPoints(null)).toBe('–');
  });

  it('rounds points to one decimal, so both ends of an interval carry the same precision', () => {
    expect(formatPoints(0.2261)).toBe('22.6 percentage points');
    expect(formatSignedPoints(-0.0146)).toBe(`${MINUS}1.5 points`);
    expect(formatPointsInterval(-0.832, -0.7281)).toBe(`${MINUS}83.2 to ${MINUS}72.8 points`);
  });

  it('keeps a second decimal only when one would hide a real difference', () => {
    expect(formatSignedPoints(0.0004)).toBe('+0.04 points');
    expect(formatPointsInterval(0.0004, 0.046)).toBe('+0.04 to +4.6 points');
    expect(formatPoints(0.0004)).toBe('0.04 percentage points');
  });

  it('formatSignedPoints writes a difference of shares', () => {
    expect(formatSignedPoints(0.032)).toBe('+3.2 points');
    expect(formatSignedPoints(-0.004)).toBe(`${MINUS}0.4 points`);
    expect(formatSignedPoints(0.01)).toBe('+1 point');
    expect(formatSignedPoints(0)).toBe('0 points');
    expect(formatSignedPoints(0.00001)).toBe('0 points');
    expect(formatSignedPoints(undefined)).toBe('–');
  });

  it('formatPointsInterval writes both ends in points', () => {
    expect(formatPointsInterval(-0.004, 0.046)).toBe(`${MINUS}0.4 to +4.6 points`);
    expect(formatPointsInterval(0, 0.05)).toBe('0 to +5 points');
    expect(formatPointsInterval(-0.05, -0.01)).toBe(`${MINUS}5 to ${MINUS}1 points`);
  });
});

describe('formatRelativeChange', () => {
  it('shows the change as a share of the first value', () => {
    expect(formatRelativeChange(100, 150)).toBe('+50%');
    expect(formatRelativeChange(100, 112)).toBe('+12%');
    expect(formatRelativeChange(100, 92)).toBe(`${MINUS}8.0%`);
    expect(formatRelativeChange(100, 103)).toBe('+3.0%');
  });

  it('says there is no change instead of showing a rounded zero', () => {
    expect(formatRelativeChange(100, 100)).toBe('No change');
    expect(formatRelativeChange(100, 100.01)).toBe('No change');
  });

  it('shows an en dash when there is nothing to compare', () => {
    expect(formatRelativeChange(0, 5)).toBe('–');
    expect(formatRelativeChange(null, 3)).toBe('–');
    expect(formatRelativeChange(3, undefined)).toBe('–');
    expect(formatRelativeChange(Number.NaN, 1)).toBe('–');
  });
});

describe('thresholds and p-values', () => {
  it('writes a threshold as a whole percentage', () => {
    expect(formatThreshold(0.5)).toBe('50%');
    expect(formatThreshold(0)).toBe('0%');
    expect(formatThreshold(1)).toBe('100%');
  });

  it('never reads a small p-value as a round zero', () => {
    expect(formatPValue(0.003)).toBe('p < 0.01');
    expect(formatPValue(0.0312)).toBe('p = 0.03');
    expect(formatPValue(0.2)).toBe('p = 0.2');
  });
});

describe('coverageSentence', () => {
  const run = makeSavedRun();
  const target = summarizeRun(run.task, run.rows).targets[0];

  const note = (code: CoverageNote['code'], rows: number): CoverageNote => ({
    target: 0,
    code,
    rows,
  });

  it('names the label column and the target for a missing label', () => {
    expect(coverageSentence(note('label_missing', 2), target, undefined)).toBe(
      '2 answered rows have no value in the "is_fraud" column, so the results for "fraud" leave them out.',
    );
  });

  it('agrees with a single row', () => {
    expect(coverageSentence(note('label_missing', 1), target, undefined)).toBe(
      '1 answered row has no value in the "is_fraud" column, so the results for "fraud" leave it out.',
    );
  });

  it('explains an invalid label, a missing answer and an unusable score', () => {
    expect(coverageSentence(note('label_invalid', 3), target, undefined)).toContain(
      'not a level of the scale',
    );
    expect(coverageSentence(note('answer_missing', 3), target, undefined)).toContain(
      'came back without an answer to the question "fraud"',
    );
    expect(coverageSentence(note('score_unavailable', 3), target, undefined)).toContain(
      'no usable score',
    );
  });

  it('names the baseline column, or says "the baseline column" without one', () => {
    expect(coverageSentence(note('baseline_missing', 4), target, 'legacy_score')).toBe(
      '4 rows have no number in the "legacy_score" column, so the baseline comparison leaves them out.',
    );
    expect(coverageSentence(note('baseline_missing', 1), target, undefined)).toBe(
      '1 row has no number in the baseline column, so the baseline comparison leaves it out.',
    );
  });

  it('still reads as a sentence without a target', () => {
    expect(coverageSentence(note('label_missing', 2), undefined, undefined)).toBe(
      '2 answered rows have no value in the label column, so the results leave them out.',
    );
    expect(coverageSentence(note('answer_missing', 2), undefined, undefined)).toContain(
      'without an answer to the question, so the results leave them out',
    );
  });
});
