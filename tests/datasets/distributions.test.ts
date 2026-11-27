import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from '../../scripts/datasets/common';
import { positiveShare, valuesOf } from './helpers';
import { SPECS, buildOf } from './specs';

const count = (values: readonly unknown[], wanted: unknown): number =>
  values.filter((value) => value === wanted).length;

/** Curated cases are small on purpose; every other archetype needs enough records to measure. */
const minimumFor = (archetype: string): number => (/^(ambiguous|stealth)_/.test(archetype) ? 2 : 5);

describe.each(SPECS)('$id', (spec) => {
  const { manifest, records } = buildOf(spec);
  const fraud = records.filter((record) => record.is_fraud === true);
  const legit = records.filter((record) => record.is_fraud !== true);
  const hardShare = (subset: typeof records): number =>
    count(valuesOf(subset, 'difficulty'), 'hard') / subset.length;

  it('is enriched to the documented fraud share', () => {
    expect(Math.abs(positiveShare(records) - spec.fraudShare)).toBeLessThanOrEqual(0.04);
    expect(manifest.suggestedBaseRate ?? 1).toBeLessThan(positiveShare(records));
  });

  it('mixes easy, medium and hard cases in both classes', () => {
    for (const subset of [fraud, legit]) {
      for (const level of DIFFICULTIES) {
        expect(count(valuesOf(subset, 'difficulty'), level)).toBeGreaterThanOrEqual(5);
      }
    }
    expect(hardShare(fraud)).toBeGreaterThanOrEqual(0.18);
    expect(hardShare(fraud)).toBeLessThanOrEqual(0.27);
    expect(hardShare(legit)).toBeGreaterThanOrEqual(0.13);
    expect(hardShare(legit)).toBeLessThanOrEqual(0.22);
  });

  it('has enough records in every slice value, and both classes in each', () => {
    for (const column of manifest.sliceColumns) {
      const values = valuesOf(records, column);
      for (const value of new Set(values)) {
        expect(count(values, value), `${column}=${String(value)}`).toBeGreaterThanOrEqual(10);
        const inSlice = records.filter((record) => record[column] === value);
        expect(inSlice.filter((record) => record.is_fraud === true).length).toBeGreaterThanOrEqual(
          3,
        );
        expect(inSlice.filter((record) => record.is_fraud !== true).length).toBeGreaterThanOrEqual(
          3,
        );
      }
    }
  });

  it('uses every latent archetype often enough', () => {
    const archetypes = valuesOf(records, 'archetype');
    const counts = Object.fromEntries(
      spec.archetypes.map((archetype) => [archetype, count(archetypes, archetype)]),
    );
    const short = Object.entries(counts).filter(([name, n]) => n < minimumFor(name));
    expect(short).toEqual([]);
  });

  it('uses every allowed label value at least five times', () => {
    const rare: string[] = [];
    for (const [column, allowed] of Object.entries(spec.labels)) {
      const values = valuesOf(records, column);
      for (const value of allowed) {
        if (count(values, value) < 5) rare.push(`${column}=${String(value)}`);
      }
    }
    for (const [column, allowed] of Object.entries(spec.listLabels)) {
      const members = valuesOf(records, column).flatMap((value) =>
        Array.isArray(value) ? value : [],
      );
      for (const member of allowed) {
        if (count(members, member) < 5) rare.push(`${column}=${member}`);
      }
    }
    expect(rare).toEqual([]);
  });
});
