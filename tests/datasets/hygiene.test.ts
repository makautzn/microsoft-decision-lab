import { describe, expect, it } from 'vitest';
import { serializeManifest } from '../../scripts/datasets/json';
import { columnsWithRole, textOf } from './helpers';
import { SPECS, buildOf, identifiersOf } from './specs';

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

describe.each(SPECS)('$id', (spec) => {
  const { manifest, records } = buildOf(spec);
  const state = columnsWithRole(manifest, 'state');
  const identifiers = identifiersOf(spec);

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

  it('never names the label or the latent scenario in the state data', () => {
    const problems: string[] = [];
    for (const record of records) {
      for (const text of textOf(record, state)) {
        if (GIVEAWAY_WORDS.test(text) || identifiers.includes(text)) problems.push(text);
      }
      for (const text of textOf(record, spec.textColumns)) {
        if (SNAKE_CASE.test(text) || identifiers.some((identifier) => text.includes(identifier))) {
          problems.push(text);
        }
      }
    }
    expect(problems.slice(0, 5)).toEqual([]);
  });
});
