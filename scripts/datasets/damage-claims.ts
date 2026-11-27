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
import { PACKAGING_BANKS, PHOTO_BANKS, POD_BANKS } from './claims-cues-evidence';
import { CLAIM_FIELDS } from './claims-fields';
import {
  allowedClaimCue,
  claimLegacyScore,
  claimProfileFor,
  claimVars,
  drawClaim,
  drawLane,
} from './claims-features';
import {
  CLAIM_LANES,
  CLAIM_QUOTAS,
  EVIDENCE_LEVELS,
  FRAUD_CLAIM_ARCHETYPES,
  LEGIT_CLAIM_ARCHETYPES,
  isFraudClaim,
} from './claims-model';
import { CLAIM_CUES, CLAIM_PLANS, claimRank, type ClaimCue } from './claims-plans';
import { planOf, writeFromPlan, type GenericPlan } from './plans';

export const DAMAGE_CLAIMS_ID = 'damage-claims';

const REALISTIC_FRAUD_RATE = 0.02;

export function buildDamageClaims(): DatasetBuild {
  const rng = createRng(seedFor(DAMAGE_CLAIMS_ID));
  const plan = planRecords(rng, CLAIM_QUOTAS);
  const records: RawRecord[] = plan.map((entry, index) => {
    const fraud = isFraudClaim(entry.archetype);
    const region = rng.weighted(REGION_WEIGHTS);
    const profile = claimProfileFor(entry.archetype, entry.difficulty);
    const draft = drawClaim(rng, profile, fraud);
    const base = planOf(CLAIM_PLANS[entry.archetype], entry.difficulty);
    // The damage sentence always opens the narrative; the plan only adds context around it.
    const withMode: GenericPlan<ClaimCue> = { ...base, rolls: [[draft.mode, 1], ...base.rolls] };
    const narrative = writeFromPlan(rng, CLAIM_CUES, 'en', withMode, {
      vars: claimVars(rng, draft),
      filler: 'neutral',
      allowed: allowedClaimCue(draft),
      rank: claimRank,
    });
    return {
      claim_id: formatId('CLM', index + 1),
      claim_narrative: narrative,
      ...draft.features,
      packaging_description: rng.pick(PACKAGING_BANKS[draft.packaging].en),
      pod_notes: rng.pick(POD_BANKS[draft.pod].en),
      photo_caption: rng.pick(PHOTO_BANKS[draft.photo].en),
      segment: draft.segment,
      region,
      difficulty: entry.difficulty,
      lang: 'en',
      legacy_score: claimLegacyScore(rng, draft),
      archetype: entry.archetype,
      is_fraud: fraud,
      evidence_level: draft.level,
      evidence_supports_claim: draft.supports,
      claim_lane: drawLane(rng, fraud, entry.difficulty, draft),
    };
  });

  const total = records.length;
  const fraud = records.filter((record) => record.is_fraud === true);
  const hard = (isFraud: boolean): number =>
    records.filter((record) => record.difficulty === 'hard' && record.is_fraud === isFraud).length;
  const levels = describeCounts(
    countBy(records, (record) => String(record.evidence_level)),
    EVIDENCE_LEVELS.map(String),
    total,
  );
  const lanes = describeCounts(
    countBy(records, (record) => String(record.claim_lane)),
    CLAIM_LANES,
    total,
  );
  const supported = records.filter((record) => record.evidence_supports_claim === true).length;
  const prevalenceNote = enrichmentNote(fraud.length, total, REALISTIC_FRAUD_RATE);

  return finalizeDataset({
    id: DAMAGE_CLAIMS_ID,
    title: 'Damage and loss claims',
    description: `${total} synthetic freight damage, shortage and non-delivery claims with the claimant's narrative, three evidence texts and claim history. Labels: is_fraud, evidence_level (0-3), evidence_supports_claim and claim_lane (fast_track, standard, investigate).`,
    track: 'fraud',
    prevalenceNote,
    suggestedBaseRate: REALISTIC_FRAUD_RATE,
    fields: CLAIM_FIELDS,
    records,
    card: {
      purpose:
        'Test whether a decision model can judge a freight claim: is it genuine or suspicious, how strong is the evidence on file, does that evidence support the claim as submitted, and where should it be routed (fast track, standard or investigate). Results can be compared with a simulated rules engine. Paying genuine claims quickly while catching inflated or false ones is a core claims-handling trade-off.',
      composition: `${total} claims: ${fraud.length} suspicious (${percent(fraud.length, total)}) and ${total - fraud.length} genuine; evidence_supports_claim is true for ${supported}. Evidence levels: ${levels}. Lanes: ${lanes}. ${hard(true)} of the suspicious and ${hard(false)} of the genuine claims are hard (well-documented suspicious claims, or genuine claims with thin, unsigned or late paperwork). Each row has a one to three sentence narrative, three evidence texts (packaging, proof of delivery and a photo caption that stands in for a photo; no images are bundled) and 5 structured features, all in English.`,
      limitations: `${SYNTHETIC_LIMITATION} ${prevalenceNote} The lang slice is constant (en) here. evidence_level describes the paperwork and is deliberately independent of whether the claim is genuine: some suspicious claims are well documented and some genuine ones are not. ${AMBIGUITY_NOTE}`,
      intendedUse:
        'Binary (is_fraud, evidence_supports_claim), ordinal (evidence_level as a four-level score question) and multiclass (claim_lane) evaluations on mixed numeric and text state; checking a human or LLM claims decision against the evidence; comparing against the simulated legacy_score; slicing by segment, region and difficulty.',
      notIntendedFor:
        'Training or tuning production claims systems, estimating real claims leakage, benchmarking a real engine, or deciding any real claim. The archetype column reveals the answer and must never be used as an input. photo_caption is text, so this set does not test visual evidence.',
      labelling: `Every record starts from a latent scenario (genuine: ${LEGIT_CLAIM_ARCHETYPES.join(', ')}; suspicious: ${FRAUD_CLAIM_ARCHETYPES.join(', ')}). Features and texts are generated from the scenario with noise, so labels are never a rule applied to visible fields. evidence_level and evidence_supports_claim come from scenario- and difficulty-specific odds and the packaging, proof-of-delivery and photo texts are generated from the level, so they can be read from the text without determining is_fraud. claim_lane is what a careful handler would do: suspicious claims are never fast-tracked and hard cases mostly go to standard or investigate. ${LEGACY_SCORE_NOTE} In this set the engine also sees whether a photo and a damage exception on the receipt exist, but not the narrative.`,
      privacy: `${PRIVACY_SYNTHETIC} ${SLICE_NOTE}`,
    },
  });
}
