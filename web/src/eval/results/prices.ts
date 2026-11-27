import type { Price, TokenPrices } from '@shared/index';
import { toTokenPrices } from '../prices';

// One adapter between the lab's price shape and the metrics module's lives in `../prices`.
export { toTokenPrices };

/**
 * What a run's cost is worked out at. A price is used as it is. Nothing given (`undefined`) means the price
 * chosen in the settings, `fallback`, and `null` means the run has no price, so its cost is not estimated.
 * The result is in the metrics module's shape, where `undefined` is no price.
 */
export function resolveRunPrices(
  own: Price | null | undefined,
  fallback: Price,
): TokenPrices | undefined {
  const price = own === undefined ? fallback : own;
  return price === null ? undefined : toTokenPrices(price);
}
