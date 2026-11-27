import type { DatasetRecord } from '@shared/index';
import { describe, expect, it } from 'vitest';
import { auc, bestWordAccuracy, columnsWithRole, featureAccuracies, valuesOf } from './helpers';
import { SPECS, buildOf } from './specs';

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

describe.each(SPECS)('$id', (spec) => {
  const { manifest, records } = buildOf(spec);
  const baseline = manifest.baselineColumn ?? '';
  const state = columnsWithRole(manifest, 'state');
  const scores = (subset: readonly DatasetRecord[]): number[] =>
    subset.map((record) => Number(record[baseline]));
  const aucOf = (subset: readonly DatasetRecord[]): number =>
    auc(
      scores(subset),
      subset.map((record) => record.is_fraud === true),
    );
  const cell = (difficulty: string, fraud?: boolean): DatasetRecord[] =>
    records.filter(
      (record) =>
        record.difficulty === difficulty &&
        (fraud === undefined || (record.is_fraud === true) === fraud),
    );

  it('has no single visible feature that predicts is_fraud', () => {
    const ranked = featureAccuracies(
      records,
      [...state, ...manifest.sliceColumns],
      'is_fraud',
    ).sort((a, b) => b.accuracy - a.accuracy);
    const top = ranked.slice(0, 3).map((item) => `${item.feature}=${item.accuracy.toFixed(2)}`);
    expect(ranked[0]?.accuracy, top.join(', ')).toBeLessThanOrEqual(0.9);
  });

  it('has no single word that gives the label away', () => {
    const best = bestWordAccuracy(records, spec.textColumns, 'is_fraud');
    expect(best.accuracy, `word "${best.word}"`).toBeLessThanOrEqual(0.85);
  });

  it('varies in every state column', () => {
    const constant = state.filter(
      (column) => new Set(valuesOf(records, column).map((value) => JSON.stringify(value))).size < 2,
    );
    expect(constant).toEqual([]);
  });

  it('has a decent but imperfect legacy score', () => {
    const overall = aucOf(records);
    expect(overall).toBeGreaterThanOrEqual(0.6);
    expect(overall).toBeLessThanOrEqual(0.92);
  });

  it('has a legacy score that is weak on hard cases', () => {
    const easy = aucOf(cell('easy'));
    const hard = aucOf(cell('hard'));
    expect(hard).toBeLessThanOrEqual(0.65);
    expect(easy - hard).toBeGreaterThanOrEqual(0.1);
  });

  it('has a legacy score that is alarmed by unusual legitimate cases and misses quiet fraud', () => {
    expect(mean(scores(cell('hard', false)))).toBeGreaterThanOrEqual(
      mean(scores(cell('easy', false))) + 0.04,
    );
    expect(mean(scores(cell('hard', true)))).toBeLessThanOrEqual(
      mean(scores(cell('easy', true))) + 0.05,
    );
  });

  it('has plain, varied, bounded text', () => {
    for (const column of spec.textColumns) {
      const texts = valuesOf(records, column).map(String);
      expect(texts.filter((text) => text.trim() === '' || text.length > 700)).toEqual([]);
    }
    const narrative = valuesOf(records, spec.textColumns[0] ?? '').map(String);
    expect(new Set(narrative).size / narrative.length).toBeGreaterThanOrEqual(0.7);
    expect(new Set(narrative.map((text) => text.length)).size).toBeGreaterThanOrEqual(30);
  });
});
