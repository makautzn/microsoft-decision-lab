import type { Rng } from '@shared/index';
import { rollCues, type Difficulty, type Lang } from './common';
import { ORDER_CUE_BANKS, type CuePlan, type OrderCue, type PlanSet } from './orders-cues';
import type { OrderFeatures } from './orders-features';
import { isFraudArchetype, type OrderArchetype } from './orders-model';
import { FRAUD_PLANS } from './orders-plans-fraud';
import { LEGIT_PLANS } from './orders-plans-legit';
import { composeNotes } from './text';
import { companyName, depotName, refCode, WEEKDAYS } from './vocab';

const FALLBACK: Record<Difficulty, readonly Difficulty[]> = {
  easy: ['easy', 'medium', 'hard'],
  medium: ['medium', 'easy', 'hard'],
  hard: ['hard', 'medium', 'easy'],
};

const CARD_PAYMENTS: readonly string[] = ['new_card', 'card_on_file', 'digital_wallet'];
const burst = (f: OrderFeatures): boolean => f.orders_last_24h >= 2;
const forwarder = (f: OrderFeatures): boolean => f.address_type === 'freight_forwarder';
const thirdParty = (f: OrderFeatures): boolean => f.third_party_pickup;
const contactChange = (f: OrderFeatures): boolean => f.contact_changed_recently;
const spotCarrier = (f: OrderFeatures): boolean => f.carrier_source === 'spot_carrier';
const cardPayment = (f: OrderFeatures): boolean => CARD_PAYMENTS.includes(f.payment_method);
const rushed = (f: OrderFeatures): boolean => f.pickup_window_hours <= 24;

/** A cue is only used when the structured fields beside the note do not contradict it. */
const CONSISTENT_WITH: Partial<Record<OrderCue, (features: OrderFeatures) => boolean>> = {
  velocity_seasonal: burst,
  velocity_unexplained: burst,
  new_card: (f) => f.payment_method === 'new_card',
  declined_retry: cardPayment,
  third_party_payer: cardPayment,
  contact_unverified: contactChange,
  credential_reset: contactChange,
  contact_verified: contactChange,
  third_party_unlisted: thirdParty,
  third_party_authorised: thirdParty,
  forwarder_unexplained: forwarder,
  forwarder_export: forwarder,
  storage_or_hotel: (f) => f.address_type === 'storage_unit' || f.address_type === 'hotel',
  urgent_pressure: rushed,
  urgent_benign: rushed,
  carrier_new: spotCarrier,
  carrier_docs_pending: spotCarrier,
  rate_below_market: spotCarrier,
  carrier_vetted: (f) => f.carrier_source !== 'own_network',
  insurance_full: (f) => f.insurance_level === 'full_value',
  gift_context: (f) => !f.billing_shipping_match,
  repeat_lane: (f) => f.prior_orders >= 3,
  on_terms: (f) => f.payment_method === 'invoice_terms',
};

export function planFor(archetype: OrderArchetype, difficulty: Difficulty): CuePlan {
  const set: PlanSet = isFraudArchetype(archetype)
    ? FRAUD_PLANS[archetype]
    : LEGIT_PLANS[archetype];
  for (const level of FALLBACK[difficulty]) {
    const plan = set[level];
    if (plan) return plan;
  }
  throw new Error(`No cue plan for ${archetype}`);
}

export interface NoteContext {
  features: OrderFeatures;
  valueMultiple: number;
}

const formatMultiple = (value: number, lang: Lang): string =>
  lang === 'de' ? String(value).replace('.', ',') : String(value);

export function buildNotes(
  rng: Rng,
  archetype: OrderArchetype,
  difficulty: Difficulty,
  lang: Lang,
  context: NoteContext,
): string {
  const plan = planFor(archetype, difficulty);
  const { features } = context;
  const fired = [...new Set(rollCues(rng, plan.rolls))].filter(
    (cue) => CONSISTENT_WITH[cue]?.(features) ?? true,
  );
  const keep = Math.min(plan.keep ?? 1, fired.length);
  const ordered = [...fired.slice(0, keep), ...rng.shuffle(fired.slice(keep))];
  const vars = {
    n: features.orders_last_24h,
    mult: formatMultiple(context.valueMultiple, lang),
    company: companyName(rng),
    ref: refCode(rng, 'REF'),
    weekday: rng.pick(WEEKDAYS[lang]),
    depot: depotName(rng),
  };
  return composeNotes(rng, ORDER_CUE_BANKS, lang, ordered, { vars, filler: 'neutral', keep });
}
