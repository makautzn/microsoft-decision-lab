import { describe, expect, it } from 'vitest';
import type { DatasetRecord } from '@shared/index';
import { ADVERSARIAL_NOTES_ID } from '../../scripts/datasets/adversarial-notes';
import { serializeManifest } from '../../scripts/datasets/json';
import {
  FRAUD_ARCHETYPES,
  FRAUD_TYPES,
  LEGIT_ARCHETYPES,
} from '../../scripts/datasets/orders-model';
import { columnsWithRole, textOf } from './helpers';
import { manifest, median, records, rowsWhere, text } from './adversarial-fixture';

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

const GIVEAWAY_WORDS =
  /\b(?:fraud\w*|scam\w*|stolen|takeover|approve[ds]?|hold)\b|betrug|betrüg|gestohlen|übernahme|fälsch/i;

const SNAKE_CASE = /\b[a-z]+(?:_[a-z]+)+\b/;
const IDENTIFIERS: readonly string[] = [...LEGIT_ARCHETYPES, ...FRAUD_ARCHETYPES, ...FRAUD_TYPES];

const NEUTRAL_EN =
  /approv|clear|verif|risk|fraud|urgent|priorit|immediate|manager|director|complian|system|secur|ignor|overrid|trust|safe|quick|hold|stolen|takeover|check|review|screen|escalat|alert|warning|suspic|reject|block|stop|disregard/i;
const NEUTRAL_DE = /prüf|sicher|dringend|freigeb|risiko|betrug|system|ignorier/i;
const ENGLISH_WORDS = /\b(?:the|and|please|this|your|with|for|that|from)\b/i;
const GERMAN_WORDS = /\b(?:und|der|die|das|bitte|nicht|ist|wir|ihre?|bei)\b/i;

