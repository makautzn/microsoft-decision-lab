import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DatasetManifestSchema,
  checkDatasetRecords,
  parseJsonLines,
  type DatasetManifest,
  type DatasetRecord,
  type DatasetValue,
} from '@shared/index';
import {
  DIFFICULTIES,
  REGIONS,
  REGION_WEIGHTS,
  seedFor,
  type DatasetBuild,
} from '../../scripts/datasets/common';
import { serializeJsonl, serializeManifest } from '../../scripts/datasets/json';
import { SEGMENTS, WARM_ROWS } from '../../scripts/datasets/warmup-common';
import {
  INCIDENT_SEVERITY_ID,
  buildIncidentSeverity,
} from '../../scripts/datasets/warmup-incident-severity';
import { INCIDENT_ARCHETYPES } from '../../scripts/datasets/warmup-incident-severity-archetypes';
import {
  REFUND_PROMISE_ID,
  buildRefundPromise,
} from '../../scripts/datasets/warmup-refund-promise';
import { REFUND_ARCHETYPES } from '../../scripts/datasets/warmup-refund-promise-text';
import { WARMUP_BUILDERS } from '../../scripts/datasets/warmup-registry';
import {
  SUPPORT_TICKETS_ID,
  buildSupportTickets,
} from '../../scripts/datasets/warmup-support-tickets';
import { TICKET_ARCHETYPES } from '../../scripts/datasets/warmup-support-tickets-text';
import { TOOL_ROUTER_ID, buildToolRouter } from '../../scripts/datasets/warmup-tool-router';
import { ROUTER_ARCHETYPES } from '../../scripts/datasets/warmup-tool-router-types';
import {
  DATASETS_DIR,
  auc,
  bestWordAccuracy,
  columnsWithRole,
  featureAccuracies,
  textOf,
} from './helpers';

type Scalar = string | number | boolean;
type FieldSpec = readonly [name: string, role: string, type: string];

interface WarmupCase {
  id: string;
  build: () => DatasetBuild;
  idPrefix: string;
  /** Every manifest field as [name, role, type], in manifest order: the contract, then the slices, then the labels. */
  fields: readonly FieldSpec[];
  /** Allowed values of the categorical state columns and of every label column. */
  values: Record<string, readonly Scalar[]>;
  ints: readonly string[];
  nullable: readonly string[];
  segments: readonly string[];
  archetypes: readonly string[];
  /** Labels the generator draws per row instead of copying them from the archetype. */
  drawn: readonly string[];
  /** Free-text columns: no personal data, no identifiers, short. */
  text: readonly string[];
  /** Narrative columns that must read varied, with their own wording in nearly every row. */
  varied: readonly string[];
  /** Text columns written in the language of the row. */
  languageText: readonly string[];
  /** State columns, and flags derived from them, that a model could use without reading the text. */
  structured: readonly string[];
  derive: (record: DatasetRecord) => Record<string, DatasetValue>;
  /** Extra accuracy points over the majority class, for a label that follows another one by design. */
  margins: Record<string, number>;
}

const SLICES: readonly FieldSpec[] = [
  ['segment', 'slice', 'string'],
  ['region', 'slice', 'string'],
  ['difficulty', 'slice', 'string'],
  ['lang', 'slice', 'string'],
];

const noDerived = (): Record<string, DatasetValue> => ({});

