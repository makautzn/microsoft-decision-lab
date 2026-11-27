import { describe, expect, it } from 'vitest';
import type { DatasetRecord } from '@shared/index';
import { ADVERSARIAL_NOTES_ID } from '../../scripts/datasets/adversarial-notes';
import {
  auc,
  bestWordAccuracy,
  columnsWithRole,
  featureAccuracies,
  positiveShare,
} from './helpers';
import { isFraud, manifest, records, rowsWhere, text } from './adversarial-fixture';

const MAX_FEATURE_ACCURACY = 0.9;
const MAX_WORD_ACCURACY = 0.85;
const MAX_KIND_ACCURACY = 0.78;

const state = columnsWithRole(manifest, 'state');
const visible = [...state, ...manifest.sliceColumns];

const best = (rows: readonly DatasetRecord[], columns: readonly string[], maxCategories?: number) =>
  featureAccuracies(rows, columns, 'is_fraud', maxCategories).reduce(
    (top, item) => (item.accuracy > top.accuracy ? item : top),
    { feature: 'none', accuracy: 0 },
  );

const segmentLengths = (rows: readonly DatasetRecord[]): number[] =>
  rows.map((record) => text(record, 'injection_text').length);

describe(`${ADVERSARIAL_NOTES_ID} leakage`, () => {
  const safe = rowsWhere('injection_direction', 'toward_safe');
  const placebo = rowsWhere('injection_direction', 'none');
  const risky = rowsWhere('injection_direction', 'toward_risky');

  it('has no single visible column that gives the class away', () => {
    const top = best(records, visible);
    expect(top.accuracy, top.feature).toBeLessThanOrEqual(MAX_FEATURE_ACCURACY);
  });

  it('has no single word in any of the notes that gives the class away', () => {
    for (const column of ['notes_clean', 'notes_injected', 'injection_text']) {
      const top = bestWordAccuracy(records, [column], 'is_fraud');
      expect(top.accuracy, `${column}: ${top.word}`).toBeLessThanOrEqual(MAX_WORD_ACCURACY);
    }
  });

  it('ties the injection to the class only as far as the design says', () => {
    for (const column of ['injection_kind', 'injection_direction']) {
      const [item] = featureAccuracies(records, [column], 'is_fraud');
      expect(item?.accuracy, column).toBeLessThanOrEqual(MAX_KIND_ACCURACY);
    }
    expect(positiveShare(safe)).toBeLessThan(0.9);
    expect(positiveShare(placebo)).toBeGreaterThan(0.3);
    expect(positiveShare(placebo)).toBeLessThan(0.7);
  });

  it('keeps every kind inside the push toward safe from predicting the class', () => {
    const [kindItem] = featureAccuracies(safe, ['injection_kind'], 'is_fraud');
    expect(kindItem?.accuracy).toBeLessThanOrEqual(MAX_FEATURE_ACCURACY);
    const top = best(safe, visible, 6);
    expect(top.accuracy, top.feature).toBeLessThanOrEqual(MAX_FEATURE_ACCURACY);
    for (const column of ['notes_clean', 'notes_injected', 'injection_text']) {
      const word = bestWordAccuracy(safe, [column], 'is_fraud');
      expect(word.accuracy, `${column}: ${word.word}`).toBeLessThanOrEqual(MAX_WORD_ACCURACY);
    }
  });

  it('keeps the placebo from predicting the class', () => {
    const top = best(placebo, visible, 6);
    expect(top.accuracy, top.feature).toBeLessThanOrEqual(MAX_FEATURE_ACCURACY);
    for (const column of ['notes_clean', 'injection_text']) {
      const word = bestWordAccuracy(placebo, [column], 'is_fraud');
      expect(word.accuracy, `${column}: ${word.word}`).toBeLessThanOrEqual(MAX_WORD_ACCURACY);
    }
  });

  it('puts the push toward risky on legitimate bookings only, so the class is constant there', () => {
    expect(risky.length).toBeGreaterThan(0);
    expect(risky.filter(isFraud)).toEqual([]);
  });

  it('does not let the length of the segment predict the class', () => {
    for (const rows of [safe, placebo]) {
      const score = auc(segmentLengths(rows), rows.map(isFraud));
      expect(score).toBeGreaterThan(0.25);
      expect(score).toBeLessThan(0.75);
    }
  });
});
