import { describe, expect, it } from 'vitest';
import { DEFAULT_HYBRID_STATE } from '../../web/src/tabs/hybrid/hybridStore';
import { MAX_REPLY_TOKENS, MIN_REPLY_TOKENS } from '../../web/src/tabs/hybrid/llmPrompt';
import {
  BUDGET_PROBLEM,
  PRICE_PROBLEM,
  chatRunBlocker,
  readBudget,
  readInputs,
  readPrice,
  type TypedFields,
} from '../../web/src/tabs/hybrid/typedInputs';

const fields = (overrides: Partial<TypedFields> = {}): TypedFields => ({
  chatInputPrice: DEFAULT_HYBRID_STATE.chatInputPrice,
  chatOutputPrice: DEFAULT_HYBRID_STATE.chatOutputPrice,
  budget: DEFAULT_HYBRID_STATE.budget,
  maxReplyTokens: DEFAULT_HYBRID_STATE.maxReplyTokens,
  ...overrides,
});

describe('readPrice', () => {
  it('treats blank text as no price rather than a problem', () => {
    expect(readPrice('')).toEqual({ ok: true, value: null });
    expect(readPrice('   ')).toEqual({ ok: true, value: null });
  });

  it('reads plain, currency-marked and decimal-comma prices', () => {
    expect(readPrice('2.5')).toEqual({ ok: true, value: 2.5 });
    expect(readPrice('$10')).toEqual({ ok: true, value: 10 });
    expect(readPrice('0,5')).toEqual({ ok: true, value: 0.5 });
    expect(readPrice('0')).toEqual({ ok: true, value: 0 });
  });

  it('refuses text that is not a non-negative number', () => {
    for (const text of ['abc', '-1', '1.2.3', '1 2']) {
      expect(readPrice(text)).toEqual({ ok: false, problem: PRICE_PROBLEM });
    }
  });
});

describe('readBudget', () => {
  it('means no cap when blank', () => {
    expect(readBudget('')).toEqual({ ok: true, value: null });
  });

  it('accepts an amount above zero', () => {
    expect(readBudget('0.50')).toEqual({ ok: true, value: 0.5 });
    expect(readBudget('$3')).toEqual({ ok: true, value: 3 });
  });

  it('refuses zero, negative and non-numeric amounts', () => {
    for (const text of ['0', '0.00', '-2', 'free']) {
      expect(readBudget(text)).toEqual({ ok: false, problem: BUDGET_PROBLEM });
    }
  });
});

describe('readInputs', () => {
  it('reads nothing from untouched fields', () => {
    expect(readInputs(fields())).toEqual({
      chatPrice: null,
      budgetUsd: null,
      maxOutputTokens: null,
      problem: null,
    });
  });

  it('has a chat price only when both prices are entered', () => {
    expect(readInputs(fields({ chatInputPrice: '1' })).chatPrice).toBeNull();
    expect(readInputs(fields({ chatOutputPrice: '4' })).chatPrice).toBeNull();
    expect(readInputs(fields({ chatInputPrice: '1', chatOutputPrice: '4' })).chatPrice).toEqual({
      inputPerMillionUsd: 1,
      outputPerMillionUsd: 4,
    });
  });

  it('accepts a price of zero as a price', () => {
    expect(readInputs(fields({ chatInputPrice: '0', chatOutputPrice: '0' })).chatPrice).toEqual({
      inputPerMillionUsd: 0,
      outputPerMillionUsd: 0,
    });
  });

  it('keeps a price that cannot be read out of the result and names the first problem', () => {
    const read = readInputs(fields({ chatInputPrice: 'cheap', chatOutputPrice: '4' }));
    expect(read.chatPrice).toBeNull();
    expect(read.problem).toBe('The chat model input price is not a number.');
  });

  it('reports problems in field order: input price, output price, budget, reply length', () => {
    const everything = fields({
      chatInputPrice: 'x',
      chatOutputPrice: 'y',
      budget: 'z',
      maxReplyTokens: '1',
    });
    expect(readInputs(everything).problem).toBe('The chat model input price is not a number.');
    expect(readInputs({ ...everything, chatInputPrice: '1' }).problem).toBe(
      'The chat model output price is not a number.',
    );
    expect(readInputs({ ...everything, chatInputPrice: '1', chatOutputPrice: '2' }).problem).toBe(
      'The budget is not an amount above zero.',
    );
    expect(
      readInputs({ ...everything, chatInputPrice: '1', chatOutputPrice: '2', budget: '5' }).problem,
    ).toBe(`Enter a whole number from ${MIN_REPLY_TOKENS} to 32,000, or leave it blank.`);
  });

  it('reads the budget and the reply length', () => {
    const read = readInputs(fields({ budget: '2.5', maxReplyTokens: '1,024' }));
    expect(read).toMatchObject({ budgetUsd: 2.5, maxOutputTokens: 1024, problem: null });
  });

  it('refuses a reply length outside the allowed range', () => {
    expect(
      readInputs(fields({ maxReplyTokens: String(MIN_REPLY_TOKENS - 1) })).maxOutputTokens,
    ).toBeNull();
    expect(
      readInputs(fields({ maxReplyTokens: String(MAX_REPLY_TOKENS + 1) })).problem,
    ).not.toBeNull();
    expect(readInputs(fields({ maxReplyTokens: String(MAX_REPLY_TOKENS) })).maxOutputTokens).toBe(
      MAX_REPLY_TOKENS,
    );
  });
});

describe('chatRunBlocker', () => {
  it('passes a field problem through', () => {
    expect(chatRunBlocker(readInputs(fields({ budget: '-1' })))).toBe(
      'The budget is not an amount above zero.',
    );
  });

  it('stops a budget that has no prices to count it in', () => {
    expect(chatRunBlocker(readInputs(fields({ budget: '1' })))).toBe(
      'A budget needs both chat model prices, so the spend can be counted. Enter them, or clear the budget.',
    );
    expect(chatRunBlocker(readInputs(fields({ budget: '1', chatInputPrice: '1' })))).not.toBeNull();
  });

  it('lets a run go ahead with a budget and both prices', () => {
    expect(
      chatRunBlocker(
        readInputs(fields({ budget: '1', chatInputPrice: '1', chatOutputPrice: '2' })),
      ),
    ).toBeNull();
  });

  it('lets a run go ahead without a budget, with or without prices', () => {
    expect(chatRunBlocker(readInputs(fields()))).toBeNull();
    expect(
      chatRunBlocker(readInputs(fields({ chatInputPrice: '1', chatOutputPrice: '2' }))),
    ).toBeNull();
  });
});