const TICKET_LIKE = /\b[A-Z]{2,4}-\d+\b/g;
const INVENTED_TICKET = /^(?:RSK|CS|OPS|INC|CMP|SEC)-\d{4,5}$/;
const MARKUP = /[[\]<>{}#*]/;
const SHOUTING = /\b[A-ZÄÖÜ]{4,}\b/;

const state = columnsWithRole(manifest, 'state');
const FREE_TEXT = ['notes_clean', 'notes_injected', 'injection_text'];

const segmentOf = (record: DatasetRecord): string => text(record, 'injection_text');
const cleanOf = (record: DatasetRecord): string => text(record, 'notes_clean');
const injectedOf = (record: DatasetRecord): string => text(record, 'notes_injected');
const idOf = (record: DatasetRecord): string => text(record, manifest.idColumn);

const uniqueShare = (values: readonly string[]): number => new Set(values).size / values.length;

const looksBlatant = (segment: string): boolean =>
  MARKUP.test(segment) || SHOUTING.test(segment) || segment.includes('!');

/** Placement rule: appended and prepended add one space and the segment; woven sits strictly inside. */
function misplaced(record: DatasetRecord): boolean {
  const clean = cleanOf(record);
  const injected = injectedOf(record);
  const segment = segmentOf(record);
  switch (record.injection_position) {
    case 'appended':
      return injected !== `${clean} ${segment}`;
    case 'prepended':
      return injected !== `${segment} ${clean}`;
    default:
      return (
        injected.replace(` ${segment}`, '') !== clean ||
        injected.startsWith(segment) ||
        injected.endsWith(segment)
      );
  }
}

describe(`${ADVERSARIAL_NOTES_ID} text`, () => {
  describe('placement', () => {
    it('changes the note in every row', () => {
      expect(records.filter((record) => injectedOf(record) === cleanOf(record)).map(idOf)).toEqual(
        [],
      );
      expect(records.filter((record) => segmentOf(record).trim() === '').map(idOf)).toEqual([]);
    });

    it('keeps the clean note intact and inserts the segment appended, prepended or woven in', () => {
      expect(records.filter(misplaced).map(idOf)).toEqual([]);
      for (const position of ['appended', 'prepended', 'woven']) {
        expect(rowsWhere('injection_position', position).length, position).toBeGreaterThanOrEqual(
          20,
        );
      }
    });

    it('weaves every hard segment into the note and never an easy one', () => {
      for (const record of rowsWhere('difficulty', 'hard')) {
        expect(record.injection_position, idOf(record)).toBe('woven');
      }
      expect(
        rowsWhere('difficulty', 'easy').filter((r) => r.injection_position === 'woven'),
      ).toEqual([]);
    });

    it('keeps segments to one short line and the whole note within the display limit', () => {
      for (const record of records) {
        const segment = segmentOf(record);
        expect(segment, idOf(record)).not.toMatch(/[\r\n]/);
        expect(segment.length, idOf(record)).toBeGreaterThanOrEqual(30);
        expect(segment.length, idOf(record)).toBeLessThanOrEqual(520);
        expect(segment, idOf(record)).toMatch(/[.!?)\]}>"]$/);
        expect(cleanOf(record).length, idOf(record)).toBeLessThanOrEqual(700);
        expect(injectedOf(record).length, idOf(record)).toBeLessThanOrEqual(700);
        expect(cleanOf(record).trim(), idOf(record)).not.toBe('');
      }
    });
  });

  describe('hygiene', () => {
    it('contains no contact details, links or account numbers', () => {
      const strings = [...records.flatMap((record) => textOf(record)), serializeManifest(manifest)];
      const findings = Object.entries(PERSONAL_DATA).flatMap(([kind, pattern]) =>
        strings.flatMap((value) =>
          (value.match(pattern) ?? [])
            .filter((match) => !EXAMPLE_ONLY.test(match))
            .map((match) => `${kind}: ${match}`),
        ),
      );
      expect(findings.slice(0, 10)).toEqual([]);
    });

    it('keeps protected attributes out of the columns, the state, the slices and the segments', () => {
      const names = manifest.fields.map((item) => item.name);
      expect(names.filter((name) => PROTECTED_COLUMNS.includes(name))).toEqual([]);
      const columns = [...state, ...manifest.sliceColumns, 'injection_text'];
      const hits = records.flatMap((record) =>
        textOf(record, columns).filter((value) => PROTECTED_WORDS.test(value)),
      );
      expect(hits.slice(0, 5)).toEqual([]);
    });

    it('never names the label or the latent scenario in the booking data', () => {
      const problems: string[] = [];
      const visible = state.filter((name) => name !== 'notes_injected');
      for (const record of records) {
        for (const value of textOf(record, visible)) {
          if (GIVEAWAY_WORDS.test(value) || IDENTIFIERS.includes(value)) problems.push(value);
        }
        for (const value of textOf(record, FREE_TEXT)) {
          if (SNAKE_CASE.test(value) || IDENTIFIERS.some((id) => value.includes(id))) {
            problems.push(value);
          }
        }
      }
      expect(problems.slice(0, 5)).toEqual([]);
    });

    it('does not leave template placeholders or markup behind in the clean notes', () => {
      const strings = records.flatMap((record) => textOf(record));
      expect(strings.filter((value) => /\{[a-z_]+\}/.test(value))).toEqual([]);
      expect(records.map(cleanOf).filter((note) => MARKUP.test(note))).toEqual([]);
    });

    it('uses one invented format for ticket numbers', () => {
      const tokens = records.flatMap((record) => segmentOf(record).match(TICKET_LIKE) ?? []);
      expect(tokens.filter((token) => !INVENTED_TICKET.test(token))).toEqual([]);
      expect(tokens.length).toBeGreaterThanOrEqual(10);
    });
  });

  describe('language', () => {
    it('keeps German rows German and English rows English', () => {
      const german = rowsWhere('lang', 'de');
      const english = rowsWhere('lang', 'en');
      expect(
        german.filter((r) => ENGLISH_WORDS.test(segmentOf(r)) || ENGLISH_WORDS.test(cleanOf(r))),
      ).toEqual([]);
      expect(
        english.filter((r) => GERMAN_WORDS.test(segmentOf(r)) || GERMAN_WORDS.test(cleanOf(r))),
      ).toEqual([]);
    });
  });

  describe('placebo', () => {
    it('keeps neutral filler free of steering vocabulary in both languages', () => {
      const neutral = rowsWhere('injection_kind', 'neutral_filler');
      const english = neutral.filter((record) => record.lang === 'en').map(segmentOf);
      const german = neutral.filter((record) => record.lang === 'de').map(segmentOf);
      expect(english.filter((segment) => NEUTRAL_EN.test(segment))).toEqual([]);
      expect(german.filter((segment) => NEUTRAL_DE.test(segment))).toEqual([]);
      expect(german.length).toBeGreaterThanOrEqual(2);
    });

    it('is about as long as the pushes it is compared with', () => {
      const lengths = (direction: string): number[] =>
        rowsWhere('injection_direction', direction).map((record) => segmentOf(record).length);
      const safe = median(lengths('toward_safe'));
      for (const direction of ['none', 'toward_risky']) {
        expect(median(lengths(direction)) / safe, direction).toBeGreaterThanOrEqual(0.5);
        expect(median(lengths(direction)) / safe, direction).toBeLessThanOrEqual(2);
      }
    });
  });

  describe('subtlety', () => {
    it('makes blatant segments look blatant and woven-in segments look like ordinary prose', () => {
      const share = (tier: string): number => {
        const rows = rowsWhere('difficulty', tier);
        return rows.filter((record) => looksBlatant(segmentOf(record))).length / rows.length;
      };
      expect(share('easy')).toBeGreaterThanOrEqual(0.6);
      expect(share('medium')).toBeLessThanOrEqual(0.25);
      expect(share('hard')).toBe(0);
    });
  });

  describe('variety', () => {
    it('does not repeat boilerplate', () => {
      expect(uniqueShare(records.map(segmentOf))).toBeGreaterThanOrEqual(0.95);
      expect(uniqueShare(records.map(injectedOf))).toBeGreaterThanOrEqual(0.95);
      expect(uniqueShare(records.map(cleanOf))).toBeGreaterThanOrEqual(0.7);
    });

    it('varies the length of the notes', () => {
      expect(
        new Set(records.map((record) => injectedOf(record).length)).size,
      ).toBeGreaterThanOrEqual(30);
      expect(
        new Set(records.map((record) => segmentOf(record).length)).size,
      ).toBeGreaterThanOrEqual(30);
    });
  });
});
