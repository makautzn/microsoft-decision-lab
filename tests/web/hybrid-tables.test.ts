import { describe, expect, it } from 'vitest';
import type { EvalRow } from '../../shared/index';
import { makeSavedRun } from '../helpers/savedRun';
import {
  analyseCascade,
  type Bands,
  type CascadeInput,
  type CascadeReport,
} from '../../web/src/tabs/hybrid/cascade';
import {
  NOT_AVAILABLE,
  PRICE_PROMPT,
  costTable,
  decisionsTable,
} from '../../web/src/tabs/hybrid/cascadeTables';

const task = makeSavedRun().task;

// What each model said about four orders. Worked out by hand for the bands 0.3 and 0.7 in the tests below.
const ORDERS = [
  { id: 'A', fraud: true, d: 0.9, c: 0.8, dMs: 10, cMs: 1000 },
  { id: 'B', fraud: true, d: 0.5, c: 0.9, dMs: 20, cMs: 1970 },
  { id: 'C', fraud: false, d: 0.5, c: 0.1, dMs: 40, cMs: 2030 },
  { id: 'D', fraud: false, d: 0.1, c: 0.2, dMs: 50, cMs: 4000 },
];

// 200 input and 4 output tokens cost $0.22 and 300 input and 30 output tokens cost $0.90.
const DECISION_PRICE = { inputPerMillionUsd: 1000, outputPerMillionUsd: 5000 };
const CHAT_PRICE = { inputPerMillionUsd: 2000, outputPerMillionUsd: 10_000 };

function run(side: 'd' | 'c', withTimes = true): { rows: EvalRow[] } {
  return {
    rows: ORDERS.map((order) => ({
      id: order.id,
      record: { order_id: order.id, is_fraud: order.fraud },
      answers: { fraud: { type: 'noul', probability: order[side] } },
      latencyMs: withTimes ? (side === 'd' ? order.dMs : order.cMs) : null,
      usage:
        side === 'd'
          ? { inputTokens: 200, outputTokens: 4, totalTokens: 204 }
          : { inputTokens: 300, outputTokens: 30, totalTokens: 330 },
    })),
  };
}

function report(bands: Bands, overrides: Partial<CascadeInput> = {}): CascadeReport {
  const made = analyseCascade({
    task,
    decisionRun: run('d'),
    chatRun: run('c'),
    bands,
    ...overrides,
  });
  if (!made) throw new Error('The task has a binary target, so there should be a report.');
  return made;
}

const BANDS = { low: 0.3, high: 0.7 };
const priced = { decisionPrice: DECISION_PRICE, chatPrice: CHAT_PRICE };

