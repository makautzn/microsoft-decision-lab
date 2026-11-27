import type { Quota } from './common';
import type { AddressType, Segment, Weighted } from './orders-model';

export const CHANNELS = ['web_portal', 'email', 'phone', 'chat', 'driver_app'] as const;
export const SHIPMENT_STATUSES = [
  'booked',
  'picked_up',
  'in_transit',
  'out_for_delivery',
  'delivery_attempted',
] as const;
export const REQUESTER_ROLES = ['shipper', 'consignee', 'unknown'] as const;
export const ADDRESS_ACTIONS = ['allow', 'verify', 'hold'] as const;

export type Channel = (typeof CHANNELS)[number];
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];
export type RequesterRole = (typeof REQUESTER_ROLES)[number];
export type AddressAction = (typeof ADDRESS_ACTIONS)[number];

export const LEGIT_ADDRESS_ARCHETYPES = [
  'consignee_moved',
  'typo_correction',
  'business_relocation',
  'absent_redirect_to_locker',
  'gift_recipient_provided',
  'urgent_forwarder_verified',
  'ambiguous_legit',
] as const;

export const FRAUD_ADDRESS_ARCHETYPES = [
  'consignee_impersonation_diversion',
  'takeover_redirect',
  'forwarder_redirect',
  'stealth_small_change',
  'ambiguous_fraud',
] as const;

export type LegitAddressArchetype = (typeof LEGIT_ADDRESS_ARCHETYPES)[number];
export type FraudAddressArchetype = (typeof FRAUD_ADDRESS_ARCHETYPES)[number];
export type AddressArchetype = LegitAddressArchetype | FraudAddressArchetype;

export const isFraudAddress = (archetype: AddressArchetype): archetype is FraudAddressArchetype =>
  (FRAUD_ADDRESS_ARCHETYPES as readonly string[]).includes(archetype);

/** 160 requests: 112 legitimate (21 hard) and 48 fraudulent (11 hard). */
export const ADDRESS_QUOTAS: readonly Quota<AddressArchetype>[] = [
  ['consignee_moved', 12, 7, 3],
  ['typo_correction', 17, 6, 1],
  ['business_relocation', 8, 6, 2],
  ['absent_redirect_to_locker', 10, 6, 2],
  ['gift_recipient_provided', 8, 5, 1],
  ['urgent_forwarder_verified', 0, 6, 8],
  ['ambiguous_legit', 0, 0, 4],
  ['consignee_impersonation_diversion', 7, 8, 0],
  ['takeover_redirect', 5, 6, 1],
  ['forwarder_redirect', 5, 6, 0],
  ['stealth_small_change', 0, 0, 5],
  ['ambiguous_fraud', 0, 0, 5],
];

/** Median, log-sigma, minimum and maximum of a log-normal draw. */
export type LogSpec = readonly [median: number, sigma: number, min: number, max: number];

/** How long after booking a request typically arrives, given how far the shipment has got. */
export const STATUS_MINUTES: Record<ShipmentStatus, LogSpec> = {
  booked: [180, 0.9, 5, 1440],
  picked_up: [900, 0.6, 120, 3000],
  in_transit: [2200, 0.6, 400, 8000],
  out_for_delivery: [3500, 0.6, 900, 10000],
  delivery_attempted: [4500, 0.6, 1200, 12000],
};

export interface AddressProfile {
  segment: Weighted<Segment>;
  channel: Weighted<Channel>;
  status: Weighted<ShipmentStatus>;
  role: Weighted<RequesterRole>;
  /** Probability that the automated identity check passed. */
  verified: number;
  address: Weighted<AddressType>;
  distance: LogSpec;
  /** Shipment value; private senders ship about a fifth of this. */
  value: LogSpec;
  prior: Weighted<number>;
}

export interface AddressProfileSet {
  base: Partial<AddressProfile>;
  medium?: Partial<AddressProfile>;
  hard?: Partial<AddressProfile>;
}

export const BASE_ADDRESS_PROFILE: AddressProfile = {
  segment: [
    ['enterprise', 25],
    ['sme', 45],
    ['consumer', 30],
  ],
  channel: [
    ['web_portal', 30],
    ['email', 30],
    ['phone', 20],
    ['chat', 12],
    ['driver_app', 8],
  ],
  status: [
    ['booked', 25],
    ['picked_up', 15],
    ['in_transit', 35],
    ['out_for_delivery', 15],
    ['delivery_attempted', 10],
  ],
  role: [
    ['shipper', 45],
    ['consignee', 45],
    ['unknown', 10],
  ],
  verified: 0.8,
  address: [
    ['business_dock', 40],
    ['residence', 45],
    ['parcel_locker', 10],
    ['freight_forwarder', 3],
    ['storage_unit', 1],
    ['hotel', 1],
  ],
  distance: [30, 1.0, 1, 3000],
  value: [1800, 1.0, 60, 60000],
  prior: [
    [0, 80],
    [1, 16],
    [2, 4],
  ],
};
