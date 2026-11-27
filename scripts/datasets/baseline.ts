import type { Rng } from '@shared/index';
import { gauss, round, sigmoid } from './common';

export type RuleTerm = readonly [fired: boolean | number, weight: number];

/**
 * Simulated rules/ML engine: a noisy logistic function of a few rule-like visible features.
 * It never sees the notes, the archetype or the label.
 */
export function legacyScore(
  rng: Rng,
  bias: number,
  noiseSd: number,
  terms: readonly RuleTerm[],
): number {
  let z = bias + gauss(rng, 0, noiseSd);
  for (const [fired, weight] of terms) {
    z += (typeof fired === 'number' ? fired : fired ? 1 : 0) * weight;
  }
  return round(sigmoid(z), 3);
}