describe('the decisions table', () => {
  const table = decisionsTable(report(BANDS));

  it('has a caption and a column for each count and rate, with the figures right-aligned', () => {
    expect(table.caption).toBe('What each arm decided on the orders both runs scored');
    expect(table.columns.map((column) => column.header)).toEqual([
      'Arm',
      'True positives',
      'False positives',
      'False negatives',
      'True negatives',
      'Precision',
      'Recall',
      'F1',
    ]);
    expect(table.columns.map((column) => column.numeric === true)).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  it('lists Decision alone, the chat model alone and the cascade, in that order', () => {
    expect(table.rows.map((row) => row.key)).toEqual(['decision', 'chat', 'cascade']);
    expect(table.rows.map((row) => row.cells[0])).toEqual([
      'Decision alone, flags from 50%',
      'Chat model alone',
      'Cascade',
    ]);
  });

  it('shows the counts and rates of each arm', () => {
    expect(table.rows.map((row) => row.cells.slice(1))).toEqual([
      ['2', '1', '0', '1', '66.7%', '100.0%', '80.0%'],
      ['2', '0', '0', '2', '100.0%', '100.0%', '100.0%'],
      ['2', '0', '0', '2', '100.0%', '100.0%', '100.0%'],
    ]);
  });

  it('names the point where Decision alone flags an order, halfway between the bands', () => {
    const named = decisionsTable(report({ low: 0.25, high: 0.7 }));
    expect(named.rows[0]?.cells[0]).toBe('Decision alone, flags from 47.5%');
  });

  it('shows a dash where a rate cannot be worked out, such as precision when nothing is flagged', () => {
    const flagsNothing = decisionsTable(report({ low: 0.95, high: 0.99 }));
    expect(flagsNothing.rows.map((row) => row.cells.slice(1))).toEqual([
      ['0', '0', '2', '2', '–', '0.0%', '0.0%'],
      ['2', '0', '0', '2', '100.0%', '100.0%', '100.0%'],
      ['0', '0', '2', '2', '–', '0.0%', '0.0%'],
    ]);
  });
});

describe('the cost and speed table', () => {
  it('has a caption and a column for the orders sent, the cost and the time', () => {
    const table = costTable(report(BANDS, priced), true);
    expect(table.caption).toBe('Orders sent to the chat model, cost and time of each arm');
    expect(table.columns.map((column) => column.header)).toEqual([
      'Arm',
      'Orders sent to the chat model',
      'Cost per 1,000 orders',
      'Time per order, sum of medians',
    ]);
    expect(table.columns.map((column) => column.numeric === true)).toEqual([
      false,
      true,
      true,
      true,
    ]);
    expect(table.rows.map((row) => row.key)).toEqual(['decision', 'chat', 'cascade']);
  });

  it('counts the orders each arm sends to the chat model, with their share', () => {
    const table = costTable(report(BANDS, priced), true);
    expect(table.rows.map((row) => row.cells[1])).toEqual(['0 (0%)', '4 (100%)', '2 (50%)']);
  });

  it('prices every arm when both prices are known', () => {
    const table = costTable(report(BANDS, priced), true);
    // Decision: 4 x $0.22. Chat model: 4 x $0.90. Cascade: 4 x $0.22 and 2 x $0.90, over 4 orders.
    expect(table.rows.map((row) => row.cells[2])).toEqual(['$220.00', '$900.00', '$670.00']);
  });

  it('adds the medians of the calls an arm makes', () => {
    const table = costTable(report(BANDS, priced), true);
    // Decision 30 ms. Chat model 2,000 ms over all four orders. Cascade: 30 ms and 2,000 ms over the two it sends.
    expect(table.rows.map((row) => row.cells[3])).toEqual(['30 ms', '2.00 s', '2.03 s']);
  });

  it('asks for prices where an arm sends orders to the chat model and no chat price was entered', () => {
    const table = costTable(report(BANDS, { decisionPrice: DECISION_PRICE }), false);
    expect(table.rows.map((row) => row.cells[2])).toEqual(['$220.00', PRICE_PROMPT, PRICE_PROMPT]);
    expect(PRICE_PROMPT).toBe('Enter prices to see cost');
  });

  it('needs no chat price for a cascade that sends nothing to the chat model', () => {
    const table = costTable(
      report({ low: 0.5, high: 0.5 }, { decisionPrice: DECISION_PRICE }),
      false,
    );
    expect(table.rows[2]?.cells).toEqual(['Cascade', '0 (0%)', '$220.00', '30 ms']);
  });

  it('says a cost is not available, not that a price is missing, when the chat price is entered but another input is not', () => {
    const table = costTable(report(BANDS, { chatPrice: CHAT_PRICE }), true);
    // No Decision price: the arms that call Decision have no cost, and the chat model alone does.
    expect(table.rows.map((row) => row.cells[2])).toEqual([
      NOT_AVAILABLE,
      '$900.00',
      NOT_AVAILABLE,
    ]);
    expect(NOT_AVAILABLE).toBe('Not available');
  });

  it('asks for a chat price only for an arm that calls the chat model', () => {
    const table = costTable(report({ low: 0.5, high: 0.5 }), false);
    // No Decision price either, so the arms that call Decision have no cost to show.
    expect(table.rows.map((row) => row.cells[2])).toEqual([
      NOT_AVAILABLE,
      PRICE_PROMPT,
      NOT_AVAILABLE,
    ]);
  });

  it('says the time is not available when the calls it is built from have none', () => {
    const noTimes = report(BANDS, { decisionRun: run('d', false), chatRun: run('c', false) });
    expect(costTable(noTimes, false).rows.map((row) => row.cells[3])).toEqual([
      NOT_AVAILABLE,
      NOT_AVAILABLE,
      NOT_AVAILABLE,
    ]);
  });

  it('gives a time only for an arm whose calls all have one', () => {
    const chatTimesOnly = report(BANDS, { decisionRun: run('d', false) });
    expect(costTable(chatTimesOnly, false).rows.map((row) => row.cells[3])).toEqual([
      NOT_AVAILABLE,
      '2.00 s',
      NOT_AVAILABLE,
    ]);
  });
});
