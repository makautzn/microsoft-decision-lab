import type { Rng } from '@shared/index';
import { amount, between, type Difficulty } from './common';
import {
  BENIGN_FLAG_WEIGHTS,
  FLAG_COUNTS,
  FRAUD_FLAG_WEIGHTS,
  RED_FLAGS,
  isFraudFlagArchetype,
  type FlagArchetype,
  type RedFlag,
} from './flags-model';
import type { PaymentMethod, Segment, ServiceLevel } from './orders-model';
import { GOODS, companyName, type Goods } from './vocab';

type Weighted<T> = readonly (readonly [T, number])[];

export interface FlagCase {
  archetype: FlagArchetype;
  difficulty: Difficulty;
  fraud: boolean;
  flags: RedFlag[];
  segment: Segment;
  company: string;
  goods: Goods;
  valueUsd: number;
  ageDays: number;
  serviceLevel: ServiceLevel;
  routingStops: number;
  paymentMethod: PaymentMethod;
  addressMatch: boolean;
}

const SEGMENT_WEIGHTS: Weighted<Segment> = [
  ['enterprise', 30],
  ['sme', 50],
  ['consumer', 20],
];

const PIECES: Record<Segment, readonly [number, number]> = {
  enterprise: [8, 40],
  sme: [2, 14],
  consumer: [1, 3],
};

const URGENT_SERVICE: Weighted<ServiceLevel> = [
  ['same_day', 45],
  ['express', 40],
  ['standard', 15],
];
const CALM_SERVICE: Weighted<ServiceLevel> = [
  ['economy', 22],
  ['standard', 52],
  ['express', 21],
  ['same_day', 5],
];

const UNUSUAL_STOPS: Weighted<number> = [
  [2, 45],
  [3, 35],
  [4, 15],
  [1, 5],
];
const PLAIN_STOPS: Weighted<number> = [
  [0, 46],
  [1, 46],
  [2, 8],
];

/** Distinct flags drawn without replacement, returned in canonical order. */
function drawFlags(rng: Rng, archetype: FlagArchetype): RedFlag[] {
  const pool = [...(isFraudFlagArchetype(archetype) ? FRAUD_FLAG_WEIGHTS : BENIGN_FLAG_WEIGHTS)];
  const chosen: RedFlag[] = [];
  for (let i = 0; i < FLAG_COUNTS[archetype]; i++) {
    const flag = rng.weighted(pool);
    chosen.push(flag);
    pool.splice(
      pool.findIndex(([name]) => name === flag),
      1,
    );
  }
  return RED_FLAGS.filter((flag) => chosen.includes(flag));
}

function drawGoods(rng: Rng, segment: Segment, fraud: boolean): Goods {
  const pool = GOODS.filter((goods) => segment !== 'consumer' || goods.consumer);
  return rng.weighted(pool.map((goods) => [goods, goods.highRisk && fraud ? 2.5 : 1] as const));
}

function drawAge(rng: Rng, newAccount: boolean): number {
  if (newAccount) return rng.chance(0.85) ? between(rng, 2, 29) : between(rng, 30, 60);
  if (rng.chance(0.06)) return between(rng, 45, 89);
  return amount(rng, 700, 0.6, 90, 3000, 1);
}

function drawPayment(
  rng: Rng,
  segment: Segment,
  inconsistent: boolean,
  newAccount: boolean,
): PaymentMethod {
  const terms = segment === 'consumer' ? 0 : newAccount ? 3 : segment === 'enterprise' ? 45 : 28;
  const weights: Weighted<PaymentMethod> = inconsistent
    ? [
        ['invoice_terms', terms > 0 ? 4 : 0],
        ['card_on_file', 15],
        ['new_card', 40],
        ['bank_transfer', 20],
        ['digital_wallet', 25],
      ]
    : [
        ['invoice_terms', terms],
        ['card_on_file', 28],
        ['new_card', 10],
        ['bank_transfer', newAccount ? 14 : 20],
        ['digital_wallet', 9],
      ];
  return rng.weighted(weights);
}

/** Structured features follow the latent flags, with a little noise in both directions. */
export function drawFlagCase(rng: Rng, archetype: FlagArchetype, difficulty: Difficulty): FlagCase {
  const flags = drawFlags(rng, archetype);
  const has = (flag: RedFlag): boolean => flags.includes(flag);
  const fraud = isFraudFlagArchetype(archetype);
  const segment = rng.weighted(SEGMENT_WEIGHTS);
  const goods = drawGoods(rng, segment, fraud);
  const [minPieces, maxPieces] = PIECES[segment];
  const valueUsd = amount(
    rng,
    goods.perKg * goods.pieceKg * between(rng, minPieces, maxPieces),
    0.3,
    100,
    90000,
    10,
  );
  const newAccount = has('new_account');
  return {
    archetype,
    difficulty,
    fraud,
    flags,
    segment,
    company: companyName(rng),
    goods,
    valueUsd,
    ageDays: drawAge(rng, newAccount),
    serviceLevel: rng.weighted(has('urgent_pressure') ? URGENT_SERVICE : CALM_SERVICE),
    routingStops: rng.weighted(has('unusual_routing') ? UNUSUAL_STOPS : PLAIN_STOPS),
    paymentMethod: drawPayment(rng, segment, has('payment_inconsistency'), newAccount),
    addressMatch: rng.chance(has('address_mismatch') ? 0.12 : 0.93),
  };
}
