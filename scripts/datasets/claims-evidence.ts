import type { Rng } from '@shared/index';
import type {
  ClaimProfile,
  DamageMode,
  EvidenceLevel,
  PackagingState,
  PhotoState,
  PodState,
} from './claims-model';
import type { Weighted } from './orders-model';

/** What the file looks like at each evidence level; neighbouring levels overlap on purpose. */
const PHOTO_BY_LEVEL: Record<EvidenceLevel, Weighted<PhotoState>> = {
  0: [
    ['none', 70],
    ['stock', 10],
    ['partial', 15],
    ['mismatch', 5],
  ],
  1: [
    ['partial', 45],
    ['none', 30],
    ['clear', 12],
    ['stock', 8],
    ['mismatch', 5],
  ],
  2: [
    ['clear', 50],
    ['partial', 38],
    ['none', 8],
    ['mismatch', 4],
  ],
  3: [
    ['clear', 88],
    ['partial', 12],
  ],
};

const POD_BY_LEVEL: Record<EvidenceLevel, Weighted<PodState>> = {
  0: [
    ['clean', 40],
    ['unsigned', 30],
    ['vague', 30],
  ],
  1: [
    ['vague', 40],
    ['clean', 35],
    ['exception', 15],
    ['unsigned', 10],
  ],
  2: [
    ['exception', 50],
    ['clean', 30],
    ['vague', 20],
  ],
  3: [
    ['exception', 85],
    ['vague', 8],
    ['clean', 7],
  ],
};

const PACKAGING_BY_LEVEL: Record<EvidenceLevel, Weighted<PackagingState>> = {
  0: [
    ['unknown', 55],
    ['standard', 25],
    ['poor', 20],
  ],
  1: [
    ['unknown', 35],
    ['standard', 30],
    ['poor', 30],
    ['robust', 5],
  ],
  2: [
    ['standard', 45],
    ['robust', 30],
    ['poor', 15],
    ['unknown', 10],
  ],
  3: [
    ['robust', 45],
    ['standard', 45],
    ['poor', 10],
  ],
};

export interface EvidenceStates {
  photo: PhotoState;
  pod: PodState;
  packaging: PackagingState;
}

const DAMAGE_MODES: readonly DamageMode[] = ['crush', 'drop', 'water', 'partial'];

export const isDamageMode = (mode: DamageMode): boolean => DAMAGE_MODES.includes(mode);

/** A damage remark becomes a count remark for missing goods, and nothing at all when nothing arrived. */
function podForMode(pod: PodState, mode: DamageMode): PodState {
  if (pod !== 'exception') return pod;
  if (mode === 'shortage') return 'shortage';
  return mode === 'not_received' ? 'unsigned' : pod;
}

/** Goods that never arrived cannot be photographed. */
function photoForMode(photo: PhotoState, mode: DamageMode): PhotoState {
  return mode === 'not_received' && (photo === 'clear' || photo === 'partial') ? 'none' : photo;
}

export function drawEvidenceStates(
  rng: Rng,
  level: EvidenceLevel,
  mode: DamageMode,
  profile: ClaimProfile,
): EvidenceStates {
  const photo = photoForMode(rng.weighted(profile.photo ?? PHOTO_BY_LEVEL[level]), mode);
  const pod = podForMode(rng.weighted(profile.pod ?? POD_BY_LEVEL[level]), mode);
  return { photo, pod, packaging: rng.weighted(PACKAGING_BY_LEVEL[level]) };
}

/** Does the file back the claim as submitted? Contradicting photos and an inflated amount weigh heavily. */
export function supportsClaim(
  rng: Rng,
  base: number,
  level: EvidenceLevel,
  photo: PhotoState,
  ratio: number,
): boolean {
  let probability = base;
  if (photo === 'mismatch' || photo === 'stock') probability *= 0.15;
  if (ratio > 1) probability *= 0.3;
  if (level === 0) probability *= 0.3;
  return rng.chance(probability);
}
