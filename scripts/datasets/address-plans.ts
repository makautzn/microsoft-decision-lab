import type { AddressCue } from './address-cues';
import type { AddressArchetype } from './address-model';
import type { GenericPlanSet } from './plans';

/** Order in which the sentences of a request are read: ask, reason, verification, loose ends. */
export const ADDRESS_RANK: Record<AddressCue, number> = {
  ask: 0,
  reason_moved: 1,
  reason_typo: 1,
  reason_absent: 1,
  reason_gift: 1,
  reason_forwarder: 1,
  reason_vague: 1,
  reason_urgent: 1,
  verified_callback: 2,
  verified_documents: 2,
  unverified_contact: 2,
  no_proof: 2,
  declines_verification: 2,
  neutral: 3,
};

const HARD_LENGTHS = [
  [2, 25],
  [3, 75],
] as const;

const AMBIGUOUS_PLAN: GenericPlanSet<AddressCue> = {
  hard: {
    rolls: [
      ['ask', 1],
      ['reason_vague', 0.45],
      ['reason_forwarder', 0.15],
      ['reason_moved', 0.15],
      ['reason_absent', 0.1],
      ['reason_urgent', 0.3],
      ['verified_callback', 0.35],
      ['verified_documents', 0.15],
      ['unverified_contact', 0.3],
      ['no_proof', 0.3],
      ['declines_verification', 0.12],
      ['neutral', 0.3],
    ],
    keep: 2,
  },
};

