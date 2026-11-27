import { createRng } from '@shared/index';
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
  type Difficulty,
  type RawRecord,
} from './common';
import {
  AMBIGUITY_NOTE,
  LEGACY_SCORE_NOTE,
  PRIVACY_SYNTHETIC,
  SLICE_NOTE,
  SYNTHETIC_LIMITATION,
  enrichmentNote,
} from './cards';
import { ADDRESS_CUES, type AddressCue } from './address-cues';
import { ADDRESS_FIELDS } from './address-fields';
import {
  addressLegacyScore,
  addressProfileFor,
  drawAddressFeatures,
  requestVars,
  type AddressFeatures,
} from './address-features';
import {
  ADDRESS_ACTIONS,
  ADDRESS_QUOTAS,
  FRAUD_ADDRESS_ARCHETYPES,
  LEGIT_ADDRESS_ARCHETYPES,
  isFraudAddress,
  type AddressAction,
} from './address-model';
import { ADDRESS_PLANS, ADDRESS_RANK } from './address-plans';
import type { Weighted } from './orders-model';
import { planOf, writeFromPlan } from './plans';

export const ADDRESS_CHANGE_ID = 'address-change-requests';

const REALISTIC_FRAUD_RATE = 0.01;

/** Legitimate requests are never held and fraud is never waved through; the middle is a judgment call. */
const ACTION_ODDS: Record<'legit' | 'fraud', Record<Difficulty, Weighted<AddressAction>>> = {
  legit: {
    easy: [
      ['allow', 94],
      ['verify', 6],
    ],
    medium: [
      ['allow', 70],
      ['verify', 30],
    ],
    hard: [
      ['allow', 15],
      ['verify', 85],
    ],
  },
  fraud: {
    easy: [
      ['hold', 90],
      ['verify', 10],
    ],
    medium: [
      ['hold', 72],
      ['verify', 28],
    ],
    hard: [
      ['hold', 25],
      ['verify', 75],
    ],
  },
};

/** A sentence is skipped when the structured fields next to it contradict it. */
function allowedCue(f: AddressFeatures): (cue: AddressCue) => boolean {
  const type = f.new_address_type;
  return (cue) => {
    switch (cue) {
      case 'reason_forwarder':
        return type === 'freight_forwarder';
      case 'reason_absent':
        return type === 'parcel_locker';
      case 'reason_gift':
        return type === 'residence' || type === 'hotel' || type === 'parcel_locker';
      case 'reason_moved':
      case 'reason_typo':
        return type === 'business_dock' || type === 'residence';
      case 'declines_verification':
        return !f.identity_verified;
      default:
        return true;
    }
  };
}

export function buildAddressChange(): DatasetBuild {
  const rng = createRng(seedFor(ADDRESS_CHANGE_ID));
  const plan = planRecords(rng, ADDRESS_QUOTAS);
  const records: RawRecord[] = plan.map((entry, index) => {
    const region = rng.weighted(REGION_WEIGHTS);
    const profile = addressProfileFor(entry.archetype, entry.difficulty);
    const { segment, features } = drawAddressFeatures(rng, profile);
    const text = writeFromPlan(
      rng,
      ADDRESS_CUES,
      'en',
      planOf(ADDRESS_PLANS[entry.archetype], entry.difficulty),
      {
        vars: requestVars(rng, features),
        filler: 'neutral',
        allowed: allowedCue(features),
        rank: (cue) => ADDRESS_RANK[cue],
      },
    );
    const isFraud = isFraudAddress(entry.archetype);
    return {
      request_id: formatId('ADR', index + 1),
      ...features,
      request_text: text,
      segment,
      region,
      difficulty: entry.difficulty,
      lang: 'en',
      legacy_score: addressLegacyScore(rng, features),
      archetype: entry.archetype,
      is_fraud: isFraud,
      recommended_action: rng.weighted(ACTION_ODDS[isFraud ? 'fraud' : 'legit'][entry.difficulty]),
    };
  });

  const total = records.length;
  const fraud = records.filter((record) => record.is_fraud === true);
  const hard = (isFraud: boolean): number =>
    records.filter((record) => record.difficulty === 'hard' && record.is_fraud === isFraud).length;
  const actions = describeCounts(
    countBy(records, (record) => String(record.recommended_action)),
    ADDRESS_ACTIONS,
    total,
  );
  const prevalenceNote = enrichmentNote(fraud.length, total, REALISTIC_FRAUD_RATE);

  return finalizeDataset({
    id: ADDRESS_CHANGE_ID,
    title: 'Address change requests',
    description: `${total} synthetic post-booking requests to change a delivery address, with request metadata and the request text. Labels: is_fraud and recommended_action (allow, verify, hold).`,
    track: 'fraud',
    prevalenceNote,
    suggestedBaseRate: REALISTIC_FRAUD_RATE,
    fields: ADDRESS_FIELDS,
    records,
    card: {
      purpose:
        'Test whether a decision model can tell a genuine change of delivery address from a diversion attempt, using request metadata and the free-text request, and compare it with a simulated rules engine. Redirecting a shipment after booking is one of the most common ways stolen goods are diverted.',
      composition: `${total} requests: ${fraud.length} fraudulent (${percent(fraud.length, total)}) and ${total - fraud.length} legitimate. Recommended actions: ${actions}. ${hard(true)} of the fraudulent and ${hard(false)} of the legitimate requests are hard (stealthy small changes, or legitimate requests such as an urgent forwarder redirect that look suspicious until the text explains them). Each row has 9 structured features and a one to three sentence request text, all in English.`,
      limitations: `${SYNTHETIC_LIMITATION} ${prevalenceNote} The lang slice is constant (en) here. ${AMBIGUITY_NOTE}`,
      intendedUse:
        'Binary (is_fraud) and multiclass (recommended_action) evaluations on mixed structured and free-text state; comparing against the simulated legacy_score; checking calibration and thresholds on a verify-first workflow; slicing by segment, region and difficulty.',
      notIntendedFor:
        'Training or tuning production fraud systems, estimating real diversion rates, benchmarking a real engine, or deciding anything about real customers or shipments. The archetype column reveals the answer and must never be used as an input.',
      labelling: `Every record starts from a latent scenario (legitimate: ${LEGIT_ADDRESS_ARCHETYPES.join(', ')}; fraudulent: ${FRAUD_ADDRESS_ARCHETYPES.join(', ')}). Features and the request text are generated from the scenario with noise, so labels are never a rule applied to visible fields. recommended_action is drawn from scenario- and difficulty-specific odds: fraud is never allowed and legitimate requests are never held, but hard cases mostly end up as verify. ${LEGACY_SCORE_NOTE}`,
      privacy: `${PRIVACY_SYNTHETIC} ${SLICE_NOTE}`,
    },
  });
}