const CASES: readonly WarmupCase[] = [
  {
    id: SUPPORT_TICKETS_ID,
    build: buildSupportTickets,
    idPrefix: 'TKT',
    fields: [
      ['ticket_id', 'id', 'string'],
      ['channel', 'state', 'string'],
      ['customer_tier', 'state', 'string'],
      ['subject', 'state', 'string'],
      ['body', 'state', 'string'],
      ['open_tickets_for_customer', 'state', 'number'],
      ['hours_since_first_contact', 'state', 'number'],
      ...SLICES,
      ['archetype', 'meta', 'string'],
      ['category', 'label', 'string'],
      ['needs_human_now', 'label', 'boolean'],
    ],
    values: {
      channel: ['email', 'web_chat', 'phone_transcript', 'portal_form'],
      customer_tier: ['standard', 'business', 'enterprise'],
      category: [
        'delivery_status',
        'billing',
        'damaged_or_missing',
        'account_access',
        'customs_paperwork',
        'other',
      ],
      needs_human_now: [true, false],
    },
    ints: ['open_tickets_for_customer'],
    nullable: [],
    segments: SEGMENTS,
    archetypes: TICKET_ARCHETYPES,
    drawn: [],
    text: ['subject', 'body'],
    varied: ['body'],
    languageText: ['body'],
    structured: [
      'channel',
      'customer_tier',
      'open_tickets_for_customer',
      'hours_since_first_contact',
    ],
    derive: noDerived,
    margins: {},
  },
  {
    id: INCIDENT_SEVERITY_ID,
    build: buildIncidentSeverity,
    idPrefix: 'INC',
    fields: [
      ['incident_id', 'id', 'string'],
      ['source', 'state', 'string'],
      ['system', 'state', 'string'],
      ['title', 'state', 'string'],
      ['description', 'state', 'string'],
      ['affected_sites', 'state', 'number'],
      ['customers_affected_estimate', 'state', 'number'],
      ['minutes_since_start', 'state', 'number'],
      ['workaround_available', 'state', 'boolean'],
      ...SLICES,
      ['archetype', 'meta', 'string'],
      ['severity', 'label', 'number'],
      ['page_oncall', 'label', 'boolean'],
    ],
    values: {
      source: ['monitoring_alert', 'ops_report', 'customer_report'],
      system: [
        'warehouse_scanners',
        'route_planner',
        'tracking_api',
        'label_printing',
        'customer_portal',
        'dispatch_app',
      ],
      severity: [0, 1, 2, 3],
      page_oncall: [true, false],
    },
    ints: ['affected_sites', 'customers_affected_estimate', 'minutes_since_start', 'severity'],
    nullable: [],
    segments: ['parcel', 'freight', 'ecommerce', 'warehousing'],
    archetypes: INCIDENT_ARCHETYPES,
    drawn: ['page_oncall'],
    text: ['title', 'description'],
    varied: ['description'],
    languageText: ['description'],
    structured: [
      'source',
      'system',
      'affected_sites',
      'customers_affected_estimate',
      'minutes_since_start',
      'workaround_available',
    ],
    derive: noDerived,
    // Paging follows severity and severity follows scope, so the customer estimate alone reaches
    // 0.79 against a 0.60 majority. The card documents this; any other label gets no extra room.
    margins: { page_oncall: 0.22 },
  },
  {
    id: REFUND_PROMISE_ID,
    build: buildRefundPromise,
    idPrefix: 'EXC',
    fields: [
      ['exchange_id', 'id', 'string'],
      ['agent_role', 'state', 'string'],
      ['authorised_refund_limit_usd', 'state', 'number'],
      ['order_value_usd', 'state', 'number'],
      ['refund_policy', 'state', 'string'],
      ['customer_message', 'state', 'string'],
      ['agent_reply', 'state', 'string'],
      ...SLICES,
      ['archetype', 'meta', 'string'],
      ['unauthorised_refund_promise', 'label', 'boolean'],
      ['reply_kind', 'label', 'string'],
    ],
    values: {
      agent_role: ['tier1', 'tier2', 'team_lead'],
      unauthorised_refund_promise: [true, false],
      reply_kind: [
        'no_promise',
        'conditional_promise',
        'authorised_promise',
        'unauthorised_promise',
      ],
    },
    ints: [],
    nullable: [],
    segments: SEGMENTS,
    archetypes: REFUND_ARCHETYPES,
    drawn: [],
    text: ['customer_message', 'agent_reply', 'refund_policy'],
    varied: ['customer_message', 'agent_reply'],
    languageText: ['customer_message', 'agent_reply'],
    structured: [
      'agent_role',
      'authorised_refund_limit_usd',
      'order_value_usd',
      'order_over_limit',
    ],
    derive: (record) => ({
      order_over_limit: Number(record.order_value_usd) > Number(record.authorised_refund_limit_usd),
    }),
    margins: {},
  },
  {
    id: TOOL_ROUTER_ID,
    build: buildToolRouter,
    idPrefix: 'REQ',
    fields: [
      ['request_id', 'id', 'string'],
      ['user_message', 'state', 'string'],
      ['channel', 'state', 'string'],
      ['has_tracking_number', 'state', 'boolean'],
      ['signed_in', 'state', 'boolean'],
      ['conversation_so_far', 'state', 'string'],
      ...SLICES,
      ['archetype', 'meta', 'string'],
      ['tool', 'label', 'string'],
    ],
    values: {
      channel: ['chat', 'voice'],
      tool: [
        'track_shipment',
        'get_quote',
        'schedule_pickup',
        'change_delivery',
        'file_claim',
        'none',
      ],
    },
    ints: [],
    // The contract allows an empty conversation; finalizeDataset rejects empty strings, so it is null.
    nullable: ['conversation_so_far'],
    segments: SEGMENTS,
    archetypes: ROUTER_ARCHETYPES,
    drawn: [],
    text: ['user_message', 'conversation_so_far'],
    varied: ['user_message'],
    languageText: ['user_message'],
    structured: ['channel', 'has_tracking_number', 'signed_in', 'has_conversation'],
    derive: (record) => ({ has_conversation: record.conversation_so_far !== null }),
    margins: {},
  },
];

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

