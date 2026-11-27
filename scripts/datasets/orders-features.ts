import type { Rng } from '@shared/index';
import { amount, between, clamp, gauss, round, roundTo, type Difficulty } from './common';
import {
  BASE_PROFILE,
  type AddressType,
  type CarrierSource,
  type GoodsPool,
  type InsuranceLevel,
  type OrderArchetype,
  type PaymentMethod,
  type Profile,
  type ProfileSet,
  type Segment,
  type ServiceLevel,
  type ShipperType,
  type Weighted,
} from './orders-model';
import { FRAUD_PROFILES } from './orders-profiles-fraud';
import { LEGIT_PROFILES } from './orders-profiles-legit';
import { GOODS, type Goods } from './vocab';

export interface OrderFeatures {
  account_age_days: number;
  prior_orders: number;
  orders_last_24h: number;
  shipper_type: ShipperType;
  service_level: ServiceLevel;
  goods_category: string;
  declared_value_usd: number;
  weight_kg: number;
  pieces: number;
  insurance_level: InsuranceLevel;
  payment_method: PaymentMethod;
  address_type: AddressType;
  billing_shipping_match: boolean;
  geo_distance_km: number;
  contact_changed_recently: boolean;
  pickup_window_hours: number;
  third_party_pickup: boolean;
  carrier_source: CarrierSource;
}

export interface DrawnOrder {
  segment: Segment;
  features: OrderFeatures;
  /** Declared value relative to what the account usually ships; only used to word the notes. */
  valueMultiple: number;
}

const PROFILE_SETS: Record<OrderArchetype, ProfileSet> = { ...LEGIT_PROFILES, ...FRAUD_PROFILES };

export function profileFor(archetype: OrderArchetype, difficulty: Difficulty): Profile {
  const set = PROFILE_SETS[archetype];
  return {
    ...BASE_PROFILE,
    ...set.base,
    ...(difficulty === 'easy' ? {} : set.medium),
    ...(difficulty === 'hard' ? set.hard : {}),
  };
}

const SHIPPERS_BY_SEGMENT: Record<Segment, Weighted<ShipperType>> = {
  enterprise: [
    ['manufacturer', 40],
    ['wholesaler', 35],
    ['retailer', 25],
  ],
  sme: [
    ['manufacturer', 25],
    ['wholesaler', 25],
    ['retailer', 40],
    ['freight_broker', 10],
  ],
  consumer: [['private_sender', 100]],
};

const BUSINESS_GOODS = GOODS.filter((goods) => !goods.consumer);
const CONSUMER_GOODS = GOODS.filter((goods) => goods.consumer && !goods.highRisk);
const RISKY_GOODS = GOODS.filter((goods) => goods.highRisk);

function pickGoods(rng: Rng, pool: GoodsPool): Goods {
  switch (pool) {
    case 'business':
      return rng.pick(BUSINESS_GOODS);
    case 'consumer':
      return rng.pick(rng.chance(0.18) ? RISKY_GOODS : CONSUMER_GOODS);
    case 'risky':
      return rng.pick(rng.chance(0.65) ? RISKY_GOODS : CONSUMER_GOODS);
    case 'mixed':
      if (rng.chance(0.5)) return rng.pick(BUSINESS_GOODS);
      return rng.pick(rng.chance(0.2) ? RISKY_GOODS : CONSUMER_GOODS);
  }
}

const drawRange = (rng: Rng, range: readonly [number, number]): number =>
  between(rng, range[0], range[1]);

export function drawFeatures(rng: Rng, profile: Profile): DrawnOrder {
  const segment = rng.weighted(profile.segment);
  const shipper = rng.weighted(profile.shipper ?? SHIPPERS_BY_SEGMENT[segment]);
  const age = drawRange(rng, profile.age);
  const prior = Math.min(drawRange(rng, profile.prior), age);
  const velocity = drawRange(rng, rng.weighted(profile.velocity));

  const privateSender = segment === 'consumer';
  const pool: GoodsPool =
    privateSender && (profile.goods === 'business' || profile.goods === 'mixed')
      ? 'consumer'
      : profile.goods;
  const goods = pickGoods(rng, pool);

  const trueValue = amount(
    rng,
    profile.value.median,
    profile.value.sigma,
    profile.value.min,
    profile.value.max,
  );
  const perKg = goods.perKg * Math.exp(goods.sigma * gauss(rng));
  const trueWeight = trueValue / perKg;
  const pieces = clamp(Math.round(trueWeight / goods.pieceKg), 1, 400);
  let weight = round(clamp(trueWeight * (0.85 + 0.3 * rng.next()), 0.3, 30000), 1);
  let declared = trueValue;
  if (profile.misdeclare) {
    if (rng.chance(profile.misdeclare.undervalueShare)) {
      declared = Math.max(
        60,
        roundTo((trueValue * drawRange(rng, profile.misdeclare.percent)) / 100, 10),
      );
    } else {
      weight = round(weight * (0.3 + 0.3 * rng.next()), 1);
    }
  }

  const service = rng.weighted(profile.service);
  const geo = amount(
    rng,
    profile.geo.median,
    profile.geo.sigma,
    profile.geo.min,
    profile.geo.max,
    1,
  );
  let payment = rng.weighted(profile.payment);
  if (privateSender && payment === 'invoice_terms') payment = 'card_on_file';

  const typical = amount(rng, 2800, 0.25, 1200, 5000, 100);
  const features: OrderFeatures = {
    account_age_days: age,
    prior_orders: prior,
    orders_last_24h: velocity,
    shipper_type: shipper,
    service_level: service,
    goods_category: goods.id,
    declared_value_usd: declared,
    weight_kg: weight,
    pieces,
    insurance_level: rng.weighted(profile.insurance),
    payment_method: payment,
    address_type: rng.weighted(profile.address),
    billing_shipping_match: rng.chance(profile.billingMatch),
    geo_distance_km: service === 'same_day' ? Math.min(geo, between(rng, 20, 600)) : geo,
    contact_changed_recently: rng.chance(profile.contactChanged),
    pickup_window_hours: drawRange(rng, profile.pickup),
    third_party_pickup: rng.chance(profile.thirdParty),
    carrier_source: rng.weighted(profile.carrier),
  };
  return { segment, features, valueMultiple: round(clamp(declared / typical, 1.5, 15), 1) };
}
