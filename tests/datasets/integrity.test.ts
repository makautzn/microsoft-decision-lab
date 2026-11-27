import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DATASET_FIELD_ROLES,
  DatasetManifestSchema,
  checkDatasetRecords,
  parseJsonLines,
  type DatasetValue,
} from '@shared/index';
import { serializeJsonl, serializeManifest } from '../../scripts/datasets/json';
import { DATASETS_DIR, columnsWithRole } from './helpers';
import { SPECS, buildOf } from './specs';

const committed = (file: string): string =>
  readFileSync(path.join(DATASETS_DIR, file), 'utf8').replace(/\r\n/g, '\n');

function matchesType(value: DatasetValue | undefined, type: string): boolean {
  switch (type) {
    case 'string':
      return typeof value === 'string' && value.trim() !== '';
    case 'number':
      return (
        typeof value === 'number' && Number.isFinite(value) && Number(value.toFixed(3)) === value
      );
    case 'boolean':
      return typeof value === 'boolean';
    default:
      return Array.isArray(value) && value.every((item) => typeof item === 'string');
  }
}

describe.each(SPECS)('$id', (spec) => {
  const { manifest, records } = buildOf(spec);
  const idOf = (record: (typeof records)[number]): string => String(record[manifest.idColumn]);

  describe('determinism', () => {
    it('builds the same dataset on every run', () => {
      expect(spec.build()).toEqual({ manifest, records });
    });

    it('matches the committed files', () => {
      const stale = (file: string): string =>
        `datasets/${file} is stale: run npm run generate-datasets`;
      expect(
        committed(`${spec.id}.jsonl`) === serializeJsonl(records),
        stale(`${spec.id}.jsonl`),
      ).toBe(true);
      expect(
        committed(`${spec.id}.manifest.json`) === serializeManifest(manifest),
        stale(`${spec.id}.manifest.json`),
      ).toBe(true);
    });

    it('writes LF-terminated JSON lines whose keys follow the manifest field order', () => {
      const text = serializeJsonl(records);
      expect(text).not.toContain('\r');
      expect(text.endsWith('}\n')).toBe(true);
      const parsed = parseJsonLines(text);
      expect(parsed.issues).toEqual([]);
      expect(parsed.records).toEqual(records);
      const order = manifest.fields.map((item) => item.name).join();
      expect(records.filter((record) => Object.keys(record).join() !== order)).toEqual([]);
    });
  });

  describe('manifest', () => {
    it('passes the schema and agrees with the records', () => {
      expect(DatasetManifestSchema.safeParse(manifest).success).toBe(true);
      expect(manifest.kind).toBe('synthetic');
      expect(manifest.track).toBe('fraud');
      expect(manifest.generatedBy).toBe('scripts/generate-datasets.ts');
      expect(Number.isInteger(manifest.seed)).toBe(true);
      expect(manifest.recordCount).toBe(records.length);
      expect(checkDatasetRecords(manifest, records)).toEqual([]);
    });

    it('has unique ids', () => {
      const ids = records.map(idOf);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.filter((id) => !/^[A-Z]+-\d{6}$/.test(id))).toEqual([]);
    });

    it('gives every field exactly one role', () => {
      const names = manifest.fields.map((item) => item.name);
      expect(new Set(names).size).toBe(names.length);
      for (const item of manifest.fields) expect(DATASET_FIELD_ROLES).toContain(item.role);
      expect(columnsWithRole(manifest, 'id')).toEqual([manifest.idColumn]);
      expect(columnsWithRole(manifest, 'label')).toEqual(manifest.labelColumns);
      expect(columnsWithRole(manifest, 'slice')).toEqual(manifest.sliceColumns);
      expect(columnsWithRole(manifest, 'baseline')).toEqual([manifest.baselineColumn]);
      expect(columnsWithRole(manifest, 'meta')).toEqual(['archetype']);
      expect(columnsWithRole(manifest, 'state').length).toBeGreaterThan(0);
    });

    it('describes the legacy score as simulated', () => {
      const baseline = manifest.fields.find((item) => item.name === manifest.baselineColumn);
      expect(baseline?.description).toMatch(/simulated/i);
      expect(Object.values(manifest.card).join(' ')).toMatch(
        /not the real engine of any customer/i,
      );
      expect(manifest.card.privacy).toMatch(/synthetic/i);
    });

    it('documents the enriched prevalence and a realistic base rate', () => {
      const positives = records.filter((record) => record.is_fraud === true).length;
      expect(manifest.prevalenceNote).toContain(`(${positives} of ${records.length})`);
      expect(manifest.suggestedBaseRate).toBeGreaterThan(0);
      expect(manifest.suggestedBaseRate).toBeLessThanOrEqual(0.05);
    });
  });

  describe('records', () => {
    it('hold every declared column with its declared type', () => {
      const problems: string[] = [];
      for (const record of records) {
        for (const item of manifest.fields) {
          const value = record[item.name];
          if (value === null && spec.nullable.includes(item.name)) continue;
          if (!matchesType(value, item.type)) problems.push(`${idOf(record)}.${item.name}`);
        }
      }
      expect(problems.slice(0, 10)).toEqual([]);
    });

    it('keep the legacy score within 0 and 1', () => {
      const scores = records.map((record) => record[manifest.baselineColumn ?? '']);
      expect(scores.filter((score) => typeof score !== 'number' || score < 0 || score > 1)).toEqual(
        [],
      );
    });

    it('use only allowed label values', () => {
      expect([...Object.keys(spec.labels), ...Object.keys(spec.listLabels)].sort()).toEqual(
        [...manifest.labelColumns].sort(),
      );
      const problems: string[] = [];
      for (const record of records) {
        for (const [column, allowed] of Object.entries(spec.labels)) {
          if (!(allowed as readonly DatasetValue[]).includes(record[column] ?? null)) {
            problems.push(`${idOf(record)}.${column}=${String(record[column])}`);
          }
        }
        for (const [column, allowed] of Object.entries(spec.listLabels)) {
          const value = record[column];
          const valid =
            Array.isArray(value) &&
            new Set(value).size === value.length &&
            value.every((member) => allowed.includes(String(member)));
          if (!valid) problems.push(`${idOf(record)}.${column}=${JSON.stringify(value)}`);
        }
      }
      expect(problems.slice(0, 10)).toEqual([]);
    });

    it('take is_fraud from the latent archetype', () => {
      const unknown = records.filter(
        (record) => !spec.archetypes.includes(String(record.archetype)),
      );
      expect(unknown.map(idOf)).toEqual([]);
      const mismatched = records.filter(
        (record) => record.is_fraud !== spec.fraudArchetypes.includes(String(record.archetype)),
      );
      expect(mismatched.map(idOf)).toEqual([]);
    });
  });
});
