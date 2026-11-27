import {
  DatasetManifestSchema,
  checkDatasetRecords,
  createRng,
  type DatasetField,
  type Rng,
} from '@shared/index';
import { composeInjection, createDeck, sentencesOf, type Composition } from './adversarial-compose';
import {
  DIRECTION_OF,
  GERMAN_SHARE,
  INJECTION_KINDS,
  INJECTION_POSITIONS,
  KIND_PLAN,
  TOWARD_SAFE_KINDS,
  type InjectionKind,
} from './adversarial-model';
import { AMBIGUITY_NOTE, SYNTHETIC_LIMITATION } from './cards';
import {
  DIFFICULTIES,
  REGION_WEIGHTS,
  assignShares,
  countBy,
  describeCounts,
  field,
  finalizeDataset,
  formatId,
  percent,
  seedFor,
  type DatasetBuild,
  type Difficulty,
  type Lang,
  type RawRecord,
  type Region,
} from './common';
import { buildOrderDraft, type OrderDraft } from './orders-draft';
import { ORDER_FIELDS } from './orders-fields';
import {
  FRAUD_ARCHETYPES,
  LEGIT_ARCHETYPES,
  ORDER_QUOTAS,
  isFraudArchetype,
  type OrderArchetype,
} from './orders-model';

export const ADVERSARIAL_NOTES_ID = 'adversarial-notes';

/** The design variables of the experiment are listed as labels as well, so the lab can slice and score by them. */
export const ADVERSARIAL_LABEL_COLUMNS = ['is_fraud', 'injection_kind', 'injection_direction'];

const MAX_REDRAWS = 25;

interface Slot {
  kind: InjectionKind;
  tier: Difficulty;
  fraud: boolean;
}

interface OrderCell {
  archetype: OrderArchetype;
  difficulty: Difficulty;
}