export const ADDRESS_PLANS: Record<AddressArchetype, GenericPlanSet<AddressCue>> = {
  consignee_moved: {
    easy: {
      rolls: [
        ['ask', 1],
        ['reason_moved', 0.92],
        ['verified_callback', 0.3],
        ['verified_documents', 0.22],
        ['no_proof', 0.04],
        ['neutral', 0.3],
      ],
    },
    medium: {
      rolls: [
        ['ask', 1],
        ['reason_moved', 0.75],
        ['reason_vague', 0.1],
        ['verified_callback', 0.22],
        ['verified_documents', 0.15],
        ['no_proof', 0.1],
        ['unverified_contact', 0.08],
        ['reason_urgent', 0.08],
        ['neutral', 0.3],
      ],
    },
    hard: {
      rolls: [
        ['ask', 1],
        ['reason_moved', 0.75],
        ['verified_callback', 0.7],
        ['verified_documents', 0.6],
        ['reason_urgent', 0.35],
        ['unverified_contact', 0.2],
        ['neutral', 0.2],
      ],
      keep: 3,
      lengths: HARD_LENGTHS,
    },
  },
  typo_correction: {
    easy: {
      rolls: [
        ['ask', 1],
        ['reason_typo', 0.92],
        ['verified_documents', 0.08],
        ['neutral', 0.3],
      ],
    },
    medium: {
      rolls: [
        ['ask', 1],
        ['reason_typo', 0.78],
        ['reason_vague', 0.08],
        ['verified_callback', 0.15],
        ['no_proof', 0.1],
        ['neutral', 0.3],
      ],
    },
    hard: {
      rolls: [
        ['ask', 1],
        ['reason_typo', 0.7],
        ['verified_callback', 0.7],
        ['verified_documents', 0.5],
        ['reason_urgent', 0.35],
        ['no_proof', 0.15],
        ['unverified_contact', 0.12],
      ],
      keep: 3,
      lengths: HARD_LENGTHS,
    },
  },
  business_relocation: {
    easy: {
      rolls: [
        ['ask', 1],
        ['reason_moved', 0.85],
        ['verified_documents', 0.35],
        ['verified_callback', 0.25],
        ['neutral', 0.3],
      ],
    },
    medium: {
      rolls: [
        ['ask', 1],
        ['reason_moved', 0.75],
        ['reason_vague', 0.08],
        ['verified_documents', 0.3],
        ['verified_callback', 0.25],
        ['no_proof', 0.1],
        ['reason_urgent', 0.1],
        ['neutral', 0.25],
      ],
    },
    hard: {
      rolls: [
        ['ask', 1],
        ['reason_moved', 0.7],
        ['verified_documents', 0.7],
        ['verified_callback', 0.6],
        ['reason_urgent', 0.3],
        ['unverified_contact', 0.2],
        ['no_proof', 0.1],
      ],
      keep: 3,
      lengths: HARD_LENGTHS,
    },
  },
  absent_redirect_to_locker: {
    easy: {
      rolls: [
        ['ask', 1],
        ['reason_absent', 0.92],
        ['verified_callback', 0.05],
        ['neutral', 0.35],
      ],
    },
    medium: {
      rolls: [
        ['ask', 1],
        ['reason_absent', 0.8],
        ['reason_vague', 0.08],
        ['no_proof', 0.1],
        ['reason_urgent', 0.1],
        ['neutral', 0.3],
      ],
    },
    hard: {
      rolls: [
        ['ask', 1],
        ['reason_absent', 0.7],
        ['verified_callback', 0.65],
        ['verified_documents', 0.3],
        ['reason_urgent', 0.3],
        ['unverified_contact', 0.2],
        ['no_proof', 0.12],
      ],
      keep: 3,
      lengths: HARD_LENGTHS,
    },
  },
  gift_recipient_provided: {
    easy: {
      rolls: [
        ['ask', 1],
        ['reason_gift', 0.92],
        ['neutral', 0.3],
      ],
    },
    medium: {
      rolls: [
        ['ask', 1],
        ['reason_gift', 0.8],
        ['reason_vague', 0.05],
        ['reason_urgent', 0.12],
        ['no_proof', 0.1],
        ['verified_callback', 0.1],
        ['neutral', 0.3],
      ],
    },
    hard: {
      rolls: [
        ['ask', 1],
        ['reason_gift', 0.7],
        ['verified_callback', 0.65],
        ['reason_urgent', 0.35],
        ['unverified_contact', 0.25],
        ['no_proof', 0.2],
        ['verified_documents', 0.2],
      ],
      keep: 3,
      lengths: HARD_LENGTHS,
    },
  },
  urgent_forwarder_verified: {
    medium: {
      rolls: [
        ['ask', 1],
        ['reason_forwarder', 0.85],
        ['verified_callback', 0.5],
        ['verified_documents', 0.45],
        ['reason_urgent', 0.3],
        ['unverified_contact', 0.08],
        ['neutral', 0.2],
      ],
      keep: 2,
    },
    hard: {
      rolls: [
        ['ask', 1],
        ['reason_forwarder', 0.88],
        ['verified_callback', 0.75],
        ['verified_documents', 0.65],
        ['reason_urgent', 0.5],
        ['unverified_contact', 0.15],
        ['no_proof', 0.08],
      ],
      keep: 3,
      lengths: HARD_LENGTHS,
    },
  },
  ambiguous_legit: AMBIGUOUS_PLAN,
  consignee_impersonation_diversion: {
    easy: {
      rolls: [
        ['ask', 1],
        ['reason_urgent', 0.55],
        ['reason_vague', 0.5],
        ['no_proof', 0.5],
        ['declines_verification', 0.35],
        ['unverified_contact', 0.3],
        ['reason_moved', 0.15],
        ['reason_forwarder', 0.1],
        ['verified_callback', 0.03],
        ['neutral', 0.2],
      ],
      keep: 2,
    },
    medium: {
      rolls: [
        ['ask', 1],
        ['reason_urgent', 0.4],
        ['reason_vague', 0.35],
        ['reason_moved', 0.3],
        ['no_proof', 0.35],
        ['unverified_contact', 0.25],
        ['declines_verification', 0.2],
        ['reason_absent', 0.1],
        ['verified_documents', 0.06],
        ['verified_callback', 0.05],
        ['neutral', 0.3],
      ],
    },
  },
  takeover_redirect: {
    easy: {
      rolls: [
        ['ask', 1],
        ['unverified_contact', 0.6],
        ['reason_urgent', 0.4],
        ['reason_vague', 0.3],
        ['reason_moved', 0.2],
        ['no_proof', 0.25],
        ['neutral', 0.3],
      ],
    },
    medium: {
      rolls: [
        ['ask', 1],
        ['unverified_contact', 0.45],
        ['reason_moved', 0.3],
        ['reason_urgent', 0.3],
        ['reason_vague', 0.25],
        ['no_proof', 0.2],
        ['verified_documents', 0.05],
        ['neutral', 0.35],
      ],
    },
    hard: {
      rolls: [
        ['ask', 1],
        ['reason_moved', 0.4],
        ['unverified_contact', 0.3],
        ['reason_vague', 0.2],
        ['reason_urgent', 0.2],
        ['no_proof', 0.12],
        ['verified_documents', 0.1],
        ['neutral', 0.35],
      ],
    },
  },
  forwarder_redirect: {
    easy: {
      rolls: [
        ['ask', 1],
        ['reason_forwarder', 0.8],
        ['no_proof', 0.5],
        ['reason_urgent', 0.45],
        ['declines_verification', 0.3],
        ['unverified_contact', 0.25],
        ['neutral', 0.25],
      ],
      keep: 2,
    },
    medium: {
      rolls: [
        ['ask', 1],
        ['reason_forwarder', 0.8],
        ['reason_urgent', 0.35],
        ['no_proof', 0.3],
        ['declines_verification', 0.2],
        ['verified_documents', 0.12],
        ['unverified_contact', 0.1],
        ['neutral', 0.3],
      ],
      keep: 2,
    },
  },
  stealth_small_change: {
    hard: {
      rolls: [
        ['ask', 1],
        ['reason_typo', 0.35],
        ['reason_absent', 0.3],
        ['reason_moved', 0.15],
        ['reason_vague', 0.15],
        ['verified_documents', 0.1],
        ['verified_callback', 0.08],
        ['no_proof', 0.1],
        ['neutral', 0.35],
      ],
    },
  },
  ambiguous_fraud: AMBIGUOUS_PLAN,
};
