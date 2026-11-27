import type {
  ClaimArchetype,
  ClaimProfileSet,
  FraudClaimArchetype,
  LegitClaimArchetype,
} from './claims-model';

const AMBIGUOUS_CLAIM_PROFILE: ClaimProfileSet = {
  base: {
    modes: [
      ['crush', 30],
      ['drop', 30],
      ['water', 20],
      ['shortage', 20],
    ],
    ratio: [0.5, 1.05],
    evidence: [
      [1, 40],
      [2, 40],
      [0, 10],
      [3, 10],
    ],
    supports: 0.5,
    claims: [
      [0, 40],
      [1, 25],
      [2, 20],
      [3, 10],
      [4, 5],
    ],
    days: [8, 0.7, 1, 40],
  },
};

const LEGIT_CLAIM_PROFILES: Record<LegitClaimArchetype, ClaimProfileSet> = {
  genuine_transit_damage: {
    base: {
      evidence: [
        [3, 55],
        [2, 35],
        [1, 10],
      ],
      supports: 0.96,
    },
    medium: {
      evidence: [
        [3, 25],
        [2, 50],
        [1, 25],
      ],
      supports: 0.9,
    },
  },
  genuine_water_damage: {
    base: {
      modes: [['water', 100]],
      ratio: [0.4, 1],
      evidence: [
        [3, 50],
        [2, 40],
        [1, 10],
      ],
      supports: 0.95,
    },
    medium: {
      evidence: [
        [2, 50],
        [3, 20],
        [1, 30],
      ],
      supports: 0.88,
    },
  },
  genuine_shortage: {
    base: {
      modes: [
        ['shortage', 80],
        ['not_received', 20],
      ],
      pieces: [4, 24],
      evidence: [
        [2, 50],
        [3, 35],
        [1, 15],
      ],
      supports: 0.9,
      pod: [
        ['exception', 45],
        ['vague', 25],
        ['unsigned', 20],
        ['clean', 10],
      ],
    },
    medium: {
      evidence: [
        [2, 45],
        [1, 40],
        [3, 10],
        [0, 5],
      ],
    },
  },
  proportionate_partial_damage: {
    base: {
      modes: [
        ['partial', 55],
        ['crush', 20],
        ['drop', 25],
      ],
      ratio: [0.08, 0.5],
      evidence: [
        [3, 45],
        [2, 45],
        [1, 10],
      ],
      supports: 0.92,
    },
    medium: {
      evidence: [
        [2, 50],
        [3, 25],
        [1, 25],
      ],
    },
    hard: {
      evidence: [
        [2, 40],
        [1, 40],
        [3, 20],
      ],
    },
  },
  genuine_weak_documentation: {
    base: {
      modes: [
        ['crush', 35],
        ['drop', 25],
        ['water', 20],
        ['shortage', 20],
      ],
      ratio: [0.3, 0.9],
      evidence: [
        [1, 50],
        [0, 35],
        [2, 15],
      ],
      supports: 0.15,
      claims: [
        [0, 35],
        [1, 30],
        [2, 20],
        [3, 10],
        [4, 5],
      ],
      days: [5, 0.7, 0, 35],
    },
    medium: {
      evidence: [
        [1, 45],
        [0, 40],
        [2, 15],
      ],
    },
    hard: {
      evidence: [
        [0, 55],
        [1, 40],
        [2, 5],
      ],
      supports: 0.1,
    },
  },
  late_reported_genuine: {
    base: {
      modes: [
        ['crush', 40],
        ['drop', 30],
        ['water', 30],
      ],
      evidence: [
        [1, 45],
        [2, 30],
        [0, 25],
      ],
      supports: 0.5,
      days: [18, 0.4, 10, 45],
    },
    hard: {
      evidence: [
        [1, 45],
        [0, 40],
        [2, 15],
      ],
    },
  },
  high_value_genuine: {
    base: {
      modes: [
        ['crush', 40],
        ['drop', 60],
      ],
      segment: [
        ['enterprise', 60],
        ['sme', 35],
        ['consumer', 5],
      ],
      pieces: [10, 40],
      ratio: [0.5, 1],
      evidence: [
        [3, 45],
        [2, 40],
        [1, 15],
      ],
      supports: 0.85,
      riskyGoods: 2,
    },
    hard: {
      evidence: [
        [1, 40],
        [2, 40],
        [0, 10],
        [3, 10],
      ],
      supports: 0.55,
    },
  },
  ambiguous_legit: AMBIGUOUS_CLAIM_PROFILE,
};

