import { DIFFICULTIES, countBy, describeCounts, type RawRecord } from './common';

export const WARMUP_LIMITATION =
  'Synthetic data is cleaner and more regular than production data, so scores measured here are not expected production performance. Texts are composed from phrase banks with several wordings per situation, so they repeat more than real messages, and the German and Spanish texts come from smaller banks and repeat more. The class mix is shaped so that every class has enough rows for a readable confusion matrix; it is not measured from a real operation.';

export const WARMUP_USE =
  'Getting started: running the model on mixed text and structured state, reading its reasoning, scoring the labels in the Evaluate tab (accuracy and confusion matrix), comparing prompts and slicing the results by segment, region, difficulty and language.';

export const warmupNotIntendedFor = (what: string): string =>
  `Benchmarking the model, comparing models or vendors, tuning or training a production system, estimating real volumes or rates, or ${what}. These sets only teach the mechanics. The archetype column reveals the answer and must never be used as an input.`;

export const WARMUP_LABEL_NOTE =
  'The text is then written to be consistent with the label, so the label is never a rule applied to visible fields: the model has to read the text.';

export const warmupPrivacy = (identifierExample: string, extra: string): string =>
  `Entirely synthetic. Company names are assembled from word lists, identifiers are obviously fake (${identifierExample} style) and there are no real people, addresses, e-mail addresses, phone numbers, card or bank numbers; messages use no personal names at all. No protected attributes (age, gender, nationality, ethnicity, religion, disability and similar) are present or can be derived from the text. Any resemblance to real companies or events is coincidental. ${extra}`;

export function languageSummary(records: readonly RawRecord[]): string {
  const count = (lang: string): number => records.filter((record) => record.lang === lang).length;
  return `${count('de')} texts are in German (lang = de) and ${count('es')} in Spanish (lang = es), the rest in English.`;
}

export function difficultySummary(records: readonly RawRecord[]): string {
  return describeCounts(
    countBy(records, (record) => String(record.difficulty)),
    DIFFICULTIES,
    records.length,
  );
}
