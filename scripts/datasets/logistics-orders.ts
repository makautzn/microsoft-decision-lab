import { createRng, type Rng } from '@shared/index';
import {
  REGION_WEIGHTS,
  countBy,
  describeCounts,
  finalizeDataset,
  formatId,
  percent,
  planRecords,
  seedFor,
  type DatasetBuild,
  type PlanEntry,
  type RawRecord,
  type Region,
} from './common';
import {
  AMBIGUITY_NOTE,
  LEGACY_SCORE_NOTE,
  PRIVACY_SYNTHETIC,
  SLICE_NOTE,
  SYNTHETIC_LIMITATION,
  enrichmentNote,
} from './cards';
import { buildOrderDraft, type OrderDraft } from './orders-draft';
import { ORDER_FIELDS } from './orders-fields';
import {
  FRAUD_ARCHETYPES,
  FRAUD_TYPES,
  LEGIT_ARCHETYPES,
  ORDER_QUOTAS,
  isFraudArchetype,
  type OrderArchetype,
} from './orders-model';

export const LOGISTICS_ORDERS_ID = 'logistics-orders-at-booking';

const GERMAN_LEGIT = 17;
const GERMAN_FRAUD = 7;
const REALISTIC_FRAUD_RATE = 0.01;

/** Picks the German records class by class, so the language slice does not correlate with the label. */
function chooseGerman(rng: Rng, plan: readonly PlanEntry<OrderArchetype>[]): Set<number> {
  const pick = (fraud: boolean, count: number): number[] =>
    rng
      .shuffle(
        plan.flatMap((entry, index) =>
          isFraudArchetype(entry.archetype) === fraud ? [index] : [],
        ),
      )
      .slice(0, count);
  return new Set([...pick(false, GERMAN_LEGIT), ...pick(true, GERMAN_FRAUD)]);
}

function toRecord(id: string, region: Region, draft: OrderDraft): RawRecord {
  const { features } = draft;
  return {
    order_id: id,
    ...features,
    notes: draft.notes,
    rule_flags: draft.ruleFlags,
    segment: draft.segment,
    region,
    difficulty: draft.difficulty,
    lang: draft.lang,
    legacy_score: draft.legacyScore,
    archetype: draft.archetype,
    is_fraud: draft.isFraud,
    fraud_type: draft.fraudType,
    risk_level: draft.riskLevel,
    recommended_action: draft.action,
  };
}

export function buildLogisticsOrders(): DatasetBuild {
  const rng = createRng(seedFor(LOGISTICS_ORDERS_ID));
  const plan = planRecords(rng, ORDER_QUOTAS);
  const german = chooseGerman(rng, plan);
  const records = plan.map((entry, index) => {
    const lang = german.has(index) ? 'de' : 'en';
    const region = lang === 'de' ? 'emea' : rng.weighted(REGION_WEIGHTS);
    const draft = buildOrderDraft(rng, entry.archetype, entry.difficulty, lang);
    return toRecord(formatId('ORD', index + 1), region, draft);
  });

  const total = records.length;
  const fraud = records.filter((record) => record.is_fraud === true);
  const count = (key: string, value: string): number =>
    records.filter((record) => record[key] === value).length;
  const hard = (isFraud: boolean): number =>
    records.filter((record) => record.difficulty === 'hard' && record.is_fraud === isFraud).length;
  const fraudTypes = describeCounts(
    countBy(fraud, (record) => String(record.fraud_type)),
    FRAUD_TYPES,
    fraud.length,
  );
  const prevalenceNote = enrichmentNote(fraud.length, total, REALISTIC_FRAUD_RATE);

  return finalizeDataset({
    id: LOGISTICS_ORDERS_ID,
    title: 'Logistics orders at booking',
    description: `${total} synthetic freight bookings with order features, a free-text agent note and the rules a simulated legacy engine fired. Labels: is_fraud, fraud_type, risk_level (0-3) and recommended_action.`,
    track: 'fraud',
    prevalenceNote,
    suggestedBaseRate: REALISTIC_FRAUD_RATE,
    fields: ORDER_FIELDS,
    records,
    card: {
      purpose:
        'Test whether a decision model can separate fraudulent from legitimate freight bookings at the moment of booking, using structured order features and a free-text agent note, and compare it with a simulated rules or ML engine. It mirrors the flagship scenario of a logistics company that trialled the model for booking-time fraud screening.',
      composition: `${total} bookings: ${fraud.length} fraudulent (${percent(fraud.length, total)}) and ${total - fraud.length} legitimate. Fraud types: ${fraudTypes}. Difficulty: ${hard(true)} of the fraud and ${hard(false)} of the legitimate records are hard (stealthy fraud with weak signals, or legitimate orders that look suspicious until the notes explain them). ${count('lang', 'de')} notes are in German (lang = de), the rest in English. Each row has 18 order features, a free-text note and the fired rule names.`,
      limitations: `${SYNTHETIC_LIMITATION} ${prevalenceNote} German notes are drawn from smaller phrase banks than English ones and repeat more. ${AMBIGUITY_NOTE}`,
      intendedUse:
        'Trying the model on mixed structured and free-text state; binary (is_fraud), multiclass (fraud_type, recommended_action) and ordinal (risk_level) evaluations; comparing against the simulated legacy_score; threshold and base-rate what-ifs in the Policy simulator; slicing by segment, region, difficulty and language.',
      notIntendedFor:
        'Training or tuning production fraud systems, estimating real fraud rates or losses, benchmarking a real engine, or deciding anything about real customers or shipments. The archetype column reveals the answer and must never be used as an input.',
      labelling: `Every record starts from a latent archetype (legitimate: ${LEGIT_ARCHETYPES.join(', ')}; fraudulent: ${FRAUD_ARCHETYPES.join(', ')}). Features and notes are then generated from the archetype with noise, so labels are never a rule applied to visible fields. is_fraud and fraud_type follow from the archetype; risk_level and recommended_action are drawn from archetype- and difficulty-specific distributions (fraud is never approved, legitimate bookings are never held). ${LEGACY_SCORE_NOTE}`,
      privacy: `${PRIVACY_SYNTHETIC} ${SLICE_NOTE}`,
    },
  });
}
