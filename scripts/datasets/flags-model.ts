import type { Quota } from './common';

export const RED_FLAGS = [
  'new_account',
  'address_mismatch',
  'urgent_pressure',
  'third_party_pickup',
  'payment_inconsistency',
  'unusual_routing',
] as const;
export type RedFlag = (typeof RED_FLAGS)[number];

export const LEGIT_FLAG_ARCHETYPES = [
  'routine_no_flags',
  'benign_one_flag',
  'benign_two_flags',
  'benign_three_flags',
] as const;

export const FRAUD_FLAG_ARCHETYPES = [
  'coordinated_three_flags',
  'paired_two_flags',
  'lone_flag',
  'no_visible_flag',
] as const;

export type FlagArchetype =
  (typeof LEGIT_FLAG_ARCHETYPES)[number] | (typeof FRAUD_FLAG_ARCHETYPES)[number];

export const isFraudFlagArchetype = (archetype: FlagArchetype): boolean =>
  (FRAUD_FLAG_ARCHETYPES as readonly string[]).includes(archetype);

/** How many red flags the latent scenario puts on a case. */
export const FLAG_COUNTS: Record<FlagArchetype, number> = {
  routine_no_flags: 0,
  benign_one_flag: 1,
  benign_two_flags: 2,
  benign_three_flags: 3,
  coordinated_three_flags: 3,
  paired_two_flags: 2,
  lone_flag: 1,
  no_visible_flag: 0,
};

/** 160 cases: 115 legitimate (20 hard) and 45 fraud (11 hard). */
export const FLAG_QUOTAS: readonly Quota<FlagArchetype>[] = [
  ['routine_no_flags', 40, 15, 0],
  ['benign_one_flag', 11, 15, 6],
  ['benign_two_flags', 0, 12, 8],
  ['benign_three_flags', 0, 2, 6],
  ['coordinated_three_flags', 9, 6, 1],
  ['paired_two_flags', 5, 8, 1],
  ['lone_flag', 0, 6, 3],
  ['no_visible_flag', 0, 0, 6],
];

type Weighted<T> = readonly (readonly [T, number])[];

/** Honest customers trip the pickup and urgency flags far more often than the payment flag. */
export const BENIGN_FLAG_WEIGHTS: Weighted<RedFlag> = [
  ['third_party_pickup', 28],
  ['urgent_pressure', 28],
  ['new_account', 18],
  ['address_mismatch', 14],
  ['unusual_routing', 8],
  ['payment_inconsistency', 4],
];

export const FRAUD_FLAG_WEIGHTS: Weighted<RedFlag> = [
  ['payment_inconsistency', 28],
  ['address_mismatch', 26],
  ['new_account', 24],
  ['urgent_pressure', 20],
  ['third_party_pickup', 16],
  ['unusual_routing', 14],
];