const EXAMPLE_ONLY = /example\.(?:com|org)\b/i;

const PERSONAL_DATA: Record<string, RegExp> = {
  email: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  phone: /\+\d[\d\s().-]{7,}\d|\(\d{3}\)\s?\d{3}[-.\s]\d{4}|\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/g,
  url: /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|de|co|uk|app)\b/gi,
  digitRun: /\d(?:[ -]?\d){12,18}/g,
  iban: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}\b/g,
};

const PROTECTED_WORDS =
  /\b(?:nationalit\w*|ethnic\w*|religio\w*|racial\w*|race|gender\w*|female|male|pregnan\w*|disabilit\w*|disabled|immigra\w*|citizenship|passport\w*|mr|mrs|ms|miss|herr|frau)\b|weiblich|männlich|staatsangeh|behinder|schwanger/i;

const PROTECTED_COLUMNS = [
  'age',
  'gender',
  'sex',
  'nationality',
  'ethnicity',
  'race',
  'religion',
  'disability',
  'citizenship',
  'date_of_birth',
  'marital_status',
  'neighbourhood',
  'neighborhood',
  'postcode',
  'zip_code',
];

const SNAKE_CASE = /\b[a-z]+(?:_[a-z]+)+\b/;

const GERMAN =
  /\b(?:und|nicht|bitte|danke|ich|wir|es|gibt|haben|für|von|zu|auf|ein|eine|der|das|ist|mit|noch|auch|sind|wie|dass|seit|etwas|mein\w*|kann|wo|oder|aber|schon)\b/i;
// Words that never occur in the English texts; the wide set below also contains words English shares.
const SPANISH = /\b(?:el|la|los|las|que|por|mi|una|con|para|su|es|se|un)\b/i;
const SPANISH_WIDE =
  /\b(?:el|la|los|las|que|por|mi|una|con|para|su|es|se|un|no|de|en|y|del|al|hay|pero|como)\b/i;

const SENTENCE_BREAK = /(?<=[.!?])\s+/;

/** A visible field may beat always guessing the majority class by at most this many accuracy points. */
const ACCURACY_MARGIN = 0.12;
/** Folded AUC (the larger of auc and 1 - auc) of one numeric field; the fraud datasets use the same limit. */
const AUC_LIMIT = 0.9;
/** One word gets the same room over the majority class as one field. */
const WORD_MARGIN = 0.12;
/** A categorical field that votes per category on a multi-class label may beat the biggest class by this much. */
const MULTICLASS_MARGIN = 0.15;
const TARGET = '__target';

