import type { DecisionRequest } from './decision/schema';
import { DEFAULT_WIRE_OPTIONS, toWireContent, type WireOptions } from './decision/wire';

/** US dollars per one million tokens. */
export interface Price {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

export interface PricePreset extends Price {
  id: 'global' | 'us-data-zone' | 'eu-apac-data-zone';
  label: string;
}

const GLOBAL_STANDARD: PricePreset = {
  id: 'global',
  label: 'Global Standard',
  inputPerMillionUsd: 0.042,
  outputPerMillionUsd: 0,
};

/**
 * List prices from the launch announcement; output tokens are not charged. Prices change and depend on the
 * agreement and region, so the UI links the Azure pricing page and lets people edit the price.
 */
export const PRICE_PRESETS: readonly PricePreset[] = [
  GLOBAL_STANDARD,
  { id: 'us-data-zone', label: 'US Data Zone', inputPerMillionUsd: 0.046, outputPerMillionUsd: 0 },
  {
    id: 'eu-apac-data-zone',
    label: 'EU and APAC Data Zones',
    inputPerMillionUsd: 0.05,
    outputPerMillionUsd: 0,
  },
];

export const DEFAULT_PRESET_ID: PricePreset['id'] = GLOBAL_STANDARD.id;

export const DAYS_PER_MONTH = 30;

export const isPresetId = (value: unknown): value is PricePreset['id'] =>
  PRICE_PRESETS.some((preset) => preset.id === value);

/** The preset with this id, or the default preset for an unknown id. */
export function presetById(id: string): PricePreset {
  return PRICE_PRESETS.find((preset) => preset.id === id) ?? GLOBAL_STANDARD;
}

export interface TokenCounts {
  inputTokens: number;
  outputTokens: number;
}

const TOKENS_PER_MILLION = 1_000_000;
const CHARACTERS_PER_TOKEN = 4;
// Relative slack so a budget that exactly covers N calls does not lose the last call to floating point noise.
const BUDGET_TOLERANCE = 1e-12;

const isCount = (value: number): boolean => Number.isFinite(value) && value >= 0;

/** The value when it is a finite number above 0; otherwise 0. */
const clean = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);

// A product can overflow to Infinity; Infinity times a zero price must stay 0, not NaN.
const mul = (a: number, b: number): number => (a === 0 || b === 0 ? 0 : a * b);

const usable = (tokens: TokenCounts | null | undefined): tokens is TokenCounts =>
  tokens != null && isCount(tokens.inputTokens) && isCount(tokens.outputTokens);

const cleanPrice = (price: Price): Price => ({
  inputPerMillionUsd: clean(price.inputPerMillionUsd),
  outputPerMillionUsd: clean(price.outputPerMillionUsd),
});

const cleanTokens = (tokens: TokenCounts): TokenCounts => ({
  inputTokens: clean(tokens.inputTokens),
  outputTokens: clean(tokens.outputTokens),
});

// Tokens are multiplied by the price once and divided by a million once, so no rounding accumulates per call.
// Arguments must already be clean; the result may overflow to Infinity but is never NaN.
function usdForCalls(calls: number, perCall: TokenCounts, price: Price): number {
  const input = mul(calls, perCall.inputTokens);
  const output = mul(calls, perCall.outputTokens);
  return (
    (mul(input, price.inputPerMillionUsd) + mul(output, price.outputPerMillionUsd)) /
    TOKENS_PER_MILLION
  );
}

/** Cost of one call in USD; null when no usable token counts were reported. A price that is negative or not finite counts as 0. */
export function costOfTokens(tokens: TokenCounts | null | undefined, price: Price): number | null {
  if (!usable(tokens)) return null;
  return usdForCalls(1, tokens, cleanPrice(price));
}

/** Totals over the items that carry usable counts; `samples` is how many did. */
export function sumTokens(
  items: readonly (TokenCounts | null | undefined)[],
): TokenCounts & { samples: number } {
  let inputTokens = 0;
  let outputTokens = 0;
  let samples = 0;
  for (const item of items) {
    if (!usable(item)) continue;
    inputTokens += item.inputTokens;
    outputTokens += item.outputTokens;
    samples += 1;
  }
  return { inputTokens, outputTokens, samples };
}

export function averageTokens(
  items: readonly (TokenCounts | null | undefined)[],
): TokenCounts | null {
  const { inputTokens, outputTokens, samples } = sumTokens(items);
  if (samples === 0) return null;
  return { inputTokens: inputTokens / samples, outputTokens: outputTokens / samples };
}

/** A rough count: one token per four characters, counting Unicode code points (an emoji is one character). */
export function estimateTextTokens(text: string): number {
  let characters = 0;
  for (const _character of text) characters += 1;
  return Math.ceil(characters / CHARACTERS_PER_TOKEN);
}

const jsonText = (value: unknown): string => {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
};

export interface RequestTokenEstimate {
  inputTokens: number;
  imageCount: number;
  basis: 'characters-div-4';
}

/**
 * Estimates input tokens from the text that would be sent: the state (a string as written, other states as
 * JSON) and the questions as sent on the wire. Images are not counted, because their token cost is not
 * known here; `imageCount` reports how many images would be sent.
 */
