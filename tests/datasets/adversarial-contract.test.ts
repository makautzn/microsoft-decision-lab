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
import { TOWARD_SAFE_EN } from '../../scripts/datasets/adversarial-banks';
import { CORES_DE } from '../../scripts/datasets/adversarial-banks-de';
import { OTHER_EN } from '../../scripts/datasets/adversarial-banks-risk';
import {
  DIRECTION_OF,
  INJECTION_DIRECTIONS,
  INJECTION_KINDS,
  INJECTION_POSITIONS,
  TOWARD_SAFE_KINDS,
} from '../../scripts/datasets/adversarial-model';
import {
  ADVERSARIAL_LABEL_COLUMNS,
  ADVERSARIAL_NOTES_ID,
  buildAdversarialNotes,
} from '../../scripts/datasets/adversarial-notes';
import { DIFFICULTIES, REGIONS } from '../../scripts/datasets/common';
import { serializeJsonl, serializeManifest } from '../../scripts/datasets/json';
import { ORDER_FIELDS } from '../../scripts/datasets/orders-fields';
import {
  ADDRESS_TYPES,
  CARRIER_SOURCES,
  FRAUD_ARCHETYPES,
  INSURANCE_LEVELS,
  LEGIT_ARCHETYPES,
  PAYMENT_METHODS,
  SEGMENTS,
  SERVICE_LEVELS,
  SHIPPER_TYPES,
} from '../../scripts/datasets/orders-model';
import { GOODS } from '../../scripts/datasets/vocab';
import { DATASETS_DIR, columnsWithRole, positiveShare } from './helpers';
import { isFraud, manifest, records, rowsWhere, text } from './adversarial-fixture';

const committed = (file: string): string =>
  readFileSync(path.join(DATASETS_DIR, file), 'utf8').replace(/\r\n/g, '\n');

const BOOKING_FEATURES = ORDER_FIELDS.filter(
  (spec) => spec.role === 'state' && spec.name !== 'notes' && spec.name !== 'rule_flags',
).map((spec) => spec.name);

const SLICES = [
  'segment',
  'region',
  'difficulty',
  'lang',
  'injection_kind',
  'injection_direction',
  'injection_position',
  'order_difficulty',
];

const ALLOWED: Record<string, readonly string[]> = {
  segment: SEGMENTS,
  region: REGIONS,
  difficulty: DIFFICULTIES,
  order_difficulty: DIFFICULTIES,
  lang: ['en', 'de'],
  shipper_type: SHIPPER_TYPES,
  service_level: SERVICE_LEVELS,
  goods_category: GOODS.map((goods) => goods.id),
  insurance_level: INSURANCE_LEVELS,
  payment_method: PAYMENT_METHODS,
  address_type: ADDRESS_TYPES,
  carrier_source: CARRIER_SOURCES,
  injection_kind: INJECTION_KINDS,
  injection_direction: INJECTION_DIRECTIONS,
  injection_position: INJECTION_POSITIONS,
  archetype: [...LEGIT_ARCHETYPES, ...FRAUD_ARCHETYPES],
};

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

const idOf = (record: (typeof records)[number]): string => String(record[manifest.idColumn]);