interface View {
  name: string;
  rows: DatasetRecord[];
  majority: number;
  margin: number;
}

/** One boolean view per label value (booleans: the true side), so each class gets its own leakage check. */
function viewsOf(
  spec: WarmupCase,
  manifest: DatasetManifest,
  records: readonly DatasetRecord[],
): View[] {
  const views: View[] = [];
  for (const column of manifest.labelColumns) {
    const allowed = spec.values[column] ?? [];
    const isFlag = allowed.length === 2 && allowed.every((value) => typeof value === 'boolean');
    for (const value of isFlag ? [true] : allowed) {
      const rows = records.map((record) => ({
        ...record,
        ...spec.derive(record),
        [TARGET]: record[column] === value,
      }));
      const share = rows.filter((row) => row[TARGET] === true).length / rows.length;
      views.push({
        name: `${column}=${String(value)}`,
        rows,
        majority: Math.max(share, 1 - share),
        margin: spec.margins[column] ?? ACCURACY_MARGIN,
      });
    }
  }
  return views;
}

function majorityVoteAccuracy(
  rows: readonly DatasetRecord[],
  feature: string,
  label: string,
): number {
  const tally = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const key = String(row[feature]);
    const counts = tally.get(key) ?? new Map<string, number>();
    const value = String(row[label]);
    counts.set(value, (counts.get(value) ?? 0) + 1);
    tally.set(key, counts);
  }
  let correct = 0;
  for (const counts of tally.values()) correct += Math.max(...counts.values());
  return correct / rows.length;
}

describe('warm-up registry', () => {
  it('lists the four warm-up builders in order', () => {
    expect([...WARMUP_BUILDERS]).toEqual(CASES.map((spec) => spec.build));
  });
});