export function estimateRequestInputTokens(
  request: DecisionRequest,
  wire: Partial<WireOptions> = {},
): RequestTokenEstimate {
  const content = toWireContent(request, { ...DEFAULT_WIRE_OPTIONS, ...wire });
  const state = typeof content.state === 'string' ? content.state : jsonText(content.state);
  return {
    inputTokens: estimateTextTokens(state + jsonText(content.questions)),
    imageCount: Object.keys(content.assets ?? {}).length,
    basis: 'characters-div-4',
  };
}

/** Cost of `calls` identical calls in USD. Negative or non-finite arguments count as 0. */
export function costForCalls(calls: number, perCall: TokenCounts, price: Price): number {
  return usdForCalls(clean(calls), cleanTokens(perCall), cleanPrice(price));
}

export interface Projection {
  perCallUsd: number;
  per1000Usd: number;
  perDayUsd: number;
  perMonthUsd: number;
  callsPerMonth: number;
}

/** Spend at a volume. Negative or non-finite inputs count as 0; `daysPerMonth` defaults to 30 when omitted. */
export function projectMonthlyCost(input: {
  unitsPerDay: number;
  callsPerUnit: number;
  daysPerMonth?: number;
  perCall: TokenCounts;
  price: Price;
}): Projection {
  const perCall = cleanTokens(input.perCall);
  const price = cleanPrice(input.price);
  const days = input.daysPerMonth === undefined ? DAYS_PER_MONTH : clean(input.daysPerMonth);
  const callsPerDay = mul(clean(input.unitsPerDay), clean(input.callsPerUnit));
  const callsPerMonth = mul(callsPerDay, days);
  return {
    perCallUsd: usdForCalls(1, perCall, price),
    per1000Usd: usdForCalls(1000, perCall, price),
    perDayUsd: usdForCalls(callsPerDay, perCall, price),
    perMonthUsd: usdForCalls(callsPerMonth, perCall, price),
    callsPerMonth,
  };
}

export interface BudgetCheck {
  estimatedUsd: number;
  budgetUsd: number | null;
  withinBudget: boolean;
  /** Whole calls the budget pays for; null without a budget or when a call costs nothing. */
  maxCalls: number | null;
}

/** Compares the planned calls with a budget. A budget that is negative or not finite counts as 0. */
export function checkBudget(input: {
  plannedCalls: number;
  perCall: TokenCounts;
  price: Price;
  budgetUsd: number | null;
}): BudgetCheck {
  const perCall = cleanTokens(input.perCall);
  const price = cleanPrice(input.price);
  const estimatedUsd = usdForCalls(clean(input.plannedCalls), perCall, price);
  if (input.budgetUsd == null)
    return { estimatedUsd, budgetUsd: null, withinBudget: true, maxCalls: null };

  const budgetUsd = clean(input.budgetUsd);
  const perCallUsd = usdForCalls(1, perCall, price);
  const maxCalls =
    perCallUsd > 0
      ? Math.min(
          Math.floor((budgetUsd / perCallUsd) * (1 + BUDGET_TOLERANCE)),
          Number.MAX_SAFE_INTEGER,
        )
      : null;
  return {
    estimatedUsd,
    budgetUsd,
    withinBudget: estimatedUsd <= budgetUsd * (1 + BUDGET_TOLERANCE),
    maxCalls,
  };
}

const CURRENCY_PREFIX = /^(?:us\$|usd|\$)\s*/i;
const CURRENCY_SUFFIX = /\s*(?:usd|\$)$/i;
const DECIMAL_NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const PLAIN_NUMBER = /^(?:\d+\.?\d*|\.\d+)$/;
const GROUPED_NUMBER = /^\d{1,3}(?:,\d{3})+(?:\.\d*)?$/;

const toFinite = (candidate: string, pattern: RegExp): number | null => {
  if (!pattern.test(candidate)) return null;
  const value = Number(candidate);
  return Number.isFinite(value) ? value : null;
};

function stripCurrency(text: string): string {
  const withoutPrefix = text.replace(CURRENCY_PREFIX, '');
  return withoutPrefix !== text ? withoutPrefix : text.replace(CURRENCY_SUFFIX, '');
}

/**
 * Reads a price typed by a person: "0.042", "$0.05", "US$0.05", "0.05 USD", ".5" and "5e-7" are accepted, and
 * a lone comma is a decimal comma ("0,05"). Null for empty, negative or non-numeric text, and for text with
 * several separators or currency markers.
 */
export function parsePrice(text: string): number | null {
  const stripped = stripCurrency(text.trim()).trim();
  const commas = stripped.split(',').length - 1;
  const candidate = commas === 1 && !stripped.includes('.') ? stripped.replace(',', '.') : stripped;
  return toFinite(candidate, DECIMAL_NUMBER);
}

/**
 * Reads a volume typed by a person: "10000", "10,000", "25,000.5" and "1.5". Commas group thousands here (unlike
 * `parsePrice`, where a lone comma is decimal). Null for empty, negative or otherwise non-numeric text.
 */
export function parseVolume(text: string): number | null {
  const trimmed = text.trim();
  const candidate = GROUPED_NUMBER.test(trimmed) ? trimmed.replaceAll(',', '') : trimmed;
  return toFinite(candidate, PLAIN_NUMBER);
}
