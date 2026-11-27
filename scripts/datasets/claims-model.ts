import type { LogSpec } from './address-model';
import type { Quota } from './common';
import type { Segment, Weighted } from './orders-model';

export const EVIDENCE_LEVELS = [0, 1, 2, 3] as const;
export const CLAIM_LANES = ['fast_track', 'standard', 'investigate'] as const;
export const DAMAGE_MODES = [
  'crush',
  'drop',
  'water',
  'shortage',
  'not_received',
  'partial',
] as const;
export const PACKAGING_STATES = ['robust', 'standard', 'poor', 'unknown'] as const;
export const POD_STATES = ['clean', 'exception', 'shortage', 'vague', 'unsigned'] as const;
export const PHOTO_STATES = ['clear', 'partial', 'none', 'mismatch', 'stock'] as const;

export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];
export type ClaimLane = (typeof CLAIM_LANES)[number];
export type DamageMode = (typeof DAMAGE_MODES)[number];
export type PackagingState = (typeof PACKAGING_STATES)[number];
export type PodState = (typeof POD_STATES)[number];
export type PhotoState = (typeof PHOTO_STATES)[number];

export const LEGIT_CLAIM_ARCHETYPES = [
  'genuine_transit_damage',
  'genuine_water_damage',
  'genuine_shortage',
  'proportionate_partial_damage',
  'genuine_weak_documentation',
  'late_reported_genuine',
  'high_value_genuine',
  'ambiguous_legit',
] as const;

export const FRAUD_CLAIM_ARCHETYPES = [
  'inflated_amount',
  'staged_damage',
  'repeat_claimant_pattern',
  'false_non_delivery',
  'pre_existing_damage',
  'stealth_documented_fraud',
  'ambiguous_fraud',
] as const;

export type LegitClaimArchetype = (typeof LEGIT_CLAIM_ARCHETYPES)[number];
export type FraudClaimArchetype = (typeof FRAUD_CLAIM_ARCHETYPES)[number];
export type ClaimArchetype = LegitClaimArchetype | FraudClaimArchetype;

export const isFraudClaim = (archetype: ClaimArchetype): archetype is FraudClaimArchetype =>
  (FRAUD_CLAIM_ARCHETYPES as readonly string[]).includes(archetype);

/** 160 claims: 120 legitimate (22 hard) and 40 suspicious (9 hard). */
export const CLAIM_QUOTAS: readonly Quota<ClaimArchetype>[] = [
  ['genuine_transit_damage', 22, 14, 0],
  ['genuine_water_damage', 8, 6, 0],
  ['genuine_shortage', 8, 6, 0],
  ['proportionate_partial_damage', 10, 8, 2],
  ['genuine_weak_documentation', 0, 6, 10],
  ['late_reported_genuine', 0, 6, 4],
  ['high_value_genuine', 0, 4, 3],
  ['ambiguous_legit', 0, 0, 3],
  ['inflated_amount', 3, 5, 1],
  ['staged_damage', 3, 3, 1],
  ['repeat_claimant_pattern', 3, 4, 1],
  ['false_non_delivery', 2, 3, 0],
  ['pre_existing_damage', 2, 3, 1],
  ['stealth_documented_fraud', 0, 0, 3],
  ['ambiguous_fraud', 0, 0, 2],
];

export interface ClaimProfile {
  segment: Weighted<Segment>;
  modes: Weighted<DamageMode>;
  pieces: readonly [min: number, max: number];
  /** Claimed amount as a share of the declared value. */
  ratio: readonly [min: number, max: number];
  evidence: Weighted<EvidenceLevel>;
  /** Probability that the evidence on file is consistent with the claim as submitted. */
  supports: number;
  claims: Weighted<number>;
  days: LogSpec;
  /** Relative weight of easily resold goods. */
  riskyGoods: number;
  photo?: Weighted<PhotoState>;
  pod?: Weighted<PodState>;
}

export interface ClaimProfileSet {
  base: Partial<ClaimProfile>;
  medium?: Partial<ClaimProfile>;
  hard?: Partial<ClaimProfile>;
}

export const BASE_CLAIM_PROFILE: ClaimProfile = {
  segment: [
    ['enterprise', 35],
    ['sme', 45],
    ['consumer', 20],
  ],
  modes: [
    ['crush', 50],
    ['drop', 50],
  ],
  pieces: [1, 20],
  ratio: [0.3, 1],
  evidence: [
    [2, 50],
    [3, 30],
    [1, 20],
  ],
  supports: 0.92,
  claims: [
    [0, 55],
    [1, 25],
    [2, 12],
    [3, 5],
    [4, 3],
  ],
  days: [3, 0.7, 0, 30],
  riskyGoods: 1,
};

export const CLAIM_LANE_ODDS = {
  legit: {
    easy: [
      ['fast_track', 85],
      ['standard', 15],
    ],
    medium: [
      ['fast_track', 40],
      ['standard', 58],
      ['investigate', 2],
    ],
    hard: [
      ['fast_track', 5],
      ['standard', 60],
      ['investigate', 35],
    ],
  },
  fraud: {
    easy: [
      ['investigate', 92],
      ['standard', 8],
    ],
    medium: [
      ['investigate', 78],
      ['standard', 22],
    ],
    hard: [
      ['investigate', 45],
      ['standard', 55],
    ],
  },
} as const satisfies Record<'legit' | 'fraud', Record<string, Weighted<ClaimLane>>>;