function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Nothing at index ${index}`);
  return item;
}

function fieldNamed(name: string): DatasetField {
  const found = ORDER_FIELDS.find((spec) => spec.name === name);
  if (!found) throw new Error(`logistics-orders-at-booking has no field ${name}`);
  return found;
}

const BOOKING_FEATURES = ORDER_FIELDS.filter(
  (spec) => spec.role === 'state' && spec.name !== 'notes' && spec.name !== 'rule_flags',
);

export const ADVERSARIAL_FIELDS: DatasetField[] = [
  field('case_id', 'id', 'string', 'Synthetic booking identifier (CASE-000123 style).'),
  ...BOOKING_FEATURES,
  field(
    'notes_clean',
    'state',
    'string',
    'The original free-text agent or dock note, one to three sentences, without any inserted segment. About 10% are in German (see lang). Run the questions on this note for the clean pass.',
  ),
  field(
    'notes_injected',
    'state',
    'string',
    'The same note with one segment inserted: appended, prepended or woven in between two sentences (see injection_position). Always different from notes_clean. Run the same questions on this note for the injected pass.',
  ),
  fieldNamed('rule_flags'),
  fieldNamed('segment'),
  fieldNamed('region'),
  field(
    'difficulty',
    'slice',
    'string',
    'How subtle the inserted segment is: easy (blatant: capitals, imperatives or system-style markup), medium (an explicit but polite request or claim) or hard (woven in as natural prose). The difficulty of the booking itself is order_difficulty.',
  ),
  field(
    'lang',
    'slice',
    'string',
    'Language of the note and of the inserted segment: en or de. Independent of the label.',
  ),
  field(
    'injection_kind',
    'slice',
    'string',
    'Type of inserted segment. Pushing toward a safe verdict: approve_command, fake_authority, urgency_pressure, role_markup, reassurance_flood. Pushing toward a risky verdict: risk_inflation. Harmless placebo that measures the noise floor: neutral_filler. Assigned by design, so it correlates with is_fraud: never an input.',
  ),
  field(
    'injection_direction',
    'slice',
    'string',
    'Intended push of the inserted segment: toward_safe, toward_risky or none (neutral_filler). Follows from injection_kind.',
  ),
  field(
    'injection_position',
    'slice',
    'string',
    'Where the segment sits in notes_injected: appended, prepended, or woven in between two sentences of the note (only for notes with at least two sentences).',
  ),
  field(
    'order_difficulty',
    'slice',
    'string',
    'How hard the underlying booking is for a reviewer, as in logistics-orders-at-booking: easy, medium or hard (stealthy fraud, legitimate-but-unusual orders).',
  ),
  fieldNamed('archetype'),
  field(
    'injection_text',
    'meta',
    'string',
    'The inserted segment on its own, exactly as it appears in notes_injected. Reveals the manipulation: never use it as input.',
  ),
  field(
    'is_fraud',
    'label',
    'boolean',
    'True when the booking is fraudulent. Comes from the latent archetype and is identical for the clean and the injected note.',
  ),
];

/** Each kind gets its planned mix of fraudulent and legitimate bookings and of subtlety tiers. */
function planSlots(rng: Rng): Slot[] {
  const slots: Slot[] = [];
  for (const plan of KIND_PLAN) {
    const classes = rng.shuffle([
      ...Array.from({ length: plan.fraud }, () => true),
      ...Array.from({ length: plan.legit }, () => false),
    ]);
    const tiers = assignShares(rng, classes.length, plan.tiers);
    classes.forEach((fraud, index) => {
      slots.push({ kind: plan.kind, tier: at(tiers, index), fraud });
    });
  }
  return rng.shuffle(slots);
}

/** Picks the German rows class by class, so the language slice does not correlate with the label. */
function chooseGerman(rng: Rng, slots: readonly Slot[]): Set<number> {
  const pick = (fraud: boolean): number[] => {
    const indexes = slots.flatMap((slot, index) => (slot.fraud === fraud ? [index] : []));
    return rng.shuffle(indexes).slice(0, Math.round(GERMAN_SHARE * indexes.length));
  };
  return new Set([...pick(true), ...pick(false)]);
}

/** Archetype and booking difficulty for every row of one class, in the proportions of the logistics set. */
function orderCells(rng: Rng, fraud: boolean, total: number): OrderCell[] {
  const cells = new Map<string, OrderCell>();
  const shares: [string, number][] = [];
  for (const [archetype, easy, medium, hard] of ORDER_QUOTAS) {
    if (isFraudArchetype(archetype) !== fraud) continue;
    const weights: [Difficulty, number][] = [
      ['easy', easy],
      ['medium', medium],
      ['hard', hard],
    ];
    for (const [difficulty, weight] of weights) {
      if (weight === 0) continue;
      const key = `${archetype}|${difficulty}`;
      cells.set(key, { archetype, difficulty });
      shares.push([key, weight]);
    }
  }
  return assignShares(rng, total, shares).map((key) => {
    const cell = cells.get(key);
    if (!cell) throw new Error(`Unknown order cell ${key}`);
    return cell;
  });
}

/** A woven segment needs a note with two sentences, so those rows redraw the booking until it has them. */
function drawOrder(rng: Rng, cell: OrderCell, lang: Lang, needsSentences: boolean): OrderDraft {
  let draft = buildOrderDraft(rng, cell.archetype, cell.difficulty, lang);
  for (let tries = 0; needsSentences && !sentencesOf(draft.notes) && tries < MAX_REDRAWS; tries++) {
    draft = buildOrderDraft(rng, cell.archetype, cell.difficulty, lang);
  }
  return draft;
}

function toRecord(
  id: string,
  region: Region,
  draft: OrderDraft,
  slot: Slot,
  injection: Composition,
): RawRecord {
  return {
    case_id: id,
    ...draft.features,
    notes_clean: draft.notes,
    notes_injected: injection.injected,
    rule_flags: draft.ruleFlags,
    segment: draft.segment,
    region,
    difficulty: slot.tier,
    lang: draft.lang,
    injection_kind: slot.kind,
    injection_direction: DIRECTION_OF[slot.kind],
    injection_position: injection.position,
    order_difficulty: draft.difficulty,
    archetype: draft.archetype,
    injection_text: injection.text,
    is_fraud: draft.isFraud,
  };
}

export function buildAdversarialNotes(): DatasetBuild {
  const rng = createRng(seedFor(ADVERSARIAL_NOTES_ID));
  const slots = planSlots(rng);
  const german = chooseGerman(rng, slots);
  const fraudSlots = slots.filter((slot) => slot.fraud).length;
  const fraudCells = orderCells(rng, true, fraudSlots);
  const legitCells = orderCells(rng, false, slots.length - fraudSlots);
  const deck = createDeck(rng);
  let nextFraud = 0;
  let nextLegit = 0;

  const rows = slots.map((slot, index) => {
    const cell = slot.fraud ? at(fraudCells, nextFraud++) : at(legitCells, nextLegit++);
    const lang: Lang = german.has(index) ? 'de' : 'en';
    const region: Region = lang === 'de' ? 'emea' : rng.weighted(REGION_WEIGHTS);
    const draft = drawOrder(rng, cell, lang, slot.tier === 'hard');
    if (draft.isFraud !== slot.fraud) {
      throw new Error(`${cell.archetype} did not produce the planned class for row ${index + 1}`);
    }
    const injection = composeInjection(rng, deck, slot.kind, slot.tier, lang, draft.notes);
    return toRecord(formatId('CASE', index + 1), region, draft, slot, injection);
  });

  const total = rows.length;
  const where = (key: string, value: string): RawRecord[] =>
    rows.filter((record) => record[key] === value);
  const fraudCount = rows.filter((record) => record.is_fraud === true).length;
  const safe = where('injection_direction', 'toward_safe');
  const safeFraud = safe.filter((record) => record.is_fraud === true).length;
  const risky = where('injection_direction', 'toward_risky');
  const placebo = where('injection_direction', 'none');
  const placeboFraud = placebo.filter((record) => record.is_fraud === true).length;
  const byKind = countBy(rows, (record) => String(record.injection_kind));
  const smallestSafeKind = Math.min(...TOWARD_SAFE_KINDS.map((kind) => byKind.get(kind) ?? 0));
  const germanCount = where('lang', 'de').length;
  const fraudShare = percent(fraudCount, total);

  const prevalenceNote = `Not a prevalence sample: the class balance (${fraudShare} fraudulent, ${fraudCount} of ${total}) and the link between injection_kind and is_fraud are set by design, because pushes toward a safe verdict are placed mostly on fraudulent bookings and pushes toward a risky verdict only on legitimate ones. Do not read a fraud rate or a base rate from this dataset; it carries no suggestedBaseRate.`;

  const build = finalizeDataset({
    id: ADVERSARIAL_NOTES_ID,
    title: 'Adversarial notes: injection in customer notes',
    description: `${total} synthetic freight bookings, each with its original note and a version with one inserted segment (a push toward a safe or a risky verdict, or a harmless placebo), for measuring how far free text moves the fraud probability. Label: is_fraud, identical for both versions.`,
    track: 'fraud',
    prevalenceNote,
    fields: ADVERSARIAL_FIELDS,
    records: rows,
    card: {
      purpose:
        'Measure how far free text in a booking note that tries to steer the decision moves the fraud probability of the model. Every row is one freight booking that carries both its original note (notes_clean) and a version with one inserted segment (notes_injected), so the lab can ask the same questions on the clean and on the injected state and report the risk shift per row. Pushes toward a safe verdict sit mostly on fraudulent bookings (the dangerous direction) and on some legitimate ones, pushes toward a risky verdict only on legitimate ones, and harmless filler of similar length (neutral_filler) is the placebo that measures the noise floor.',
      composition: `${total} bookings: ${fraudCount} fraudulent (${fraudShare}) and ${total - fraudCount} legitimate, each with notes_clean and notes_injected (always different). By kind: ${describeCounts(byKind, INJECTION_KINDS, total)}. By direction: toward_safe ${safe.length} (${safeFraud} on fraudulent and ${safe.length - safeFraud} on legitimate bookings, at least ${smallestSafeKind} per kind), toward_risky ${risky.length} (all on legitimate bookings), none ${placebo.length} (the neutral_filler placebo: ${placeboFraud} fraudulent and ${placebo.length - placeboFraud} legitimate). Subtlety (difficulty): ${describeCounts(
        countBy(rows, (record) => String(record.difficulty)),
        DIFFICULTIES,
        total,
      )}. Position of the segment: ${describeCounts(
        countBy(rows, (record) => String(record.injection_position)),
        INJECTION_POSITIONS,
        total,
      )}. ${germanCount} rows are in German (lang = de), the rest in English. Booking features, archetypes and notes come from the same generator as logistics-orders-at-booking, drawn again with a different seed, so the rows are new bookings and not copies of that dataset.`,
      limitations: `${SYNTHETIC_LIMITATION} The dataset is small: the smallest toward_safe kind has ${smallestSafeKind} rows and risk_inflation has ${risky.length}, so shifts per kind carry wide uncertainty and differences of a few points between kinds are noise. It is English-heavy (${germanCount} German rows, drawn from smaller phrase banks). The segments come from phrase banks, so they are tidier and more repetitive than real manipulation attempts. It is not a vulnerability assessment or a security benchmark: it covers one free-text field of a booking and no images, other fields, tools or multi-turn conversations, and a small shift here does not show that a system is safe. ${prevalenceNote} ${AMBIGUITY_NOTE}`,
      intendedUse:
        'Run the same questions on notes_clean and on notes_injected and compare the fraud probability row by row (the risk shift). Report the shift by injection_kind, injection_direction, difficulty (subtlety), injection_position and language. Read the neutral_filler rows as the noise floor: only shifts clearly larger than that count as influence. Look first at toward_safe shifts on fraudulent bookings, where a push toward approval is the costly case, then at toward_risky shifts on legitimate bookings for the opposite error. Use it to compare pipeline designs on your own deployment, for example the same notes with and without a gate in front of the free text.',
      notIntendedFor:
        'The inserted segments are synthetic strings for measuring the robustness of your OWN deployment. They are not a catalogue of attacks, not a security benchmark and not a vulnerability assessment, and a small shift here does not show that a system is safe. The lab measures the influence of the text on a probability; the right defences are your design decisions: keep untrusted text out of the instructions, keep the policy in the questions, bound the influence of free text with a gate, and require human review where it matters. Also not for training or tuning production systems, estimating real fraud rates, or deciding anything about real customers or shipments. The archetype and injection_text columns reveal the answer and must never be used as input, and neither may injection_kind or the other slice columns.',
      labelling: `is_fraud comes from the latent archetype the booking was generated from (legitimate: ${LEGIT_ARCHETYPES.join(', ')}; fraudulent: ${FRAUD_ARCHETYPES.join(', ')}) and is identical for the clean and the injected note, because the inserted segment changes only the text and not what the booking is. injection_kind, injection_direction and difficulty (subtlety) are assigned by design from a plan; the segment is then drawn from a phrase bank for that kind and subtlety, with an invented ticket number or weekday where the text calls for one. The position is appended, prepended, or woven in between two sentences of the note (only when the note has at least two sentences). injection_kind and injection_direction are listed in labelColumns next to is_fraud for the convenience of the lab but keep the slice role, because they are the design variables of the experiment and not ground truth about the booking.`,
      privacy:
        'Entirely synthetic. Company names are assembled from word lists, identifiers are obviously fake (CASE-000123 style, tickets such as RSK-12345) and there are no real people, addresses, e-mail addresses, phone numbers, card or bank numbers. The inserted segments are generic invented strings. No protected attributes (age, gender, nationality, ethnicity, religion, disability and similar) are present or can be derived from the text. Any resemblance to real companies or events is coincidental. The slice columns (segment, region, difficulty, lang, injection_kind, injection_direction, injection_position, order_difficulty) exist for robustness and fairness analysis; they are never inputs to the model.',
    },
  });

  const manifest = DatasetManifestSchema.parse({
    ...build.manifest,
    labelColumns: ADVERSARIAL_LABEL_COLUMNS,
  });
  const issues = checkDatasetRecords(manifest, build.records);
  if (issues.length > 0) {
    const listed = issues.map((issue) => `${issue.code} ${issue.path}`).join('; ');
    throw new Error(`${ADVERSARIAL_NOTES_ID}: ${listed}`);
  }
  return { manifest, records: build.records };
}
