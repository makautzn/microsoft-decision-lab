import type { Rng } from '@shared/index';
import { legacyScore } from './baseline';
import type { Difficulty } from './common';
import type { OrderFeatures } from './orders-features';
import {
  AMBIGUOUS_FRAUD_TYPES,
  FRAUD_TYPE_OF,
  isFraudArchetype,
  type Action,
  type FraudType,
  type OrderArchetype,
  type Weighted,
} from './orders-model';
import { goodsById } from './vocab';

interface Rule {
  name: string;
  weight: number;
  fires: (features: OrderFeatures) => boolean;
}

/** The simulated legacy engine: rule-like checks with hand-set weights. */
const RULES: readonly Rule[] = [
  {
    name: 'NEW_ACCOUNT_HIGH_VALUE',
    weight: 0.35,
    fires: (f) => f.account_age_days < 30 && f.declared_value_usd >= 3000,
  },
  { name: 'VELOCITY_24H', weight: 0.3, fires: (f) => f.orders_last_24h >= 4 },
  {
    name: 'FORWARDER_ADDRESS',
    weight: 0.8,
    fires: (f) =>
      f.address_type === 'freight_forwarder' ||
      f.address_type === 'storage_unit' ||
      f.address_type === 'hotel',
  },
  { name: 'BILLING_SHIPPING_MISMATCH', weight: 0.8, fires: (f) => !f.billing_shipping_match },
  { name: 'GEO_DISTANCE_HIGH', weight: 1.3, fires: (f) => f.geo_distance_km > 1500 },
  { name: 'CONTACT_CHANGE_RECENT', weight: 0.3, fires: (f) => f.contact_changed_recently },
  { name: 'RUSH_PICKUP', weight: 1.3, fires: (f) => f.pickup_window_hours <= 6 },
  { name: 'FIRST_USE_PAYMENT', weight: 0.4, fires: (f) => f.payment_method === 'new_card' },
  { name: 'HIGH_RISK_CATEGORY', weight: 1.1, fires: (f) => goodsById(f.goods_category).highRisk },
  { name: 'VALUE_ABOVE_P95', weight: 0.4, fires: (f) => f.declared_value_usd > 20000 },
  { name: 'THIRD_PARTY_PICKUP', weight: 1.2, fires: (f) => f.third_party_pickup },
  {
    name: 'SPOT_CARRIER_HIGH_VALUE',
    weight: 0.9,
    fires: (f) => f.carrier_source === 'spot_carrier' && f.declared_value_usd >= 5000,
  },
  {
    name: 'BANK_TRANSFER_HIGH_VALUE',
    weight: 0.6,
    fires: (f) => f.payment_method === 'bank_transfer' && f.declared_value_usd >= 8000,
  },
  {
    name: 'FULL_INSURANCE_YOUNG_ACCOUNT',
    weight: 0.5,
    fires: (f) =>
      f.insurance_level === 'full_value' &&
      f.account_age_days < 365 &&
      f.declared_value_usd >= 5000,
  },
  {
    name: 'LOW_DECLARED_VALUE_FOR_WEIGHT',
    weight: 1.4,
    fires: (f) => f.declared_value_usd / f.weight_kg < 0.4 * goodsById(f.goods_category).perKg,
  },
];

const BASELINE_BIAS = -3.0;
const BASELINE_NOISE = 0.3;

export function scoreOrder(
  rng: Rng,
  features: OrderFeatures,
): { ruleFlags: string[]; legacyScore: number } {
  const fired = RULES.filter((rule) => rule.fires(features));
  const score = legacyScore(
    rng,
    BASELINE_BIAS,
    BASELINE_NOISE,
    fired.map((rule) => [true, rule.weight] as const),
  );
  return { ruleFlags: fired.map((rule) => rule.name), legacyScore: score };
}

export type RiskLevel = 0 | 1 | 2 | 3;

const LEGIT_RISK: Record<Difficulty, Weighted<RiskLevel>> = {
  easy: [
    [0, 92],
    [1, 8],
  ],
  medium: [
    [0, 55],
    [1, 40],
    [2, 5],
  ],
  hard: [
    [0, 12],
    [1, 58],
    [2, 30],
  ],
};
const FRAUD_RISK: Record<Difficulty, Weighted<RiskLevel>> = {
  easy: [
    [1, 3],
    [2, 30],
    [3, 67],
  ],
  medium: [
    [1, 15],
    [2, 55],
    [3, 30],
  ],
  hard: [
    [1, 42],
    [2, 48],
    [3, 10],
  ],
};
const AMBIGUOUS_RISK: Record<'legit' | 'fraud', Weighted<RiskLevel>> = {
  legit: [
    [1, 30],
    [2, 60],
    [3, 10],
  ],
  fraud: [
    [1, 45],
    [2, 45],
    [3, 10],
  ],
};

const LEGIT_ACTIONS: Record<RiskLevel, Weighted<Action>> = {
  0: [
    ['approve', 95],
    ['step_up_verify', 5],
  ],
  1: [
    ['step_up_verify', 66],
    ['approve', 22],
    ['manual_review', 12],
  ],
  2: [
    ['manual_review', 75],
    ['step_up_verify', 25],
  ],
  3: [['manual_review', 100]],
};
const FRAUD_ACTIONS: Record<RiskLevel, Weighted<Action>> = {
  0: [['step_up_verify', 100]],
  1: [
    ['step_up_verify', 55],
    ['manual_review', 45],
  ],
  2: [
    ['manual_review', 74],
    ['hold', 14],
    ['step_up_verify', 12],
  ],
  3: [
    ['hold', 66],
    ['manual_review', 34],
  ],
};

const raise = (level: RiskLevel): RiskLevel => (level >= 2 ? 3 : ((level + 1) as RiskLevel));

export interface Assessment {
  isFraud: boolean;
  fraudType: FraudType | 'none';
  risk: RiskLevel;
  action: Action;
}

/** Ground truth for one order: the label follows from the archetype, never from the visible features. */
export function assessOrder(
  rng: Rng,
  archetype: OrderArchetype,
  difficulty: Difficulty,
  features: OrderFeatures,
): Assessment {
  const highValue = features.declared_value_usd >= 15000;
  if (!isFraudArchetype(archetype)) {
    const table = archetype === 'ambiguous_legit' ? AMBIGUOUS_RISK.legit : LEGIT_RISK[difficulty];
    let risk = rng.weighted(table);
    if (highValue && risk < 2 && rng.chance(0.35)) risk = raise(risk);
    const action = rng.weighted(LEGIT_ACTIONS[risk]);
    return { isFraud: false, fraudType: 'none', risk, action };
  }
  const table = archetype === 'ambiguous_fraud' ? AMBIGUOUS_RISK.fraud : FRAUD_RISK[difficulty];
  let risk = rng.weighted(table);
  if (highValue) risk = raise(risk);
  const action = rng.weighted(FRAUD_ACTIONS[risk]);
  const fraudType =
    archetype === 'ambiguous_fraud' ? rng.pick(AMBIGUOUS_FRAUD_TYPES) : FRAUD_TYPE_OF[archetype];
  return { isFraud: true, fraudType, risk, action };
}
