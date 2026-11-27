import { mean, parsePrice, projectCost, type TokenPrices } from '@shared/index';

/**
 * What summarising every order would cost against summarising only the orders that reach the investigator queue,
 * projected from a few summaries that were actually measured. Pure: no React, no DOM, nothing from `web/`.
 * There are no built-in chat model prices: dollars are projected only from prices the person typed.
 */

/** The prices as typed, in US dollars per one million tokens. */
export interface LlmPriceText {
  input: string;
  output: string;
}

export const EMPTY_LLM_PRICES: LlmPriceText = { input: '', output: '' };

/** The typed prices when both are usable; null otherwise. */
export function parseLlmPrices(text: LlmPriceText): TokenPrices | null {
  const input = parsePrice(text.input);
  const output = parsePrice(text.output);
  return input === null || output === null
    ? null
    : { inputPerMillion: input, outputPerMillion: output };
}

/** One summary that was run. A number the service did not report is null. */
export interface SummarySample {
  inputTokens: number | null;
  outputTokens: number | null;
  ms: number | null;
}

export interface SummaryMeasure {
  /** How many summaries were measured. */
  count: number;
  meanInputTokens: number | null;
  meanOutputTokens: number | null;
  meanMs: number | null;
}

const numbers = (values: readonly (number | null)[]): number[] =>
  values.filter((value): value is number => value !== null && Number.isFinite(value) && value >= 0);

export function measureSummaries(samples: readonly SummarySample[]): SummaryMeasure {
  const reported = samples.filter(
    (sample) => sample.inputTokens !== null && sample.outputTokens !== null,
  );
  return {
    count: samples.length,
    meanInputTokens: mean(numbers(reported.map((sample) => sample.inputTokens))),
    meanOutputTokens: mean(numbers(reported.map((sample) => sample.outputTokens))),
    meanMs: mean(numbers(samples.map((sample) => sample.ms))),
  };
}

export interface ProjectedPair {
  /** Summarising only the orders that reach the queue. */
  queueOnly: number;
  /** Summarising every order. */
  everyOrder: number;
  saved: number;
}

export interface SummaryProjection {
  /** The number of summaries the figures are measured on. */
  measuredOn: number;
  /** Orders that reach the queue, and the orders they are counted out of. */
  needed: number;
  orders: number;
  /** The share of orders that need a summary; null without orders. */
  share: number | null;
  tokens: ProjectedPair | null;
  /** Model time, one summary after another. */
  modelMs: ProjectedPair | null;
  /** Null unless both prices were entered. */
  usd: ProjectedPair | null;
}

const pair = (perOrder: number, needed: number, orders: number): ProjectedPair => ({
  queueOnly: perOrder * needed,
  everyOrder: perOrder * orders,
  saved: perOrder * (orders - needed),
});

/** Projects the measured summaries onto the orders of a run. Null when no summary was measured. */
export function projectSummaries(
  measure: SummaryMeasure,
  counts: { needed: number; orders: number },
  prices: TokenPrices | null,
): SummaryProjection | null {
  if (measure.count === 0) return null;
  const { needed, orders } = counts;
  const { meanInputTokens, meanOutputTokens, meanMs } = measure;
  const tokensKnown = meanInputTokens !== null && meanOutputTokens !== null;

  let usd: ProjectedPair | null = null;
  if (prices && tokensKnown) {
    const queueOnly = projectCost(
      { avgInputTokens: meanInputTokens, avgOutputTokens: meanOutputTokens, volume: needed },
      prices,
    );
    const everyOrder = projectCost(
      { avgInputTokens: meanInputTokens, avgOutputTokens: meanOutputTokens, volume: orders },
      prices,
    );
    if (queueOnly && everyOrder) {
      usd = {
        queueOnly: queueOnly.totalCost,
        everyOrder: everyOrder.totalCost,
        saved: everyOrder.totalCost - queueOnly.totalCost,
      };
    }
  }

  return {
    measuredOn: measure.count,
    needed,
    orders,
    share: orders > 0 ? needed / orders : null,
    tokens: tokensKnown ? pair(meanInputTokens + meanOutputTokens, needed, orders) : null,
    modelMs: meanMs !== null ? pair(meanMs, needed, orders) : null,
    usd,
  };
}
