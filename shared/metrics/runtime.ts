import type { Usage } from '../decision/parse';
import { percentileSorted, sum } from './stats';

export interface LatencyStats {
  count: number;
  mean: number;
  p50: number;
  p90: number;
  p95: number;
  p99: number;
  min: number;
  max: number;
}

/**
 * Latency summary in the unit of the input (milliseconds). Percentiles use linear interpolation
 * (type 7, see `percentile`). Values that are not finite or are negative are ignored. Null when
 * no value remains.
 */
export function latencyStats(values: readonly number[]): LatencyStats | null {
  const sorted = values
    .filter((value) => Number.isFinite(value) && value >= 0)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  return {
    count: sorted.length,
    mean: sum(sorted) / sorted.length,
    p50: percentileSorted(sorted, 50) as number,
    p90: percentileSorted(sorted, 90) as number,
    p95: percentileSorted(sorted, 95) as number,
    p99: percentileSorted(sorted, 99) as number,
    min: sorted[0] as number,
    max: sorted[sorted.length - 1] as number,
  };
}

export interface TokenPrices {
  /** Price per one million input tokens. */
  inputPerMillion: number;
  /** Price per one million output tokens. */
  outputPerMillion: number;
}

const validPrices = (prices: TokenPrices): boolean =>
  Number.isFinite(prices.inputPerMillion) &&
  Number.isFinite(prices.outputPerMillion) &&
  prices.inputPerMillion >= 0 &&
  prices.outputPerMillion >= 0;

const validCount = (value: number): boolean => Number.isFinite(value) && value >= 0;

/** Cost of one call in the currency of the prices; null without usage, with an invalid token count or with an invalid (negative / non-finite) price. */
export function costFromUsage(
  usage: Pick<Usage, 'inputTokens' | 'outputTokens'> | null | undefined,
  prices: TokenPrices,
): number | null {
  if (
    !usage ||
    !validPrices(prices) ||
    !validCount(usage.inputTokens) ||
    !validCount(usage.outputTokens)
  )
    return null;
  return (
    (usage.inputTokens * prices.inputPerMillion + usage.outputTokens * prices.outputPerMillion) /
    1_000_000
  );
}

export interface CostProjectionInput {
  avgInputTokens: number;
  avgOutputTokens: number;
  /** Number of calls to project. */
  volume: number;
}

export interface CostProjection {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  inputCost: number;
  outputCost: number;
  totalCost: number;
  /** Cost of one call. */
  costPerCase: number;
}

/** Expected token volume and cost for `volume` calls. Null when an input is negative or not finite, or a price is invalid. */
export function projectCost(
  input: CostProjectionInput,
  prices: TokenPrices,
): CostProjection | null {
  if (
    !validPrices(prices) ||
    !validCount(input.avgInputTokens) ||
    !validCount(input.avgOutputTokens) ||
    !validCount(input.volume)
  ) {
    return null;
  }
  const inputTokens = input.avgInputTokens * input.volume;
  const outputTokens = input.avgOutputTokens * input.volume;
  const inputCost = (inputTokens * prices.inputPerMillion) / 1_000_000;
  const outputCost = (outputTokens * prices.outputPerMillion) / 1_000_000;
  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    inputCost,
    outputCost,
    totalCost: inputCost + outputCost,
    costPerCase:
      (input.avgInputTokens * prices.inputPerMillion +
        input.avgOutputTokens * prices.outputPerMillion) /
      1_000_000,
  };
}

export interface Throughput {
  perSecond: number;
  perMinute: number;
}

/** Calls per second and per minute over a wall-clock duration in milliseconds. Null when `wallMs` is not above 0, or `count` is negative or not finite. */
export function throughput(count: number, wallMs: number): Throughput | null {
  if (!validCount(count) || !Number.isFinite(wallMs) || wallMs <= 0) return null;
  const perSecond = (count * 1000) / wallMs;
  return { perSecond, perMinute: perSecond * 60 };
}

export interface TokenTotals {
  /** Calls that reported usage. */
  rows: number;
  input: number;
  output: number;
  total: number;
  /** Mean input / output tokens per reporting call; null when no call reported usage. */
  meanInputPerRow: number | null;
  meanOutputPerRow: number | null;
}

/** Sums the usage of the calls that reported one (null and invalid entries are skipped); an empty list gives zero totals and null means. */
export function tokenTotals(
  usages: readonly (Pick<Usage, 'inputTokens' | 'outputTokens'> | null | undefined)[],
): TokenTotals {
  let rows = 0;
  let input = 0;
  let output = 0;
  for (const usage of usages) {
    if (!usage || !validCount(usage.inputTokens) || !validCount(usage.outputTokens)) continue;
    rows++;
    input += usage.inputTokens;
    output += usage.outputTokens;
  }
  return {
    rows,
    input,
    output,
    total: input + output,
    meanInputPerRow: rows > 0 ? input / rows : null,
    meanOutputPerRow: rows > 0 ? output / rows : null,
  };
}
