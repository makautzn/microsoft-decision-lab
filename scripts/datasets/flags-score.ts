import type { Rng } from '@shared/index';
import { legacyScore } from './baseline';
import type { FlagCase } from './flags-draft';

/** Rule-style engine: it reads the structured fields only, so it never sees the case summary or who picks up. */
export function flagsLegacyScore(rng: Rng, flagCase: FlagCase): number {
  const urgency =
    flagCase.serviceLevel === 'same_day' ? 1 : flagCase.serviceLevel === 'express' ? 0.6 : 0;
  return legacyScore(rng, -2.6, 0.45, [
    [flagCase.ageDays < 30, 1.1],
    [urgency, 0.8],
    [flagCase.routingStops >= 2, 0.8],
    [flagCase.paymentMethod === 'new_card' || flagCase.paymentMethod === 'digital_wallet', 1.1],
    [!flagCase.addressMatch, 1.1],
    [flagCase.valueUsd > 8000, 0.4],
    [flagCase.goods.highRisk, 0.5],
  ]);
}
