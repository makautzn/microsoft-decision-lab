import type { BinaryPoint } from './binary';
import { wilsonInterval, type Interval } from './stats';

export interface CleanPoint {
  score: number;
  positive: boolean;
  weight: number;
}

/** Copies the points (weight defaults to 1) and drops those with a non-finite score or a weight that is not a finite number above 0. */
export function cleanPoints(points: readonly BinaryPoint[]): CleanPoint[] {
  const clean: CleanPoint[] = [];
  for (const point of points) {
    const weight = point.weight ?? 1;
    if (!Number.isFinite(point.score) || !Number.isFinite(weight) || weight <= 0) continue;
    clean.push({ score: point.score, positive: point.positive, weight });
  }
  return clean;
}

export interface ScoreGroup {
  score: number;
  pos: number;
  neg: number;
}

/** Points grouped by distinct score, highest first, with cumulative class weights (inclusive of each group). */
export interface GroupIndex {
  groups: ScoreGroup[];
  cumPos: number[];
  cumNeg: number[];
  totalPos: number;
  totalNeg: number;
}

export function groupByScore(points: readonly CleanPoint[]): GroupIndex {
  const sorted = [...points].sort((a, b) => b.score - a.score);
  const groups: ScoreGroup[] = [];
  for (const point of sorted) {
    let group = groups[groups.length - 1];
    if (!group || group.score !== point.score) {
      group = { score: point.score, pos: 0, neg: 0 };
      groups.push(group);
    }
    if (point.positive) group.pos += point.weight;
    else group.neg += point.weight;
  }
  const cumPos: number[] = [];
  const cumNeg: number[] = [];
  let pos = 0;
  let neg = 0;
  for (const group of groups) {
    pos += group.pos;
    neg += group.neg;
    cumPos.push(pos);
    cumNeg.push(neg);
  }
  return { groups, cumPos, cumNeg, totalPos: pos, totalNeg: neg };
}

/** How many leading groups have `score >= threshold` (groups are sorted by descending score). */
export function flaggedGroupCount(groups: readonly ScoreGroup[], threshold: number): number {
  let low = 0;
  let high = groups.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((groups[mid] as ScoreGroup).score >= threshold) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** Evenly spaced picks that always keep the first and last item; returns a copy of everything when `maxPoints` is unset or large enough. */
export function subsample<T>(items: readonly T[], maxPoints: number | undefined): T[] {
  const target =
    maxPoints === undefined || !Number.isFinite(maxPoints)
      ? items.length
      : Math.max(2, Math.floor(maxPoints));
  if (items.length <= target) return [...items];
  const step = (items.length - 1) / (target - 1);
  const picked: T[] = [];
  for (let i = 0; i < target; i++) picked.push(items[Math.round(i * step)] as T);
  return picked;
}

/**
 * Wilson interval for a weighted proportion, using Kish's effective sample size
 * n_eff = (sum w)^2 / sum w^2 so that weighted data is not treated as more certain than it is.
 * With unit weights this is the plain Wilson interval.
 */
export function effectiveWilson(
  successWeight: number,
  totalWeight: number,
  squaredWeight: number,
  z?: number,
): Interval | null {
  if (!(totalWeight > 0) || !(squaredWeight > 0)) return null;
  return wilsonInterval(
    (successWeight * totalWeight) / squaredWeight,
    (totalWeight * totalWeight) / squaredWeight,
    z,
  );
}

export const ratio = (numerator: number, denominator: number): number | null =>
  denominator > 0 ? numerator / denominator : null;
