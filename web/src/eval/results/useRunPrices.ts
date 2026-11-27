import { useMemo } from 'react';
import type { Price, TokenPrices } from '@shared/index';
import { resolveRunPrices } from './prices';

/**
 * `resolveRunPrices`, as the same object for as long as the rates are the same. A page that builds a new price
 * object on every render then does not make the results be worked out again.
 */
export function useRunPrices(
  own: Price | null | undefined,
  fallback: Price,
): TokenPrices | undefined {
  const prices = resolveRunPrices(own, fallback);
  const input = prices?.inputPerMillion;
  const output = prices?.outputPerMillion;
  return useMemo(
    () =>
      input === undefined || output === undefined
        ? undefined
        : { inputPerMillion: input, outputPerMillion: output },
    [input, output],
  );
}
