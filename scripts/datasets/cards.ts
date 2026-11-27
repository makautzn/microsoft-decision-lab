import { percent } from './common';

export const PRIVACY_SYNTHETIC =
  'Entirely synthetic. Company names are assembled from word lists, identifiers are obviously fake (ORD-000123 style) and there are no real people, addresses, e-mail addresses, phone numbers, card or bank numbers. No protected attributes (age, gender, nationality, ethnicity, religion, disability and similar) are present or can be derived from the text. Any resemblance to real companies or events is coincidental.';

export const SLICE_NOTE =
  'The slice columns (segment, region, difficulty, lang) exist for fairness and robustness analysis; they are never inputs to the model and are generated independently of the label.';

export const LEGACY_SCORE_NOTE =
  'The legacy_score column simulates an existing rules or ML engine: a noisy function of a few rule-like visible features. It is reasonable overall, weak on stealthy fraud and prone to false alarms on legitimate but unusual orders. It is simulated and is not the real engine of any customer; use it only as a comparison baseline.';

export const AMBIGUITY_NOTE =
  'A small number of curated borderline cases are ambiguous even to a human reviewer; they are labelled by the scenario they were generated from, not by what is visible.';

export const SYNTHETIC_LIMITATION =
  'Synthetic data is cleaner and more regular than production data, so numbers measured here are not expected production performance. Notes are built from phrase banks with several wordings per topic, so wording is more repetitive than real notes.';

export function enrichmentNote(count: number, total: number, realisticRate: number): string {
  return `Positives are enriched to ${percent(count, total)} (${count} of ${total}) so there are enough of them to measure; the realistic rate for this kind of event is closer to ${percent(realisticRate * 1000, 1000)}. Re-weight results to a realistic base rate before judging precision or alert volume.`;
}