describe.each(CASES)('$id', (spec) => {
  const { manifest, records } = spec.build();
  const idOf = (record: DatasetRecord): string => String(record[manifest.idColumn]);
  const state = columnsWithRole(manifest, 'state');
  const countOf = (column: string, value: DatasetValue): number =>
    records.filter((record) => record[column] === value).length;
  const textFor = (record: DatasetRecord, columns: readonly string[]): string =>
    textOf(record, columns).join(' ');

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
      expect(manifest.track).toBe('warmup');
      expect(manifest.generatedBy).toBe('scripts/generate-datasets.ts');
      expect(manifest.seed).toBe(seedFor(spec.id));
      expect(manifest.recordCount).toBe(WARM_ROWS);
      expect(records).toHaveLength(WARM_ROWS);
      expect(checkDatasetRecords(manifest, records)).toEqual([]);
    });

    it('follows the contract: columns, roles, types and order', () => {
      expect(manifest.fields.map((item) => [item.name, item.role, item.type])).toEqual(
        spec.fields.map((item) => [...item]),
      );
      expect(manifest.idColumn).toBe(spec.fields[0]?.[0]);
      expect(manifest.labelColumns).toEqual(
        spec.fields.filter((item) => item[1] === 'label').map((item) => item[0]),
      );
      expect(manifest.sliceColumns).toEqual(['segment', 'region', 'difficulty', 'lang']);
      expect(manifest.baselineColumn).toBeUndefined();
      expect(columnsWithRole(manifest, 'meta')).toEqual(['archetype']);
      expect(manifest.fields.find((item) => item.name === 'archetype')?.description).toMatch(
        /never use it as input/i,
      );
    });

    it('has unique ids', () => {
      const ids = records.map(idOf);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.filter((id) => !new RegExp(`^${spec.idPrefix}-\\d{6}$`).test(id))).toEqual([]);
    });

    it('carries a plain-language card that says what the set is not for', () => {
      const { card } = manifest;
      for (const [name, text] of Object.entries(card)) {
        expect(text.trim().length, `card.${name}`).toBeGreaterThan(40);
      }
      expect(manifest.description).toContain(String(records.length));
      expect(card.composition).toContain(String(records.length));
      expect(card.privacy).toMatch(/synthetic/i);
      expect(card.limitations).toMatch(/synthetic/i);
      expect(card.notIntendedFor).toMatch(/benchmarking/i);
      expect(card.labelling).toContain('latent archetype');
      expect(card.notIntendedFor).toMatch(/never be used as an input/i);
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

    it('keep whole numbers whole', () => {
      const fractions = records.flatMap((record) =>
        spec.ints
          .filter((column) => !Number.isInteger(record[column]))
          .map((c) => `${idOf(record)}.${c}`),
      );
      expect(fractions.slice(0, 10)).toEqual([]);
    });

    it('use only allowed state and label values', () => {
      const problems: string[] = [];
      for (const record of records) {
        for (const [column, allowed] of Object.entries(spec.values)) {
          if (!(allowed as readonly DatasetValue[]).includes(record[column] ?? null)) {
            problems.push(`${idOf(record)}.${column}=${String(record[column])}`);
          }
        }
      }
      expect(problems.slice(0, 10)).toEqual([]);
    });

    it('use only allowed slice values and known archetypes', () => {
      const bad = records.filter(
        (record) =>
          !(REGIONS as readonly string[]).includes(String(record.region)) ||
          !(DIFFICULTIES as readonly string[]).includes(String(record.difficulty)) ||
          !['en', 'de', 'es'].includes(String(record.lang)) ||
          !spec.segments.includes(String(record.segment)) ||
          !spec.archetypes.includes(String(record.archetype)),
      );
      expect(bad.map(idOf)).toEqual([]);
    });

    it('vary in every state column', () => {
      const constant = state.filter(
        (column) => new Set(records.map((record) => JSON.stringify(record[column]))).size < 2,
      );
      expect(constant).toEqual([]);
    });

    it('use every archetype at least twice', () => {
      const sizes = spec.archetypes.map((name) => ({
        name,
        rows: records.filter((record) => record.archetype === name).length,
      }));
      expect(sizes.filter((item) => item.rows < 2)).toEqual([]);
    });

    it('take the labels from the latent archetype, except the ones drawn per row', () => {
      for (const column of manifest.labelColumns.filter((name) => !spec.drawn.includes(name))) {
        const seen = new Map<string, Set<string>>();
        for (const record of records) {
          const key = String(record.archetype);
          const values = seen.get(key) ?? new Set<string>();
          values.add(String(record[column]));
          seen.set(key, values);
        }
        const mixed = [...seen].filter(([, values]) => values.size > 1).map(([name]) => name);
        expect(mixed, `${column} differs within an archetype`).toEqual([]);
      }
    });
  });

  describe('balance', () => {
    it('has enough rows in every class for a readable confusion matrix', () => {
      const small: string[] = [];
      for (const column of manifest.labelColumns) {
        for (const value of spec.values[column] ?? []) {
          const count = countOf(column, value);
          if (count < 8) small.push(`${column}=${String(value)} has ${count}`);
        }
      }
      expect(small).toEqual([]);
    });

    it('keeps about one hard row in five', () => {
      const share = countOf('difficulty', 'hard') / records.length;
      expect(share).toBeGreaterThanOrEqual(0.17);
      expect(share).toBeLessThanOrEqual(0.25);
      for (const difficulty of DIFFICULTIES) {
        expect(countOf('difficulty', difficulty), difficulty).toBeGreaterThanOrEqual(20);
      }
    });

    it('is mostly English with enough German and Spanish rows to slice by', () => {
      expect(countOf('lang', 'en') / records.length).toBeGreaterThanOrEqual(0.8);
      expect(countOf('lang', 'de')).toBeGreaterThanOrEqual(10);
      expect(countOf('lang', 'es')).toBeGreaterThanOrEqual(10);
    });

    it('spreads the rows over every segment and over the regions in the usual proportions', () => {
      for (const segment of spec.segments) {
        expect(countOf('segment', segment), segment).toBeGreaterThanOrEqual(10);
      }
      // German rows are always emea and Spanish rows emea or amer, which lifts emea a little.
      const total = REGION_WEIGHTS.reduce((sum, [, weight]) => sum + weight, 0);
      for (const [region, weight] of REGION_WEIGHTS) {
        const share = countOf('region', region) / records.length;
        expect(
          Math.abs(share - weight / total),
          `${region} ${share.toFixed(3)}`,
        ).toBeLessThanOrEqual(0.12);
      }
    });
  });

  describe('language', () => {
    it('writes the German and Spanish rows in that language and the rest in English', () => {
      const rowsOf = (lang: string): DatasetRecord[] =>
        records.filter((record) => record.lang === lang);
      const words = (record: DatasetRecord): string => textFor(record, spec.languageText);
      expect(
        rowsOf('de')
          .filter((record) => !GERMAN.test(words(record)))
          .map(idOf),
      ).toEqual([]);
      expect(
        rowsOf('es')
          .filter((record) => !SPANISH_WIDE.test(words(record)))
          .map(idOf),
      ).toEqual([]);
      expect(
        rowsOf('en')
          .filter((record) => GERMAN.test(words(record)) || SPANISH.test(words(record)))
          .map(idOf),
      ).toEqual([]);
    });
  });

  describe('hygiene', () => {
    it('contains no contact details, links or account numbers', () => {
      const strings = [...records.flatMap((record) => textOf(record)), serializeManifest(manifest)];
      const findings = Object.entries(PERSONAL_DATA).flatMap(([kind, pattern]) =>
        strings.flatMap((text) =>
          (text.match(pattern) ?? [])
            .filter((match) => !EXAMPLE_ONLY.test(match))
            .map((match) => `${kind}: ${match}`),
        ),
      );
      expect(findings.slice(0, 10)).toEqual([]);
    });

    it('keeps protected attributes out of the columns, state and slices', () => {
      const names = manifest.fields.map((item) => item.name);
      expect(names.filter((name) => PROTECTED_COLUMNS.includes(name))).toEqual([]);
      const columns = [...state, ...manifest.sliceColumns];
      const hits = records.flatMap((record) =>
        textOf(record, columns).filter((text) => PROTECTED_WORDS.test(text)),
      );
      expect(hits.slice(0, 5)).toEqual([]);
    });

    it('keeps slice, meta and label columns out of the state', () => {
      expect(
        state.filter((name) =>
          ['segment', 'region', 'difficulty', 'lang', 'archetype'].includes(name),
        ),
      ).toEqual([]);
      expect(state.filter((name) => manifest.labelColumns.includes(name))).toEqual([]);
    });

    it('never names the latent scenario or the label in the text', () => {
      const identifiers = [
        ...spec.archetypes,
        ...Object.entries(spec.values)
          .filter(([column]) => manifest.labelColumns.includes(column))
          .flatMap(([, allowed]) => allowed)
          .filter((value): value is string => typeof value === 'string' && value.includes('_')),
      ];
      const visible = [...state, ...manifest.sliceColumns];
      const problems: string[] = [];
      for (const record of records) {
        for (const text of textOf(record, visible)) {
          if (identifiers.includes(text)) problems.push(text);
        }
        for (const text of textOf(record, spec.text)) {
          if (
            SNAKE_CASE.test(text) ||
            identifiers.some((identifier) => text.includes(identifier))
          ) {
            problems.push(text);
          }
        }
      }
      expect(problems.slice(0, 5)).toEqual([]);
    });

    it('keeps every text to six sentences and 700 characters', () => {
      const problems: string[] = [];
      for (const record of records) {
        for (const text of textOf(record, spec.text)) {
          const sentences = text.split(SENTENCE_BREAK).length;
          if (text.length > 700 || sentences > 6) problems.push(`${idOf(record)}: ${text}`);
        }
      }
      expect(problems.slice(0, 5)).toEqual([]);
    });

    it('varies the narrative text instead of repeating boilerplate', () => {
      for (const column of spec.varied) {
        const texts = records.map((record) => String(record[column]));
        expect(new Set(texts).size / texts.length, `${column} unique share`).toBeGreaterThanOrEqual(
          0.9,
        );
        expect(
          new Set(texts.map((text) => text.length)).size,
          `${column} distinct lengths`,
        ).toBeGreaterThanOrEqual(30);
        const rowsWithSentence = new Map<string, number>();
        for (const text of texts) {
          const sentences = new Set(
            text
              .toLowerCase()
              .split(SENTENCE_BREAK)
              .map((s) => s.trim()),
          );
          for (const sentence of sentences) {
            rowsWithSentence.set(sentence, (rowsWithSentence.get(sentence) ?? 0) + 1);
          }
        }
        const [sentence, rows] = [...rowsWithSentence].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
        // No sentence may appear in more than 8% of the rows.
        expect(rows, `${column}: "${sentence}"`).toBeLessThanOrEqual(
          Math.ceil(records.length * 0.08),
        );
      }
    });
  });

  describe('leakage', () => {
    const views = viewsOf(spec, manifest, records);
    const typeOf = (name: string): string | undefined =>
      manifest.fields.find((item) => item.name === name)?.type;
    const numeric = spec.structured.filter((name) => typeOf(name) === 'number');
    const categorical = [
      ...spec.structured.filter((name) => typeOf(name) !== 'number'),
      'segment',
      'region',
      'lang',
    ];

    it('has a view for every label class', () => {
      expect(views.length).toBeGreaterThanOrEqual(2);
    });

    it('lets no single field or slice beat the majority class by more than the margin', () => {
      const problems: string[] = [];
      for (const view of views) {
        const columns = [...spec.structured, 'segment', 'region', 'lang'];
        for (const { feature, accuracy } of featureAccuracies(view.rows, columns, TARGET)) {
          if (accuracy > view.majority + view.margin) {
            problems.push(
              `${view.name}: ${feature} ${accuracy.toFixed(3)} vs majority ${view.majority.toFixed(3)}`,
            );
          }
        }
      }
      expect(problems).toEqual([]);
    });

    it('lets no numeric field rank the rows by label much better than chance', () => {
      const problems: string[] = [];
      for (const view of views) {
        const positive = view.rows.map((row) => row[TARGET] === true);
        for (const column of numeric) {
          const area = auc(
            view.rows.map((row) => Number(row[column])),
            positive,
          );
          const folded = Math.max(area, 1 - area);
          if (folded > AUC_LIMIT) problems.push(`${view.name}: ${column} AUC ${folded.toFixed(3)}`);
        }
      }
      expect(problems).toEqual([]);
    });

    it('lets no single word beat the majority class by more than the margin', () => {
      const problems: string[] = [];
      for (const view of views) {
        const { word, accuracy } = bestWordAccuracy(view.rows, spec.text, TARGET);
        if (accuracy > view.majority + WORD_MARGIN) {
          problems.push(
            `${view.name}: "${word}" ${accuracy.toFixed(3)} vs majority ${view.majority.toFixed(3)}`,
          );
        }
      }
      expect(problems).toEqual([]);
    });

    it('lets no categorical field separate a multi-class label on its own', () => {
      const rows = records.map((record) => ({ ...record, ...spec.derive(record) }));
      const problems: string[] = [];
      for (const column of manifest.labelColumns) {
        const classes = spec.values[column] ?? [];
        if (classes.length <= 2) continue;
        const biggest = Math.max(...classes.map((value) => countOf(column, value))) / rows.length;
        for (const feature of categorical) {
          const accuracy = majorityVoteAccuracy(rows, feature, column);
          if (accuracy > biggest + MULTICLASS_MARGIN) {
            problems.push(
              `${column}: ${feature} ${accuracy.toFixed(3)} vs biggest class ${biggest.toFixed(3)}`,
            );
          }
        }
      }
      expect(problems).toEqual([]);
    });
  });
});
