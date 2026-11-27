import type { LegitArchetype } from './orders-model';
import { LEGIT_NOISE, type CuePlan, type PlanSet } from './orders-cues';

const plan = (rolls: CuePlan['rolls'], keep?: number): CuePlan =>
  keep === undefined
    ? { rolls: [...rolls, ...LEGIT_NOISE] }
    : { rolls: [...rolls, ...LEGIT_NOISE], keep };

export const LEGIT_PLANS: Record<LegitArchetype, PlanSet> = {
  established_b2b_repeat: {
    easy: plan([
      ['repeat_lane', 0.5],
      ['on_terms', 0.35],
      ['callback_on_file', 0.2],
      ['contract_covers', 0.2],
      ['po_matches', 0.2],
    ]),
    medium: plan([
      ['repeat_lane', 0.4],
      ['on_terms', 0.3],
      ['callback_on_file', 0.25],
      ['contract_covers', 0.2],
      ['po_matches', 0.2],
      ['value_explained', 0.2],
      ['urgent_benign', 0.15],
      ['velocity_seasonal', 0.12],
      ['third_party_authorised', 0.1],
      ['contact_verified', 0.08],
      ['forwarder_export', 0.05],
    ]),
    hard: plan(
      [
        ['callback_on_file', 0.8],
        ['contact_verified', 0.6],
        ['value_explained', 0.6],
        ['third_party_authorised', 0.5],
        ['contract_covers', 0.4],
        ['urgent_benign', 0.35],
        ['repeat_lane', 0.3],
      ],
      2,
    ),
  },
  new_sme_high_value_first_order: {
    easy: plan([
      ['registry_match', 0.7],
      ['callback_registry', 0.5],
      ['po_matches', 0.4],
      ['value_explained', 0.3],
      ['contract_covers', 0.25],
    ]),
    medium: plan([
      ['registry_match', 0.7],
      ['callback_registry', 0.5],
      ['po_matches', 0.4],
      ['value_explained', 0.3],
      ['contract_covers', 0.25],
      ['urgent_benign', 0.2],
      ['new_card', 0.12],
      ['value_unexplained', 0.12],
      ['third_party_authorised', 0.1],
      ['urgent_pressure', 0.1],
    ]),
    hard: plan(
      [
        ['callback_registry', 0.85],
        ['registry_match', 0.7],
        ['contract_covers', 0.45],
        ['po_matches', 0.45],
        ['urgent_benign', 0.4],
        ['third_party_authorised', 0.35],
        ['new_card', 0.35],
        ['urgent_pressure', 0.25],
      ],
      2,
    ),
  },
  gift_other_address: {
    easy: plan([
      ['gift_context', 0.85],
      ['new_card', 0.12],
      ['insurance_full', 0.1],
      ['third_party_payer', 0.08],
      ['callback_on_file', 0.06],
    ]),
    medium: plan([
      ['gift_context', 0.8],
      ['new_card', 0.2],
      ['third_party_payer', 0.15],
      ['urgent_pressure', 0.1],
      ['storage_or_hotel', 0.08],
    ]),
    hard: plan(
      [
        ['gift_context', 0.85],
        ['callback_on_file', 0.35],
        ['new_card', 0.35],
        ['urgent_pressure', 0.3],
        ['storage_or_hotel', 0.3],
        ['third_party_payer', 0.25],
      ],
      2,
    ),
  },
  verified_relocation: {
    easy: plan([
      ['relocation_context', 0.85],
      ['contact_verified', 0.6],
      ['callback_on_file', 0.35],
    ]),
    medium: plan([
      ['relocation_context', 0.85],
      ['contact_verified', 0.6],
      ['callback_on_file', 0.35],
      ['registry_match', 0.25],
      ['callback_registry', 0.2],
      ['value_explained', 0.1],
      ['contact_unverified', 0.08],
      ['new_device', 0.06],
    ]),
    hard: plan(
      [
        ['relocation_context', 0.85],
        ['contact_verified', 0.7],
        ['registry_match', 0.45],
        ['callback_registry', 0.4],
        ['third_party_authorised', 0.35],
        ['forwarder_export', 0.15],
        ['contact_unverified', 0.15],
      ],
      2,
    ),
  },
  peak_season_burst: {
    easy: plan([
      ['velocity_seasonal', 0.8],
      ['repeat_lane', 0.4],
      ['on_terms', 0.3],
      ['contract_covers', 0.15],
    ]),
    medium: plan([
      ['velocity_seasonal', 0.8],
      ['repeat_lane', 0.35],
      ['on_terms', 0.25],
      ['value_explained', 0.15],
      ['urgent_benign', 0.15],
      ['po_matches', 0.15],
      ['velocity_unexplained', 0.08],
    ]),
    hard: plan(
      [
        ['velocity_seasonal', 0.7],
        ['callback_registry', 0.45],
        ['value_explained', 0.45],
        ['registry_match', 0.4],
        ['po_matches', 0.4],
        ['contract_covers', 0.3],
        ['velocity_unexplained', 0.2],
      ],
      2,
    ),
  },
  vetted_broker_spot_carrier: {
    easy: plan([
      ['carrier_vetted', 0.8],
      ['repeat_lane', 0.3],
      ['on_terms', 0.3],
      ['contract_covers', 0.2],
      ['callback_on_file', 0.15],
    ]),
    medium: plan([
      ['carrier_vetted', 0.8],
      ['third_party_authorised', 0.2],
      ['po_matches', 0.2],
      ['repeat_lane', 0.2],
      ['on_terms', 0.2],
      ['rate_below_market', 0.1],
      ['carrier_new', 0.08],
    ]),
    hard: plan(
      [
        ['carrier_vetted', 1],
        ['callback_registry', 0.5],
        ['rate_below_market', 0.4],
        ['carrier_new', 0.4],
        ['registry_match', 0.4],
        ['carrier_docs_pending', 0.15],
      ],
      2,
    ),
  },
  ambiguous_legit: {
    hard: plan(
      [
        ['callback_registry', 0.5],
        ['new_device', 0.5],
        ['urgent_pressure', 0.5],
        ['registry_match', 0.45],
        ['contact_unverified', 0.45],
        ['contact_verified', 0.3],
        ['third_party_unlisted', 0.3],
        ['value_unexplained', 0.3],
        ['new_card', 0.3],
        ['third_party_authorised', 0.25],
        ['callback_form_number', 0.2],
      ],
      2,
    ),
  },
};
