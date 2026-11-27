import type { FraudArchetype } from './orders-model';
import { FRAUD_NOISE, scaled, type CuePlan, type PlanSet } from './orders-cues';
import { LEGIT_PLANS } from './orders-plans-legit';

const plan = (rolls: CuePlan['rolls'], noise = FRAUD_NOISE, keep?: number): CuePlan =>
  keep === undefined ? { rolls: [...rolls, ...noise] } : { rolls: [...rolls, ...noise], keep };

const MEDIUM_NOISE = scaled(FRAUD_NOISE, 1.5);

export const FRAUD_PLANS: Record<FraudArchetype, PlanSet> = {
  stolen_payment_forwarder: {
    easy: plan([
      ['forwarder_unexplained', 0.7],
      ['new_card', 0.55],
      ['urgent_pressure', 0.45],
      ['declined_retry', 0.35],
      ['callback_form_number', 0.35],
      ['third_party_payer', 0.3],
      ['storage_or_hotel', 0.3],
      ['no_callback', 0.3],
    ]),
    medium: plan(
      [
        ['forwarder_unexplained', 0.45],
        ['new_card', 0.4],
        ['urgent_pressure', 0.35],
        ['declined_retry', 0.25],
        ['callback_form_number', 0.25],
        ['third_party_payer', 0.2],
        ['storage_or_hotel', 0.2],
        ['no_callback', 0.2],
        ['new_device', 0.15],
      ],
      MEDIUM_NOISE,
    ),
    hard: plan(
      [
        ['registry_pending', 0.45],
        ['callback_form_number', 0.35],
        ['urgent_benign', 0.25],
        ['po_matches', 0.25],
        ['registry_match', 0.2],
        ['new_card', 0.15],
        ['urgent_pressure', 0.15],
      ],
      MEDIUM_NOISE,
      1,
    ),
  },
  account_takeover_redirect: {
    easy: plan([
      ['contact_unverified', 0.6],
      ['credential_reset', 0.5],
      ['new_device', 0.45],
      ['route_unusual', 0.45],
      ['value_unexplained', 0.3],
      ['callback_form_number', 0.25],
      ['no_callback', 0.15],
    ]),
    medium: plan(
      [
        ['credential_reset', 0.4],
        ['contact_unverified', 0.4],
        ['new_device', 0.35],
        ['route_unusual', 0.35],
        ['value_unexplained', 0.3],
        ['callback_on_file', 0.25],
        ['urgent_pressure', 0.2],
      ],
      MEDIUM_NOISE,
    ),
    hard: plan(
      [
        ['callback_on_file', 0.55],
        ['route_unusual', 0.35],
        ['new_device', 0.3],
        ['credential_reset', 0.25],
        ['value_unexplained', 0.25],
        ['repeat_lane', 0.2],
        ['urgent_pressure', 0.1],
      ],
      MEDIUM_NOISE,
      1,
    ),
  },
  delivery_diversion: {
    easy: plan([
      ['third_party_unlisted', 0.65],
      ['route_unusual', 0.5],
      ['callback_form_number', 0.45],
      ['forwarder_unexplained', 0.35],
      ['urgent_pressure', 0.3],
      ['no_callback', 0.25],
    ]),
    medium: plan(
      [
        ['third_party_unlisted', 0.5],
        ['route_unusual', 0.4],
        ['callback_form_number', 0.35],
        ['forwarder_unexplained', 0.25],
        ['urgent_pressure', 0.25],
        ['repeat_lane', 0.2],
        ['po_matches', 0.1],
      ],
      MEDIUM_NOISE,
    ),
    hard: plan(
      [
        ['third_party_unlisted', 0.4],
        ['route_unusual', 0.3],
        ['callback_form_number', 0.3],
        ['repeat_lane', 0.3],
        ['on_terms', 0.2],
        ['urgent_pressure', 0.2],
      ],
      MEDIUM_NOISE,
      1,
    ),
  },
  false_claim_setup: {
    easy: plan([
      ['insurance_full', 0.6],
      ['claim_questions', 0.55],
      ['inspection_declined', 0.4],
      ['category_vague', 0.3],
      ['value_unexplained', 0.3],
      ['urgent_pressure', 0.1],
    ]),
    medium: plan(
      [
        ['insurance_full', 0.55],
        ['claim_questions', 0.4],
        ['inspection_declined', 0.3],
        ['category_vague', 0.25],
        ['value_unexplained', 0.25],
      ],
      MEDIUM_NOISE,
    ),
    hard: plan(
      [
        ['insurance_full', 0.5],
        ['claim_questions', 0.25],
        ['inspection_declined', 0.2],
        ['po_matches', 0.25],
        ['repeat_lane', 0.2],
      ],
      MEDIUM_NOISE,
      1,
    ),
  },
  misdeclaration: {
    easy: plan([
      ['weight_mismatch', 0.45],
      ['value_low', 0.45],
      ['category_vague', 0.5],
      ['value_unexplained', 0.3],
      ['no_callback', 0.15],
      ['new_device', 0.1],
    ]),
    medium: plan(
      [
        ['weight_mismatch', 0.35],
        ['value_low', 0.35],
        ['category_vague', 0.4],
        ['value_unexplained', 0.2],
        ['callback_form_number', 0.15],
        ['po_matches', 0.15],
      ],
      MEDIUM_NOISE,
    ),
  },
  fictitious_carrier_double_broker: {
    easy: plan([
      ['carrier_new', 0.55],
      ['carrier_docs_pending', 0.5],
      ['rate_below_market', 0.45],
      ['no_callback', 0.2],
      ['urgent_pressure', 0.2],
      ['third_party_unlisted', 0.2],
    ]),
    medium: plan(
      [
        ['carrier_new', 0.45],
        ['carrier_docs_pending', 0.4],
        ['rate_below_market', 0.35],
        ['carrier_vetted', 0.15],
        ['callback_registry', 0.1],
      ],
      MEDIUM_NOISE,
    ),
  },
  payment_diversion: {
    easy: plan([
      ['overpayment', 0.55],
      ['refund_other_account', 0.5],
      ['third_party_payer', 0.35],
      ['contact_unverified', 0.2],
      ['callback_form_number', 0.2],
    ]),
    medium: plan(
      [
        ['overpayment', 0.4],
        ['refund_other_account', 0.4],
        ['third_party_payer', 0.3],
        ['contact_unverified', 0.2],
        ['callback_on_file', 0.15],
        ['po_matches', 0.15],
      ],
      MEDIUM_NOISE,
    ),
  },
  stealth_low_signal: {
    hard: plan(
      [
        ['repeat_lane', 0.35],
        ['callback_on_file', 0.3],
        ['on_terms', 0.3],
        ['callback_form_number', 0.25],
        ['po_matches', 0.2],
        ['value_explained', 0.15],
        ['value_unexplained', 0.1],
        ['urgent_pressure', 0.1],
        ['new_device', 0.1],
        ['contact_unverified', 0.1],
      ],
      FRAUD_NOISE,
      1,
    ),
  },
  ambiguous_fraud: LEGIT_PLANS.ambiguous_legit,
};
