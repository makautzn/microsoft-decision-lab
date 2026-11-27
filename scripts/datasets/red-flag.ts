import { createRng } from '@shared/index';
import {
  AMBIGUITY_NOTE,
  LEGACY_SCORE_NOTE,
  PRIVACY_SYNTHETIC,
  SLICE_NOTE,
  SYNTHETIC_LIMITATION,
  enrichmentNote,
} from './cards';
import {
  REGION_WEIGHTS,
  finalizeDataset,
  formatId,
  percent,
  planRecords,
  seedFor,
  type DatasetBuild,
  type RawRecord,
} from './common';
import { drawFlagCase, type FlagCase } from './flags-draft';
import { FLAG_FIELDS } from './flags-fields';
import {
  FLAG_QUOTAS,
  FRAUD_FLAG_ARCHETYPES,
  LEGIT_FLAG_ARCHETYPES,
  RED_FLAGS,
} from './flags-model';
import { flagsLegacyScore } from './flags-score';
import { writeCaseSummary } from './flags-text';

export const RED_FLAG_ID = 'red-flag-multilabel';

const REALISTIC_FRAUD_RATE = 0.01;

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

export function buildRedFlag(): DatasetBuild {
  const rng = createRng(seedFor(RED_FLAG_ID));
  const plan = planRecords(rng, FLAG_QUOTAS);
  const cases: FlagCase[] = [];
  const records: RawRecord[] = plan.map((entry, index) => {
    const flagCase = drawFlagCase(rng, entry.archetype, entry.difficulty);
    cases.push(flagCase);
    return {
      case_id: formatId('CASE', index + 1),
      case_summary: writeCaseSummary(rng, flagCase),
      account_age_days: flagCase.ageDays,
      service_level: flagCase.serviceLevel,
      goods_category: flagCase.goods.id,
      declared_value_usd: flagCase.valueUsd,
      routing_stops: flagCase.routingStops,
      payment_method: flagCase.paymentMethod,
      billing_shipping_match: flagCase.addressMatch,
      segment: flagCase.segment,
      region: rng.weighted(REGION_WEIGHTS),
      difficulty: entry.difficulty,
      lang: 'en',
      legacy_score: flagsLegacyScore(rng, flagCase),
      archetype: entry.archetype,
      flags_present: flagCase.flags,
      is_fraud: flagCase.fraud,
    };
  });

  const total = cases.length;
  const fraud = cases.filter((flagCase) => flagCase.fraud);
  const hard = (isFraud: boolean): FlagCase[] =>
    cases.filter((flagCase) => flagCase.difficulty === 'hard' && flagCase.fraud === isFraud);
  const hardFraudQuiet = hard(true).filter((flagCase) => flagCase.flags.length <= 1).length;
  const byFlagCount = [0, 1, 2, 3]
    .map((count) => {
      const group = cases.filter((flagCase) => flagCase.flags.length === count);
      const positives = group.filter((flagCase) => flagCase.fraud).length;
      return `${plural(count, 'flag')}: ${group.length} cases, ${percent(positives, group.length)} fraud`;
    })
    .join('; ');
  const byFlag = RED_FLAGS.map((flag) => {
    const legit = cases.filter((flagCase) => !flagCase.fraud && flagCase.flags.includes(flag));
    const fraudulent = fraud.filter((flagCase) => flagCase.flags.includes(flag));
    return `${flag} ${legit.length} legitimate and ${fraudulent.length} fraud`;
  }).join('; ');
  const prevalenceNote = enrichmentNote(fraud.length, total, REALISTIC_FRAUD_RATE);

  return finalizeDataset({
    id: RED_FLAG_ID,
    title: 'Red-flag detection (multi-label)',
    description: `${total} synthetic freight booking cases for multi-label red-flag detection. Labels: flags_present (any of new_account, address_mismatch, urgent_pressure, third_party_pickup, payment_inconsistency, unusual_routing; possibly none) and is_fraud, which goes with the number of flags but is not determined by it.`,
    track: 'fraud',
    prevalenceNote,
    suggestedBaseRate: REALISTIC_FRAUD_RATE,
    fields: FLAG_FIELDS,
    records,
    card: {
      purpose:
        'Test whether a decision model can read an analyst-style case summary and the booking fields and say which of six classic red flags the case actually shows, with a probability per flag, and separately whether the case is fraud. A fraud team can use it to check that flags are recognised one by one, that the model does not simply count them, and that an explained, verified case is not mistaken for fraud.',
      composition: `${total} synthetic booking cases: ${fraud.length} fraud (${percent(fraud.length, total)}) and ${total - fraud.length} legitimate. Red flags per case and share of fraud: ${byFlagCount}. Flag frequency: ${byFlag}. ${hard(true).length} of the fraud and ${hard(false).length} of the legitimate cases are hard: ${hardFraudQuiet} of the hard fraud cases show at most one flag and many add assurances that cannot be checked; hard legitimate cases show one to three flags that are explained by verifying context such as a call-back, a registry match or a contract on file. Each row has one English summary and seven structured fields.`,
      limitations: `${SYNTHETIC_LIMITATION} ${prevalenceNote} The lang slice is constant (en) here. The flags are defined by the generator, not by a real policy. Every flag a case has is stated in its summary, so reading the flags off the text is easier here than on real, terser notes; the summary also reassures about absent flags and sometimes adds verifying or uncheckable context. The structured fields are noisy proxies for the flags: a minority of cases without a flag still show a mismatching address, an extra stop or an account up to three months old, a few flagged cases do not, and third_party_pickup has no structured field at all. ${AMBIGUITY_NOTE}`,
      intendedUse:
        'Multilabel evaluation of flag detection (per-flag probabilities and set-level metrics), binary is_fraud evaluation, checking whether the model weighs flags in context instead of counting them, comparison with the simulated legacy_score, and slicing by segment, region and difficulty.',
      notIntendedFor:
        'Training or tuning production screening, estimating real fraud rates or losses, setting alert thresholds without re-weighting to a realistic base rate, or deciding any real shipment. The archetype column reveals the answer and must never be used as an input.',
      labelling: `Every case starts from a latent scenario (legitimate: ${LEGIT_FLAG_ARCHETYPES.join(', ')}; fraud: ${FRAUD_FLAG_ARCHETYPES.join(', ')}) that fixes how many red flags the case carries (0 to 3). The flags are drawn at random, with payment, address and new-account flags more typical of fraud and pickup and urgency flags more typical of honest customers. The summary, the structured fields and the reassuring or uncheckable context are then generated from the flags with noise. flags_present is that latent list; is_fraud follows the scenario, so it correlates with the flag count but is not a rule on it. Meanings: new_account is an account opened within about the last month (borderline accounts up to two months old exist); address_mismatch is delivery to an address that is new to the account or differs from the billing address (billing_shipping_match is only a noisy proxy); urgent_pressure is a requester pressing for rush release or to skip checks (service_level is a noisy proxy); third_party_pickup is collection by someone other than the account holder or a registered contact; payment_inconsistency is a payer, card or bank account that does not match the account (payment_method is a noisy proxy); unusual_routing is more stops or a more roundabout route than the lane needs (routing_stops is a noisy proxy). ${LEGACY_SCORE_NOTE} In this set the engine reads only the structured fields and cannot read the summary, so it is better than chance on easy cases and worse than chance on the hard slice, where quiet fraud scores below legitimate customers who trip several rules.`,
      privacy: `${PRIVACY_SYNTHETIC} ${SLICE_NOTE}`,
    },
  });
}