const FRAUD_CLAIM_PROFILES: Record<FraudClaimArchetype, ClaimProfileSet> = {
  inflated_amount: {
    base: {
      modes: [
        ['crush', 40],
        ['drop', 35],
        ['water', 25],
      ],
      ratio: [0.85, 1.5],
      evidence: [
        [2, 50],
        [3, 25],
        [1, 25],
      ],
      supports: 0.2,
      claims: [
        [0, 35],
        [1, 25],
        [2, 20],
        [3, 12],
        [4, 8],
      ],
      days: [6, 0.8, 0, 40],
      riskyGoods: 1.6,
    },
    medium: {
      evidence: [
        [2, 45],
        [1, 35],
        [3, 10],
        [0, 10],
      ],
    },
    hard: {
      ratio: [0.9, 1.15],
      evidence: [
        [2, 55],
        [3, 30],
        [1, 15],
      ],
      supports: 0.35,
    },
  },
  staged_damage: {
    base: {
      modes: [
        ['drop', 50],
        ['crush', 30],
        ['water', 20],
      ],
      ratio: [0.6, 1],
      evidence: [
        [1, 40],
        [0, 30],
        [2, 30],
      ],
      supports: 0.25,
      days: [2, 0.7, 0, 20],
      riskyGoods: 1.6,
      photo: [
        ['clear', 35],
        ['mismatch', 30],
        ['partial', 25],
        ['stock', 10],
      ],
    },
    medium: {
      evidence: [
        [1, 35],
        [2, 40],
        [0, 15],
        [3, 10],
      ],
    },
    hard: {
      evidence: [
        [2, 50],
        [3, 30],
        [1, 20],
      ],
      photo: [
        ['clear', 70],
        ['partial', 20],
        ['mismatch', 10],
      ],
    },
  },
  repeat_claimant_pattern: {
    base: {
      modes: [
        ['crush', 35],
        ['drop', 35],
        ['shortage', 30],
      ],
      ratio: [0.3, 0.9],
      evidence: [
        [1, 40],
        [2, 40],
        [0, 20],
      ],
      supports: 0.45,
      claims: [
        [3, 35],
        [4, 30],
        [5, 20],
        [6, 15],
      ],
      days: [5, 0.8, 0, 30],
    },
    medium: {
      evidence: [
        [2, 40],
        [1, 40],
        [3, 10],
        [0, 10],
      ],
    },
    hard: {
      evidence: [
        [2, 50],
        [3, 25],
        [1, 25],
      ],
      claims: [
        [2, 30],
        [3, 40],
        [4, 30],
      ],
    },
  },
  false_non_delivery: {
    base: {
      modes: [['not_received', 100]],
      ratio: [0.9, 1],
      evidence: [
        [0, 55],
        [1, 35],
        [2, 10],
      ],
      supports: 0.05,
      days: [9, 0.6, 2, 40],
      riskyGoods: 1.8,
      pod: [
        ['clean', 55],
        ['unsigned', 20],
        ['vague', 25],
      ],
      photo: [
        ['none', 85],
        ['partial', 15],
      ],
    },
    medium: {
      evidence: [
        [1, 45],
        [0, 35],
        [2, 20],
      ],
    },
  },
  pre_existing_damage: {
    base: {
      modes: [
        ['crush', 40],
        ['drop', 40],
        ['water', 20],
      ],
      ratio: [0.4, 1],
      evidence: [
        [2, 45],
        [1, 35],
        [3, 10],
        [0, 10],
      ],
      supports: 0.1,
      days: [7, 0.7, 1, 40],
      pod: [
        ['clean', 70],
        ['vague', 20],
        ['exception', 10],
      ],
    },
    medium: {
      evidence: [
        [2, 45],
        [1, 30],
        [3, 20],
        [0, 5],
      ],
    },
    hard: {
      evidence: [
        [3, 35],
        [2, 45],
        [1, 20],
      ],
    },
  },
  stealth_documented_fraud: {
    base: {
      modes: [
        ['crush', 40],
        ['drop', 40],
        ['water', 20],
      ],
      ratio: [0.5, 0.95],
      evidence: [
        [3, 55],
        [2, 45],
      ],
      supports: 0.92,
      claims: [
        [0, 55],
        [1, 30],
        [2, 15],
      ],
      days: [3, 0.6, 0, 20],
      pod: [
        ['exception', 75],
        ['clean', 15],
        ['vague', 10],
      ],
    },
  },
  ambiguous_fraud: AMBIGUOUS_CLAIM_PROFILE,
};

export const CLAIM_PROFILES: Record<ClaimArchetype, ClaimProfileSet> = {
  ...LEGIT_CLAIM_PROFILES,
  ...FRAUD_CLAIM_PROFILES,
};
