import type { Quota } from './common';

export const SEGMENTS = ['enterprise', 'sme', 'consumer'] as const;
export const SHIPPER_TYPES = [
  'manufacturer',
  'wholesaler',
  'retailer',
  'freight_broker',
  'private_sender',
] as const;
export const SERVICE_LEVELS = ['economy', 'standard', 'express', 'same_day'] as const;
export const INSURANCE_LEVELS = ['none', 'basic', 'full_value'] as const;
export const PAYMENT_METHODS = [
  'invoice_terms',
  'card_on_file',
  'new_card',
  'bank_transfer',
  'digital_wallet',
] as const;
export const ADDRESS_TYPES = [
  'business_dock',
  'residence',
  'parcel_locker',
  'freight_forwarder',
  'storage_unit',
  'hotel',
] as const;
export const CARRIER_SOURCES = ['own_network', 'vetted_partner', 'spot_carrier'] as const;
export const FRAUD_TYPES = [
  'stolen_payment',
  'account_takeover',
  'delivery_diversion',
  'false_claim_setup',
  'misdeclaration',
  'fictitious_carrier',
  'payment_diversion',
  'stealth_low_signal',
] as const;
export const ACTIONS = ['approve', 'step_up_verify', 'manual_review', 'hold'] as const;

export type Segment = (typeof SEGMENTS)[number];
export type ShipperType = (typeof SHIPPER_TYPES)[number];
export type ServiceLevel = (typeof SERVICE_LEVELS)[number];
export type InsuranceLevel = (typeof INSURANCE_LEVELS)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type AddressType = (typeof ADDRESS_TYPES)[number];
export type CarrierSource = (typeof CARRIER_SOURCES)[number];
export type FraudType = (typeof FRAUD_TYPES)[number];
export type Action = (typeof ACTIONS)[number];

export const LEGIT_ARCHETYPES = [
  'established_b2b_repeat',
  'new_sme_high_value_first_order',
  'gift_other_address',
  'verified_relocation',
  'peak_season_burst',
  'vetted_broker_spot_carrier',
  'ambiguous_legit',
] as const;
export const FRAUD_ARCHETYPES = [
  'stolen_payment_forwarder',
  'account_takeover_redirect',
  'delivery_diversion',
  'false_claim_setup',
  'misdeclaration',
  'fictitious_carrier_double_broker',
  'payment_diversion',
  'stealth_low_signal',
  'ambiguous_fraud',
] as const;

export type LegitArchetype = (typeof LEGIT_ARCHETYPES)[number];
export type FraudArchetype = (typeof FRAUD_ARCHETYPES)[number];
export type OrderArchetype = LegitArchetype | FraudArchetype;

export const isFraudArchetype = (archetype: OrderArchetype): archetype is FraudArchetype =>
  (FRAUD_ARCHETYPES as readonly string[]).includes(archetype);

export const FRAUD_TYPE_OF: Record<Exclude<FraudArchetype, 'ambiguous_fraud'>, FraudType> = {
  stolen_payment_forwarder: 'stolen_payment',
  account_takeover_redirect: 'account_takeover',
  delivery_diversion: 'delivery_diversion',
  false_claim_setup: 'false_claim_setup',
  misdeclaration: 'misdeclaration',
  fictitious_carrier_double_broker: 'fictitious_carrier',
  payment_diversion: 'payment_diversion',
  stealth_low_signal: 'stealth_low_signal',
};

/** Borderline fraud cases are labelled with one of the types that is hardest to tell from a legitimate order. */
export const AMBIGUOUS_FRAUD_TYPES: readonly FraudType[] = [
  'stolen_payment',
  'account_takeover',
  'delivery_diversion',
];

export const ORDER_QUOTAS: readonly Quota<OrderArchetype>[] = [
  ['established_b2b_repeat', 40, 20, 3],
  ['new_sme_high_value_first_order', 8, 14, 8],
  ['gift_other_address', 10, 10, 2],
  ['verified_relocation', 6, 8, 4],
  ['peak_season_burst', 8, 11, 3],
  ['vetted_broker_spot_carrier', 5, 7, 3],
  ['ambiguous_legit', 0, 0, 5],
  ['stolen_payment_forwarder', 6, 3, 1],
  ['account_takeover_redirect', 4, 5, 1],
  ['delivery_diversion', 4, 4, 1],
  ['false_claim_setup', 3, 3, 1],
  ['misdeclaration', 3, 4, 0],
  ['fictitious_carrier_double_broker', 3, 3, 0],
  ['payment_diversion', 2, 3, 0],
  ['stealth_low_signal', 0, 0, 6],
  ['ambiguous_fraud', 0, 0, 5],
];

export type Weighted<T> = readonly (readonly [T, number])[];
export type Range = readonly [min: number, max: number];

export interface ValueSpec {
  median: number;
  sigma: number;
  min: number;
  max: number;
}

/** Which goods an archetype tends to ship. */
export type GoodsPool = 'business' | 'consumer' | 'mixed' | 'risky';

export interface Misdeclaration {
  /** Share of cases that understate the value; the rest understate the weight. */
  undervalueShare: number;
  /** Declared value as a percentage of the true value. */
  percent: Range;
}

/** Everything the feature generator needs to know about one archetype at one difficulty. */
export interface Profile {
  segment: Weighted<Segment>;
  shipper?: Weighted<ShipperType>;
  age: Range;
  prior: Range;
  velocity: Weighted<Range>;
  service: Weighted<ServiceLevel>;
  goods: GoodsPool;
  value: ValueSpec;
  insurance: Weighted<InsuranceLevel>;
  payment: Weighted<PaymentMethod>;
  address: Weighted<AddressType>;
  billingMatch: number;
  geo: ValueSpec;
  contactChanged: number;
  pickup: Range;
  thirdParty: number;
  carrier: Weighted<CarrierSource>;
  misdeclare?: Misdeclaration;
}

export interface ProfileSet {
  base: Partial<Profile>;
  /** Applied on top of `base` for medium and hard records. */
  medium?: Partial<Profile>;
  /** Applied on top of `base` and `medium` for hard records. */
  hard?: Partial<Profile>;
}

export const BASE_PROFILE: Profile = {
  segment: [
    ['enterprise', 35],
    ['sme', 55],
    ['consumer', 10],
  ],
  age: [60, 1500],
  prior: [3, 150],
  velocity: [
    [[1, 1], 70],
    [[2, 3], 25],
    [[4, 5], 5],
  ],
  service: [
    ['economy', 25],
    ['standard', 50],
    ['express', 20],
    ['same_day', 5],
  ],
  goods: 'mixed',
  value: { median: 2500, sigma: 0.9, min: 150, max: 40000 },
  insurance: [
    ['none', 30],
    ['basic', 50],
    ['full_value', 20],
  ],
  payment: [
    ['invoice_terms', 35],
    ['card_on_file', 30],
    ['bank_transfer', 25],
    ['digital_wallet', 10],
  ],
  address: [
    ['business_dock', 80],
    ['residence', 12],
    ['parcel_locker', 4],
    ['freight_forwarder', 2],
    ['storage_unit', 1],
    ['hotel', 1],
  ],
  billingMatch: 0.85,
  geo: { median: 450, sigma: 0.9, min: 5, max: 9500 },
  contactChanged: 0.03,
  pickup: [8, 72],
  thirdParty: 0.08,
  carrier: [
    ['own_network', 55],
    ['vetted_partner', 40],
    ['spot_carrier', 5],
  ],
};