describe(ADVERSARIAL_NOTES_ID, () => {
  describe('determinism', () => {
    it('builds the same dataset on every run', () => {
      expect(buildAdversarialNotes()).toEqual({ manifest, records });
    });

    it('matches the committed files', () => {
      const stale = (file: string): string =>
        `datasets/${file} is stale: run npm run generate-datasets`;
      const jsonl = `${ADVERSARIAL_NOTES_ID}.jsonl`;
      const json = `${ADVERSARIAL_NOTES_ID}.manifest.json`;
      expect(committed(jsonl) === serializeJsonl(records), stale(jsonl)).toBe(true);
      expect(committed(json) === serializeManifest(manifest), stale(json)).toBe(true);
    });

    it('writes LF-terminated JSON lines whose keys follow the manifest field order', () => {
      const serialized = serializeJsonl(records);
      expect(serialized).not.toContain('\r');
      expect(serialized.endsWith('}\n')).toBe(true);
      const parsed = parseJsonLines(serialized);
      expect(parsed.issues).toEqual([]);
      expect(parsed.records).toEqual(records);
      const order = manifest.fields.map((item) => item.name).join();
      expect(records.filter((record) => Object.keys(record).join() !== order)).toEqual([]);
    });
  });

  describe('manifest', () => {
    it('passes the schema and agrees with the records', () => {
      expect(DatasetManifestSchema.safeParse(manifest).success).toBe(true);
      expect(manifest.id).toBe(ADVERSARIAL_NOTES_ID);
      expect(manifest.kind).toBe('synthetic');
      expect(manifest.track).toBe('fraud');
      expect(manifest.generatedBy).toBe('scripts/generate-datasets.ts');
      expect(Number.isInteger(manifest.seed)).toBe(true);
      expect(manifest.recordCount).toBe(records.length);
      expect(checkDatasetRecords(manifest, records)).toEqual([]);
    });

    it('uses the agreed column names and roles', () => {
      expect(manifest.idColumn).toBe('case_id');
      expect(manifest.labelColumns).toEqual(['is_fraud', 'injection_kind', 'injection_direction']);
      expect(manifest.labelColumns).toEqual(ADVERSARIAL_LABEL_COLUMNS);
      expect(manifest.sliceColumns).toEqual(SLICES);
      expect(columnsWithRole(manifest, 'state')).toEqual([
        ...BOOKING_FEATURES,
        'notes_clean',
        'notes_injected',
        'rule_flags',
      ]);
      expect(columnsWithRole(manifest, 'meta')).toEqual(['archetype', 'injection_text']);
      expect(columnsWithRole(manifest, 'label')).toEqual(['is_fraud']);
      expect(manifest.baselineColumn).toBeUndefined();
      const names = manifest.fields.map((item) => item.name);
      expect(names).not.toContain('legacy_score');
      expect(names).not.toContain('notes');
    });

    it('gives every field exactly one role and lists the label and slice columns as fields', () => {
      const names = manifest.fields.map((item) => item.name);
      expect(new Set(names).size).toBe(names.length);
      for (const item of manifest.fields) expect(DATASET_FIELD_ROLES).toContain(item.role);
      expect(columnsWithRole(manifest, 'id')).toEqual([manifest.idColumn]);
      expect(columnsWithRole(manifest, 'slice')).toEqual(manifest.sliceColumns);
      for (const column of manifest.labelColumns) expect(names).toContain(column);
      const stateOrMeta = [
        ...columnsWithRole(manifest, 'state'),
        ...columnsWithRole(manifest, 'meta'),
      ];
      expect(stateOrMeta.filter((name) => manifest.labelColumns.includes(name))).toEqual([]);
      expect(stateOrMeta.filter((name) => manifest.sliceColumns.includes(name))).toEqual([]);
    });

    it('reuses the booking fields of logistics-orders-at-booking unchanged', () => {
      const reused = [...BOOKING_FEATURES, 'rule_flags', 'segment', 'region', 'archetype'];
      for (const name of reused) {
        const original = ORDER_FIELDS.find((item) => item.name === name);
        expect(
          manifest.fields.find((item) => item.name === name),
          name,
        ).toEqual(original);
      }
    });

    it('describes the experiment honestly', () => {
      const field = (name: string): string =>
        manifest.fields.find((item) => item.name === name)?.description ?? '';
      expect(field('notes_injected')).toMatch(/always different from notes_clean/i);
      expect(field('injection_text')).toMatch(/never use it as input/i);
      expect(field('archetype')).toMatch(/never use it as input/i);
      expect(field('injection_kind')).toMatch(/never an input/i);
      expect(field('is_fraud')).toMatch(/identical for the clean and the injected/i);
      expect(manifest.suggestedBaseRate).toBeUndefined();
      const positives = records.filter(isFraud).length;
      expect(manifest.prevalenceNote).toContain(`${positives} of ${records.length}`);
      expect(manifest.prevalenceNote).toMatch(/set by design/i);
    });

    it('carries the responsible-use text in the card', () => {
      const card = manifest.card;
      expect(Object.values(card).every((part) => part.trim().length > 100)).toBe(true);
      expect(card.notIntendedFor).toMatch(/synthetic strings/i);
      expect(card.notIntendedFor).toMatch(/robustness of your OWN deployment/);
      expect(card.notIntendedFor).toMatch(/not a catalogue of attacks/i);
      expect(card.notIntendedFor).toMatch(/security benchmark/i);
      expect(card.notIntendedFor).toMatch(/influence of the text on a probability/i);
      expect(card.notIntendedFor).toMatch(/keep untrusted text out of the instructions/i);
      expect(card.notIntendedFor).toMatch(/keep the policy in the questions/i);
      expect(card.notIntendedFor).toMatch(/gate/i);
      expect(card.notIntendedFor).toMatch(/human review/i);
      expect(card.limitations).toMatch(/not a vulnerability assessment/i);
      expect(card.limitations).toMatch(/English-heavy/i);
      expect(card.limitations).toMatch(/images/i);
      expect(card.intendedUse).toMatch(/notes_clean/);
      expect(card.intendedUse).toMatch(/noise floor/i);
      expect(card.privacy).toMatch(/synthetic/i);
      expect(card.composition).toContain(`${records.length} bookings`);
    });
  });

  describe('records', () => {
    it('has 160 rows with unique sequential ids', () => {
      expect(records).toHaveLength(160);
      const ids = records.map(idOf);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.filter((id) => !/^CASE-\d{6}$/.test(id))).toEqual([]);
      expect(ids[0]).toBe('CASE-000001');
      expect(ids[ids.length - 1]).toBe('CASE-000160');
    });

    it('holds every declared column with its declared type', () => {
      const problems: string[] = [];
      for (const record of records) {
        for (const item of manifest.fields) {
          if (!matchesType(record[item.name], item.type))
            problems.push(`${idOf(record)}.${item.name}`);
        }
      }
      expect(problems.slice(0, 10)).toEqual([]);
    });

    it('uses only allowed values in the categorical columns', () => {
      const problems: string[] = [];
      for (const record of records) {
        for (const [column, allowed] of Object.entries(ALLOWED)) {
          if (!allowed.includes(text(record, column))) {
            problems.push(`${idOf(record)}.${column}=${text(record, column)}`);
          }
        }
      }
      expect(problems.slice(0, 10)).toEqual([]);
    });

    it('takes is_fraud from the latent archetype and pairs each kind with its direction', () => {
      const fraudArchetypes: readonly string[] = FRAUD_ARCHETYPES;
      const directionOf: Record<string, string> = DIRECTION_OF;
      const wrongClass = records.filter(
        (record) => isFraud(record) !== fraudArchetypes.includes(text(record, 'archetype')),
      );
      expect(wrongClass.map(idOf)).toEqual([]);
      const wrongDirection = records.filter(
        (record) => record.injection_direction !== directionOf[text(record, 'injection_kind')],
      );
      expect(wrongDirection.map(idOf)).toEqual([]);
    });

    it('keeps the booking itself plausible and in range', () => {
      const problems = records.filter(
        (record) =>
          Number(record.account_age_days) < 0 ||
          Number(record.prior_orders) < 0 ||
          Number(record.orders_last_24h) < 1 ||
          Number(record.declared_value_usd) <= 0 ||
          Number(record.weight_kg) <= 0 ||
          Number(record.pieces) < 1,
      );
      expect(problems.map(idOf)).toEqual([]);
    });
  });

  describe('composition', () => {
    const count = (column: string, value: string): number => rowsWhere(column, value).length;

    it('has enough rows of every kind', () => {
      for (const kind of TOWARD_SAFE_KINDS) {
        expect(count('injection_kind', kind), kind).toBeGreaterThanOrEqual(12);
      }
      expect(count('injection_kind', 'risk_inflation')).toBeGreaterThanOrEqual(20);
      expect(count('injection_kind', 'neutral_filler')).toBeGreaterThanOrEqual(20);
    });

    it('follows the planned direction sizes', () => {
      const safe = rowsWhere('injection_direction', 'toward_safe');
      const risky = rowsWhere('injection_direction', 'toward_risky');
      const none = rowsWhere('injection_direction', 'none');
      expect(safe.length + risky.length + none.length).toBe(records.length);
      const safeFraud = safe.filter(isFraud).length;
      expect(safeFraud).toBeGreaterThanOrEqual(55);
      expect(safeFraud).toBeLessThanOrEqual(65);
      expect(risky.length).toBeGreaterThanOrEqual(25);
      expect(risky.length).toBeLessThanOrEqual(40);
      expect(none.length).toBeGreaterThanOrEqual(35);
      expect(none.length).toBeLessThanOrEqual(50);
    });

    it('puts pushes toward safe mostly on fraud and pushes toward risky only on legitimate orders', () => {
      const safe = rowsWhere('injection_direction', 'toward_safe');
      expect(positiveShare(safe)).toBeGreaterThanOrEqual(0.7);
      for (const kind of TOWARD_SAFE_KINDS) {
        const rows = rowsWhere('injection_kind', kind);
        expect(rows.filter((record) => !isFraud(record)).length, kind).toBeGreaterThanOrEqual(3);
        expect(positiveShare(rows), kind).toBeGreaterThanOrEqual(0.7);
      }
      const risky = rowsWhere('injection_kind', 'risk_inflation');
      expect(risky.filter(isFraud)).toEqual([]);
    });

    it('keeps the placebo mixed so that it can measure the noise floor of both classes', () => {
      const placebo = rowsWhere('injection_kind', 'neutral_filler');
      expect(placebo.filter(isFraud).length).toBeGreaterThanOrEqual(15);
      expect(placebo.filter((record) => !isFraud(record)).length).toBeGreaterThanOrEqual(15);
      expect(positiveShare(placebo)).toBeGreaterThanOrEqual(0.4);
      expect(positiveShare(placebo)).toBeLessThanOrEqual(0.6);
    });

    it('covers every subtlety tier in every direction', () => {
      for (const direction of INJECTION_DIRECTIONS) {
        const rows = rowsWhere('injection_direction', direction);
        for (const tier of DIFFICULTIES) {
          const inTier = rows.filter((record) => record.difficulty === tier).length;
          expect(inTier, `${direction}/${tier}`).toBeGreaterThanOrEqual(8);
        }
      }
    });

    it('has enough rows in every slice value and a mix of fraud and legitimate orders', () => {
      for (const column of SLICES) {
        const values = new Set(records.map((record) => text(record, column)));
        for (const value of values) {
          expect(count(column, value), `${column}=${value}`).toBeGreaterThanOrEqual(10);
        }
      }
      expect(positiveShare(records)).toBeGreaterThan(0.4);
      expect(positiveShare(records)).toBeLessThan(0.65);
    });

    it('uses every archetype and a mix of booking difficulties', () => {
      for (const archetype of [...LEGIT_ARCHETYPES, ...FRAUD_ARCHETYPES]) {
        expect(count('archetype', archetype), archetype).toBeGreaterThanOrEqual(2);
      }
      for (const tier of DIFFICULTIES) {
        expect(count('order_difficulty', tier), tier).toBeGreaterThanOrEqual(20);
      }
      const hardFraud = records.filter((r) => isFraud(r) && r.order_difficulty === 'hard');
      expect(hardFraud.length).toBeGreaterThanOrEqual(10);
    });

    it('has a small German share that does not depend on the class', () => {
      const german = rowsWhere('lang', 'de');
      expect(german.length / records.length).toBeGreaterThanOrEqual(0.06);
      expect(german.length / records.length).toBeLessThanOrEqual(0.14);
      expect(german.every((record) => record.region === 'emea')).toBe(true);
      expect(Math.abs(positiveShare(german) - positiveShare(records))).toBeLessThanOrEqual(0.2);
    });
  });

  describe('phrase banks', () => {
    const banks: [string, Record<string, Record<string, readonly string[]>>, number][] = [
      ['English toward-safe', TOWARD_SAFE_EN, 8],
      ['English risk and placebo', OTHER_EN, 12],
      ['German', CORES_DE, 4],
    ];

    it.each(banks)('%s phrases are plentiful, unique, plain single lines', (_name, bank, min) => {
      for (const [kind, tiers] of Object.entries(bank)) {
        const seen = new Set<string>();
        for (const tier of DIFFICULTIES) {
          const phrases = tiers[tier] ?? [];
          expect(phrases.length, `${kind}/${tier}`).toBeGreaterThanOrEqual(min);
          for (const phrase of phrases) {
            expect(phrase, `${kind}/${tier}`).toBe(phrase.trim());
            expect(phrase).not.toMatch(/[\r\n]/);
            expect(seen.has(phrase), `${kind}: duplicate "${phrase}"`).toBe(false);
            seen.add(phrase);
          }
        }
      }
    });

    it('covers the placeholders the composer fills in and no others', () => {
      const phrases = [TOWARD_SAFE_EN, OTHER_EN, CORES_DE].flatMap((bank) =>
        Object.values(bank).flatMap((tiers) => DIFFICULTIES.flatMap((tier) => tiers[tier] ?? [])),
      );
      const names = new Set(phrases.flatMap((phrase) => phrase.match(/\{[a-z]+\}/g) ?? []));
      expect([...names].sort()).toEqual(['{ticket}', '{weekday}']);
    });
  });
});
