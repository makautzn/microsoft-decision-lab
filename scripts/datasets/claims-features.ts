import type { Rng } from '@shared/index';
import { legacyScore } from './baseline';
import { amount, clamp, round, roundTo, type Difficulty } from './common';
import { drawEvidenceStates, isDamageMode, supportsClaim } from './claims-evidence';
import {
  BASE_CLAIM_PROFILE,
  CLAIM_LANE_ODDS,
  type ClaimArchetype,
  type ClaimLane,
  type ClaimProfile,
  type DamageMode,
  type EvidenceLevel,
  type PackagingState,
  type PhotoState,
  type PodState,
} from './claims-model';
import type { ClaimCue } from './claims-plans';
import { CLAIM_PROFILES } from './claims-profiles';
import type { Segment } from './orders-model';
import { GOODS, depotName, goodsById, refCode, WEEKDAYS, type Goods } from './vocab';

export interface ClaimFeatures {
  claimed_amount_usd: number;
  declared_value_usd: number;
  goods_category: string;
  claims_last_12m: number;
  days_since_delivery: number;
}

/** Everything drawn for one claim before the texts are written. */
export interface ClaimDraft {
  segment: Segment;
  features: ClaimFeatures;
  mode: DamageMode;
  ratio: number;
  pieces: number;
  missing: number;
  level: EvidenceLevel;
  photo: PhotoState;
  pod: PodState;
  packaging: PackagingState;
  supports: boolean;
}

export function claimProfileFor(archetype: ClaimArchetype, difficulty: Difficulty): ClaimProfile {
  const set = CLAIM_PROFILES[archetype];
  return {
    ...BASE_CLAIM_PROFILE,
    ...set.base,
    ...(difficulty === 'easy' ? {} : set.medium),
    ...(difficulty === 'hard' ? set.hard : {}),
  };
}

function goodsWeight(goods: Goods, segment: Segment, riskyGoods: number): number {
  let weight = goods.highRisk ? riskyGoods : 1;
  if (segment === 'consumer') weight *= goods.consumer ? 3 : 0.1;
  else if (segment === 'enterprise' && goods.consumer) weight *= 0.7;
  return weight;
}

export function drawClaim(rng: Rng, profile: ClaimProfile, fraud: boolean): ClaimDraft {
  const segment = rng.weighted(profile.segment);
  // The mode comes first: a shortage needs enough pieces to be short of.
  const mode = rng.weighted(profile.modes);
  const goods = goodsById(
    rng.weighted(
      GOODS.map((item) => [item.id, goodsWeight(item, segment, profile.riskyGoods)] as const),
    ),
  );
  const maxPieces = segment === 'consumer' ? Math.min(profile.pieces[1], 4) : profile.pieces[1];
  const drawnPieces = rng.int(Math.min(profile.pieces[0], maxPieces), maxPieces);
  const pieces = mode === 'shortage' ? Math.max(drawnPieces, 4) : drawnPieces;
  const declared = amount(rng, pieces * goods.pieceKg * goods.perKg, goods.sigma, 120, 80000, 10);

  const [low, high] = profile.ratio;
  const drawnRatio = low + rng.next() * (high - low);
  // Nothing arrived, so the whole consignment is claimed.
  let ratio = mode === 'not_received' ? Math.max(drawnRatio, 0.9 + rng.next() * 0.1) : drawnRatio;
  let missing = pieces;
  if (mode === 'shortage') {
    missing = clamp(Math.round(ratio * pieces), 1, pieces - 1);
    ratio = missing / pieces;
  } else if (!fraud && ratio >= 0.9 && rng.chance(0.35)) {
    // Some genuine total-loss claims add freight or handling charges to the goods value.
    ratio *= 1.03 + rng.next() * 0.07;
  }
  const claimed = Math.max(50, roundTo(declared * ratio, 10));

  const level = rng.weighted(profile.evidence);
  const { photo, pod, packaging } = drawEvidenceStates(rng, level, mode, profile);
  const supports = supportsClaim(rng, profile.supports, level, photo, claimed / declared);
  const [median, sigma, min, max] = profile.days;
  return {
    segment,
    mode,
    ratio: round(claimed / declared, 3),
    pieces,
    missing,
    level,
    photo,
    pod,
    packaging,
    supports,
    features: {
      claimed_amount_usd: claimed,
      declared_value_usd: declared,
      goods_category: goods.id,
      claims_last_12m: rng.weighted(profile.claims),
      days_since_delivery: amount(rng, median, sigma, min, max, 1),
    },
  };
}

export function claimVars(rng: Rng, draft: ClaimDraft): Record<string, string | number> {
  return {
    got: draft.pieces - draft.missing,
    total: draft.pieces,
    days: draft.features.days_since_delivery,
    ref: refCode(rng, 'CLM'),
    depot: depotName(rng),
    weekday: rng.pick(WEEKDAYS.en),
  };
}

/** A sentence is skipped when the structured fields next to it contradict it. */
export function allowedClaimCue(draft: ClaimDraft): (cue: ClaimCue) => boolean {
  const { mode, pod, ratio } = draft;
  const { days_since_delivery: days, claims_last_12m: claims } = draft.features;
  const damage = isDamageMode(mode);
  return (cue) => {
    switch (cue) {
      case 'noted_on_delivery':
        return damage && pod === 'exception';
      case 'found_on_unpack':
        return damage && pod !== 'exception' && pod !== 'shortage';
      case 'late_explained':
        return mode !== 'not_received' && days >= 8;
      case 'late_unexplained':
        return days >= 8;
      case 'repeat_reference':
        return claims >= 2;
      case 'total_loss':
        return (mode === 'crush' || mode === 'drop' || mode === 'water') && ratio >= 0.85;
      case 'corroborated':
      case 'cooperative':
        return mode !== 'not_received';
      default:
        return true;
    }
  };
}

/** The simulated legacy engine for claims: claim history, amounts, delay, goods and two file flags; no text. */
export function claimLegacyScore(rng: Rng, draft: ClaimDraft): number {
  const f = draft.features;
  const exceptionOnReceipt = draft.pod === 'exception' || draft.pod === 'shortage';
  return legacyScore(rng, -3.4, 0.3, [
    [f.claims_last_12m >= 2, 0.6],
    [f.claims_last_12m >= 3, 1.0],
    [f.claimed_amount_usd > f.declared_value_usd, 1.2],
    [draft.ratio >= 0.9, 0.6],
    [f.days_since_delivery > 14, 0.6],
    [f.claimed_amount_usd > 5000, 0.5],
    [draft.photo === 'none', 0.9],
    [!exceptionOnReceipt, 0.5],
    [goodsById(f.goods_category).highRisk, 0.35],
  ]);
}

/** Legitimate claims with thin evidence or a large amount are rarely fast-tracked. */
export function drawLane(
  rng: Rng,
  fraud: boolean,
  difficulty: Difficulty,
  draft: ClaimDraft,
): ClaimLane {
  const odds = CLAIM_LANE_ODDS[fraud ? 'fraud' : 'legit'][difficulty];
  const cautious = draft.features.claimed_amount_usd > 5000 || draft.level <= 1;
  return rng.weighted(
    odds.map(
      ([lane, weight]) =>
        [lane, lane === 'fast_track' && cautious ? weight * 0.4 : weight] as const,
    ),
  );
}
