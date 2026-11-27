import { costOfTokens, type Price, type TokenCounts, type TokenPrices } from '@shared/index';

/**
 * Two price shapes are in use. `shared/cost.ts` and `usePricing()` say `inputPerMillionUsd`; `shared/metrics`
 * says `inputPerMillion`. Both are US dollars per one million tokens. Convert here instead of renaming fields
 * at each call site.
 */

export function toTokenPrices(price: Price): TokenPrices {
  return { inputPerMillion: price.inputPerMillionUsd, outputPerMillion: price.outputPerMillionUsd };
}

export function fromTokenPrices(prices: TokenPrices): Price {
  return {
    inputPerMillionUsd: prices.inputPerMillion,
    outputPerMillionUsd: prices.outputPerMillion,
  };
}

/** What the tokens cost at the price, in US dollars. Zero tokens cost 0, and so does a count that cannot be used. */
export function spendUsd(tokens: TokenCounts, price: Price): number {
  return costOfTokens(tokens, price) ?? 0;
}
