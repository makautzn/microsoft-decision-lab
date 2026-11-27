import { parsePrice, type Price } from '@shared/index';
import type { HybridState } from './hybridStore';
import { readReplyTokens } from './llmPrompt';

/** What a person typed into the price, budget and reply-length fields, read once so the page and the run agree. */

export const PRICE_PROBLEM = 'Enter a price in US dollars per 1M tokens, as a number.';
export const BUDGET_PROBLEM =
  'Enter an amount above zero in US dollars, or leave it blank for no budget.';

export type Amount = { ok: true; value: number | null } | { ok: false; problem: string };

/** A price in US dollars. Blank is accepted and means that no price was entered. */
export function readPrice(text: string): Amount {
  if (text.trim() === '') return { ok: true, value: null };
  const value = parsePrice(text);
  return value === null ? { ok: false, problem: PRICE_PROBLEM } : { ok: true, value };
}

/** A budget in US dollars. Blank means no budget, and an amount of zero or less is refused. */
export function readBudget(text: string): Amount {
  if (text.trim() === '') return { ok: true, value: null };
  const value = parsePrice(text);
  return value !== null && value > 0 ? { ok: true, value } : { ok: false, problem: BUDGET_PROBLEM };
}

export interface TypedInputs {
  /** Null until both prices are entered and usable. The lab has no chat-model prices of its own. */
  chatPrice: Price | null;
  /** Null for no cap. */
  budgetUsd: number | null;
  /** Null leaves the reply length to the server. */
  maxOutputTokens: number | null;
  /** The first field that cannot be used, in plain words; null when every field can. */
  problem: string | null;
}

export type TypedFields = Pick<
  HybridState,
  'chatInputPrice' | 'chatOutputPrice' | 'budget' | 'maxReplyTokens'
>;

export function readInputs(fields: TypedFields): TypedInputs {
  const input = readPrice(fields.chatInputPrice);
  const output = readPrice(fields.chatOutputPrice);
  const budget = readBudget(fields.budget);
  const tokens = readReplyTokens(fields.maxReplyTokens);

  const problems: string[] = [];
  if (!input.ok) problems.push('The chat model input price is not a number.');
  if (!output.ok) problems.push('The chat model output price is not a number.');
  if (!budget.ok) problems.push('The budget is not an amount above zero.');
  if (!tokens.ok) problems.push(tokens.message);

  return {
    chatPrice:
      input.ok && output.ok && input.value !== null && output.value !== null
        ? { inputPerMillionUsd: input.value, outputPerMillionUsd: output.value }
        : null,
    budgetUsd: budget.ok ? budget.value : null,
    maxOutputTokens: tokens.ok ? tokens.value : null,
    problem: problems[0] ?? null,
  };
}

/**
 * What stops a run that asks the chat model: a field that cannot be read, or a budget with no prices to count
 * it in. Without this the budget would be ignored without a word.
 */
export function chatRunBlocker(inputs: TypedInputs): string | null {
  if (inputs.problem !== null) return inputs.problem;
  if (inputs.budgetUsd !== null && inputs.chatPrice === null) {
    return 'A budget needs both chat model prices, so the spend can be counted. Enter them, or clear the budget.';
  }
  return null;
}
