import type { Rng } from '@shared/index';
import { legacyScore } from './baseline';
import { amount, type Difficulty } from './common';
import {
  BASE_ADDRESS_PROFILE,
  STATUS_MINUTES,
  type AddressArchetype,
  type AddressProfile,
  type Channel,
  type LogSpec,
  type RequesterRole,
  type ShipmentStatus,
} from './address-model';
import { FRAUD_ADDRESS_PROFILES } from './address-profiles-fraud';
import { LEGIT_ADDRESS_PROFILES } from './address-profiles-legit';
import type { AddressType, Segment } from './orders-model';
import { companyName, depotName, refCode, WEEKDAYS } from './vocab';

export interface AddressFeatures {
  request_channel: Channel;
  minutes_since_booking: number;
  shipment_status: ShipmentStatus;
  requester_role: RequesterRole;
  identity_verified: boolean;
  new_address_type: AddressType;
  distance_km_from_original: number;
  shipment_value_usd: number;
  prior_address_changes: number;
}

const PROFILE_SETS = { ...LEGIT_ADDRESS_PROFILES, ...FRAUD_ADDRESS_PROFILES };

export function addressProfileFor(
  archetype: AddressArchetype,
  difficulty: Difficulty,
): AddressProfile {
  const set = PROFILE_SETS[archetype];
  return {
    ...BASE_ADDRESS_PROFILE,
    ...set.base,
    ...(difficulty === 'easy' ? {} : set.medium),
    ...(difficulty === 'hard' ? set.hard : {}),
  };
}

const draw = (rng: Rng, [median, sigma, min, max]: LogSpec, step: number): number =>
  amount(rng, median, sigma, min, max, step);

export function drawAddressFeatures(
  rng: Rng,
  profile: AddressProfile,
): { segment: Segment; features: AddressFeatures } {
  const segment = rng.weighted(profile.segment);
  const status = rng.weighted(profile.status);
  const drawnChannel = rng.weighted(profile.channel);
  // Drivers only receive requests once the goods are on the road.
  const channel =
    drawnChannel === 'driver_app' && status === 'booked' ? 'web_portal' : drawnChannel;
  return {
    segment,
    features: {
      request_channel: channel,
      minutes_since_booking: draw(rng, STATUS_MINUTES[status], 1),
      shipment_status: status,
      requester_role: rng.weighted(profile.role),
      identity_verified: rng.chance(profile.verified),
      new_address_type: rng.weighted(profile.address),
      distance_km_from_original: draw(rng, profile.distance, 1),
      shipment_value_usd: draw(rng, profile.value, 10),
      prior_address_changes: rng.weighted(profile.prior),
    },
  };
}

const STREETS = [
  'Alder Row',
  'Birch Lane',
  'Cedar Close',
  'Elm Court',
  'Fennel Way',
  'Granite Street',
  'Harbor Road',
  'Juniper Avenue',
  'Linden Walk',
  'Maple Terrace',
  'Orchard Mews',
  'Quarry Hill',
  'Rowan Drive',
  'Slate Yard',
  'Willow Gardens',
  'Thistle Path',
];

const TOWNS = [
  'Eastmere',
  'Northholm',
  'Brindlecross',
  'Kelsby Vale',
  'Marrowfield',
  'Thornbay',
  'Westerby',
  'Lowmere',
  'Cobbleton',
  'Ashgrove',
  'Redfern Quay',
  'Stonebridge Park',
  'Pellham',
  'Quillby',
];

const FORWARDERS = [
  'Meridian',
  'Cobalt',
  'Larch',
  'Basalt',
  'Marlin',
  'Kestrel',
  'Saffron',
  'Indigo',
];
const HOTELS = ['Lantern', 'Bluebell', 'Cedar Court', 'Harbor View', 'Maple Gate', 'Wren'];
const STORES = ['Granite', 'Ember', 'Pine', 'Orchard', 'Copper'];

/** A made-up destination that fits the address type. */
export function destinationFor(rng: Rng, type: AddressType): string {
  const street = rng.pick(STREETS);
  const town = rng.pick(TOWNS);
  switch (type) {
    case 'business_dock':
      return `the ${companyName(rng)} yard at ${street}, ${town}`;
    case 'residence':
      return `${rng.int(1, 98)} ${street}, ${town}`;
    case 'parcel_locker':
      return `parcel locker LK-${rng.int(1000, 9999)} at ${town} Station`;
    case 'freight_forwarder':
      return `${rng.pick(FORWARDERS)} Freight Forwarding, ${town}`;
    case 'storage_unit':
      return `unit ${rng.int(10, 480)} at ${rng.pick(STORES)} Self-Store, ${town}`;
    case 'hotel':
      return `the ${rng.pick(HOTELS)} Hotel, ${town}`;
  }
}

export function requestVars(rng: Rng, features: AddressFeatures): Record<string, string> {
  return {
    ship: `SHP-${rng.int(100000, 999999)}`,
    dest: destinationFor(rng, features.new_address_type),
    company: companyName(rng),
    ref: refCode(rng, 'REF'),
    depot: depotName(rng),
    weekday: rng.pick(WEEKDAYS.en),
  };
}

const DESTINATIONS_OF_CONCERN: readonly AddressType[] = [
  'freight_forwarder',
  'storage_unit',
  'hotel',
];

/** The simulated legacy engine for address changes: a few rule-like checks, no text. */
export function addressLegacyScore(rng: Rng, f: AddressFeatures): number {
  return legacyScore(rng, -3.0, 0.3, [
    [!f.identity_verified, 1.0],
    [f.requester_role === 'unknown', 0.7],
    [DESTINATIONS_OF_CONCERN.includes(f.new_address_type), 0.9],
    [f.distance_km_from_original > 500, 1.0],
    [f.request_channel === 'email' || f.request_channel === 'chat', 0.35],
    [f.shipment_value_usd > 5000, 0.5],
    [f.prior_address_changes >= 2, 0.7],
    [f.shipment_status === 'out_for_delivery' || f.shipment_status === 'delivery_attempted', 0.5],
  ]);
}
