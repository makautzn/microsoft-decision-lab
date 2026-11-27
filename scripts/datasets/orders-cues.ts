import type { CueRoll } from './common';
import { BENIGN_CUES } from './cues-benign';
import { SUSPICIOUS_CUES } from './cues-suspicious';
import type { CueBanks } from './text';

export const ORDER_CUES = { ...BENIGN_CUES, ...SUSPICIOUS_CUES };
export type OrderCue = keyof typeof ORDER_CUES;

export const ORDER_CUE_BANKS: CueBanks<OrderCue> = ORDER_CUES;

/** Cues that may fire for one archetype and difficulty, strongest first. */
export interface CuePlan {
  rolls: readonly CueRoll<OrderCue>[];
  /** Number of leading cues that are always kept when the note is shortened. */
  keep?: number;
}

export interface PlanSet {
  easy?: CuePlan;
  medium?: CuePlan;
  hard?: CuePlan;
}

type Roll = CueRoll<OrderCue>;

/** Suspicious-sounding remarks that turn up in legitimate orders now and then. */
export const LEGIT_NOISE: readonly Roll[] = [
  ['urgent_pressure', 0.05],
  ['new_device', 0.04],
  ['callback_form_number', 0.04],
  ['contact_unverified', 0.03],
  ['value_unexplained', 0.05],
  ['third_party_unlisted', 0.04],
  ['no_callback', 0.04],
  ['detail', 0.3],
];

/** Reassuring remarks that turn up in fraudulent orders now and then. */
export const FRAUD_NOISE: readonly Roll[] = [
  ['repeat_lane', 0.06],
  ['on_terms', 0.05],
  ['po_matches', 0.06],
  ['callback_on_file', 0.06],
  ['urgent_benign', 0.06],
  ['detail', 0.3],
];

export const scaled = (rolls: readonly Roll[], factor: number): Roll[] =>
  rolls.map(([cue, probability]) => [cue, Math.min(0.95, probability * factor)] as const);
