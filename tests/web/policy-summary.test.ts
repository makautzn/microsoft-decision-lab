import { describe, expect, it } from 'vitest';
import {
  evaluatePolicy,
  optimizeBands,
  recallAtReviewRate,
  type BandPolicy,
  type BinaryPoint,
  type EvalRow,
  type EvalTask,
  type PolicyCosts,
} from '@shared/index';
import type { Noun } from '../../web/src/eval/results/text';
import {
  FALLBACK_COMPARE_SHARE,
  compareAtShare,
  compareShare,
  currentScoreData,
  currentScoreWords,
  type ShareComparison,
} from '../../web/src/tabs/policy/baseline';
import {
  ASSUMED_COSTS_CAVEAT,
  ILLUSTRATIVE_CAVEAT,
  ILLUSTRATIVE_COSTS,
  NO_AUTO_REJECT,
} from '../../web/src/tabs/policy/defaults';
import {
  capacityView,
  costContext,
  costReference,
  outcomeView,
  productionPoints,
  toPolicyCosts,
  workloadOf,
  type CapacityInput,
  type CostFields,
} from '../../web/src/tabs/policy/policyModel';
import { binaryTargetsOf, countPoints, scoredRows } from '../../web/src/tabs/policy/scored';
import {
  CHECK_BEFORE_SETTING,
  sliceTable,
  type SliceTable,
} from '../../web/src/tabs/policy/sliceBands';
import {
  buildSummary,
  capacityStatements,
  type CapacitySummary,
  type SummaryInput,
} from '../../web/src/tabs/policy/summary';
import { makeSavedRun } from '../helpers/savedRun';

const ORDERS: Noun = { one: 'order', many: 'orders' };

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected a value');
  return value;
}

const FIELDS: CostFields = { missedFraud: 100, reviewCase: 10, falseHold: 50, reviewerRecall: 0.5 };
const COSTS: PolicyCosts = toPolicyCosts(FIELDS);
const BANDS: BandPolicy = { reviewFrom: 0.3, holdFrom: 0.9 };
const CAPACITY: CapacityInput = { ordersPerDay: 100, reviewsPerDay: 30 };

/*
 * Ten orders, four of them fraud, each with the model's score, the score the company runs today and a region.
 *   model, highest first:   0.95 fraud, 0.9, 0.8 fraud, 0.6, 0.4 fraud, 0.35, 0.3, 0.2 fraud, 0.1, 0.05
 *   current, highest first: 0.9, 0.85 fraud, 0.8, 0.6, 0.5 fraud, 0.4, 0.3 fraud, 0.2, 0.1 fraud, 0.05
 * The first four orders in a review share of 40 percent hold 2 of the 4 frauds by the model and 1 by the current score.
 */
type Order = readonly [fraud: boolean, model: number, current: number, region: string];
const ORDER_LIST: readonly Order[] = [
  [true, 0.95, 0.85, 'North'],
  [true, 0.8, 0.5, 'North'],
  [true, 0.4, 0.3, 'North'],
  [true, 0.2, 0.1, 'North'],
  [false, 0.9, 0.9, 'North'],
  [false, 0.6, 0.8, 'South'],
  [false, 0.35, 0.6, 'South'],
  [false, 0.3, 0.4, 'South'],
  [false, 0.1, 0.2, 'South'],
  [false, 0.05, 0.05, 'South'],
];

/** The orders as a run records them; `scale` moves the current score outside 0 to 1. */
function rowsOf(scale = 1): EvalRow[] {
  return ORDER_LIST.map(([fraud, model, current, region], index): EvalRow => ({
    id: `o${index + 1}`,
    record: { order_id: `o${index + 1}`, is_fraud: fraud, engine_score: current * scale, region },
    answers: { fraud: { type: 'noul', probability: model } },
  }));
}

const TASK = { ...makeSavedRun().task, baselineColumn: 'engine_score', sliceColumns: ['region'] };
const TARGET = must(binaryTargetsOf(TASK)[0]);
const SCORED = scoredRows(TARGET, TASK, rowsOf());
const POINTS: BinaryPoint[] = SCORED.map(({ point }) => point);

interface Setup {
  baseRate?: number;
  fields?: CostFields;
  bands?: BandPolicy;
  /** The review capacity; null leaves the section out. */
  capacity?: CapacityInput | null;
  suggestedRate?: number | null;
  mode?: SummaryInput['mode'];
  withCurrentScore?: boolean;
  withSlices?: boolean;
}

/** Works the page out the way `usePolicyModel` does, from the ten orders above. */
function build(setup: Setup = {}): SummaryInput {
  const baseRate = setup.baseRate ?? 0.04;
  const fields = setup.fields ?? FIELDS;
  const bands = setup.bands ?? BANDS;
  const costs = toPolicyCosts(fields);
  const weighted = productionPoints(POINTS, baseRate);
  const cheapest = optimizeBands(weighted, costs);
  const current = must(evaluatePolicy(weighted, bands, costs));
  const outcome = outcomeView(current);
  const capacityInput = setup.capacity === undefined ? CAPACITY : setup.capacity;
  const view = capacityInput ? capacityView(capacityInput, weighted, costs) : null;
  const capacity: CapacitySummary | null =
    capacityInput && view
      ? {
          input: capacityInput,
          view,
          workload: workloadOf(current, capacityInput),
          cheapest,
          bandsCostPerThousand: outcome.costPerThousand,
        }
      : null;

  let currentScore: SummaryInput['currentScore'] = null;
  const data = setup.withCurrentScore
    ? currentScoreData(TASK, rowsOf(), TARGET, baseRate, costs)
    : null;
  if (data) {
    const personShare = workloadOf(current, capacityInput ?? CAPACITY).personShare;
    const chosen = compareShare(personShare, view ? view.share : null);
    currentScore = currentScoreWords(data, compareAtShare(data, chosen), ORDERS);
  }

  const counts = countPoints(POINTS);
  return {
    runLabel: 'Order risk at booking',
    mode: setup.mode ?? 'recorded',
    question: 'fraud',
    noun: ORDERS,
    counts,
    baseRate,
    runShare: counts.prevalence,
    suggestedRate: setup.suggestedRate === undefined ? 0.01 : setup.suggestedRate,
    costs: fields,
    bands,
    outcome,
    context: costContext(current, must(costReference(weighted, costs)), cheapest),
    capacity,
    currentScore,
    slices: setup.withSlices
      ? sliceTable({ scored: SCORED, column: 'region', baseRate, bands, costs })
      : null,
  };
}

const linesOf = (text: string): string[] => text.split('\n');

/** `count` lines of the text from the line that reads `first`. */
function lines(text: string, first: string, count: number): string[] {
  const all = linesOf(text);
  const at = all.indexOf(first);
  if (at < 0) throw new Error(`The summary has no line "${first}".`);
  return all.slice(at, at + count);
}

const CAPACITY_LINES: readonly string[] = [
  'Review capacity: 100 orders a day and 30 reviews a day (30 percent of orders).',
  'At your capacity you would review 30 percent of orders and catch 25 percent of fraud; the cheapest bands review 0 percent and hold 1 percent, and catch 25 percent of fraud.',
  'Reviewing only what your capacity allows (no hold band) costs $6,000 per 1,000 orders. Your bands cost $9,000 more than that.',
  'That capacity implies Review from 60 percent.',
  'Your bands send 67 percent of orders to a person (review and hold), about 67 a day, 37 a day more than your team can review.',
];

describe('the copied summary', () => {
  /*
   * At 4 percent fraud each of the 4 frauds weighs 0.1 and each of the 6 legitimate orders 1.6, 10 in all.
   * Bands 30 and 90 percent: approve 0.2 fraud 0.1 and two legitimate (3.3), review 0.8 and 0.4 with three
   * legitimate (5.0), hold 0.95 and one legitimate (1.7). The reviewer misses half of the reviewed fraud, so
   * missed fraud is 0.2 at $100 ($2,000 per 1,000), reviews are 5.0 at $10 ($5,000) and the 1.6 legitimate
   * orders held are $50 each ($8,000).
   */
  it('writes the whole text for ten orders priced by hand', () => {
    expect(buildSummary(build({ capacity: null }))).toBe(
      [
        'Policy summary',
        '',
        'Run: Order risk at booking (Recorded replay)',
        "A replayed run says nothing about today's model.",
        'Question: fraud',
        'Scored: 10 orders (4 fraud, 6 legitimate)',
        '',
        'Fraud share in production: 4 percent. This run: 40 percent fraud. The dataset suggests 1 percent.',
        'Everything below is re-weighted to the production share, so it describes 1,000 orders at that share rather than the run itself.',
        '',
        'Costs (assumptions entered in the Policy tab, not measurements):',
        '- One missed fraud: $100',
        '- One manual review: $10',
        '- Holding one legitimate order: $50',
        '- Reviewer recall: 50 percent',
        '',
        'Bands: review from 30 percent, hold from 90 percent.',
        NO_AUTO_REJECT,
        '',
        'For every 1,000 orders (on these 10 scored orders at your costs, re-weighted to 4 percent fraud):',
        '- Approve (let it through): 330 orders (33 percent)',
        '- Review (a person looks): 500 orders (50 percent)',
        '- Hold (pause the shipment until a person verifies): 170 orders (17 percent)',
        '- Fraud caught: 20 per 1,000 orders, 50 percent of fraud',
        '- Fraud missed: 20 per 1,000 orders',
        '- Legitimate orders held: 160 per 1,000 orders, 16.7 percent of legitimate orders',
        '- Share of the review queue that is fraud: 4 percent',
        '- Share of held orders that is fraud: 6 percent',
        '- Expected cost: $15,000 per 1,000 orders ($2,000 for missed fraud, $5,000 for reviews and $8,000 for held legitimate orders)',
        '- Approving every order costs $4,000 per 1,000 orders. Your bands cost $11,000 more than approving every order.',
        '- Reviewing every order costs $12,000 per 1,000 orders. Your bands cost $3,000 more than reviewing every order.',
        '- The cheapest bands (review from 91 percent, hold from 95 percent) cost $3,000 per 1,000 orders. Your bands cost $12,000 more than the cheapest bands.',
        '',
        ASSUMED_COSTS_CAVEAT,
        NO_AUTO_REJECT,
      ].join('\n'),
    );
  });

  it('says whether the run was replayed or live', () => {
    const live = buildSummary(build({ mode: 'live' }));
    expect(live).toContain('Run: Order risk at booking (Live calls)');
    expect(live).toContain('Each answer came from a call made during the run.');
    expect(live).not.toContain('replayed run');
    expect(buildSummary(build())).toContain('Run: Order risk at booking (Recorded replay)');
  });

  it('calls the starting costs illustrative placeholders', () => {
    const text = buildSummary(build({ fields: { ...ILLUSTRATIVE_COSTS } }));
    expect(
      lines(text, 'Costs (illustrative placeholders, replace with your own numbers):', 5),
    ).toEqual([
      'Costs (illustrative placeholders, replace with your own numbers):',
      '- One missed fraud: $250',
      '- One manual review: $8',
      '- Holding one legitimate order: $40',
      '- Reviewer recall: 90 percent',
    ]);
    expect(text).toContain(ILLUSTRATIVE_CAVEAT);
    expect(text).not.toContain(ASSUMED_COSTS_CAVEAT);
  });

  it('calls the costs assumptions as soon as one of them is changed', () => {
    const text = buildSummary(build({ fields: { ...ILLUSTRATIVE_COSTS, reviewCase: 9 } }));
    expect(text).toContain('Costs (assumptions entered in the Policy tab, not measurements):');
    expect(text).toContain('- One manual review: $9');
    expect(text).toContain(ASSUMED_COSTS_CAVEAT);
    expect(text).not.toContain('illustrative placeholders');
    expect(text).not.toContain(ILLUSTRATIVE_CAVEAT);
  });

  it('names the fraud share the figures are re-weighted to', () => {
    const rare = buildSummary(build({ baseRate: 0.005 }));
    expect(rare).toContain('Fraud share in production: 0.5 percent. This run: 40 percent fraud.');
    expect(rare).toContain('re-weighted to 0.5 percent fraud):');
    expect(rare).not.toContain('re-weighted to 4 percent fraud');
  });

  it('quotes the share the dataset suggests only when there is one', () => {
    expect(buildSummary(build({ suggestedRate: 0.01 }))).toContain(
      'The dataset suggests 1 percent.',
    );
    const uploaded = buildSummary(build({ suggestedRate: null }));
    expect(uploaded).not.toContain('The dataset suggests');
    expect(uploaded).toContain(
      'Fraud share in production: 4 percent. This run: 40 percent fraud.\n',
    );
  });

  it('says twice that this lab never rejects an order automatically, and nowhere else mentions rejecting', () => {
    const text = buildSummary(build({ withCurrentScore: true, withSlices: true }));
    expect(text.split(NO_AUTO_REJECT)).toHaveLength(3);
    expect(text.replaceAll(NO_AUTO_REJECT, '')).not.toMatch(/reject|decline/i);
  });

  it('is plain text that pastes cleanly', () => {
    const text = buildSummary(build({ withCurrentScore: true, withSlices: true }));
    expect(text).not.toMatch(/[*#|`<>]/);
    for (const line of linesOf(text)) expect(line).toBe(line.trim());
  });

  it('never calls the current score legacy or names its column', () => {
    const text = buildSummary(build({ withCurrentScore: true }));
    expect(text).toContain('Compared with your current score:');
    expect(text).not.toMatch(/legacy|engine_score/i);
  });

  it('leaves out the sections that have nothing to say', () => {
    const text = buildSummary(build({ capacity: null }));
    expect(text).not.toContain('Review capacity');
    expect(text).not.toContain('Compared with your current score');
    expect(text).not.toContain('Who is flagged');
  });

  it('adds the capacity section straight after the cost comparisons', () => {
    const input = build();
    const text = buildSummary(input);
    expect(lines(text, CAPACITY_LINES[0] ?? '', 5)).toEqual(CAPACITY_LINES);
    expect(capacityStatements(must(input.capacity), ORDERS)).toEqual(CAPACITY_LINES);
    const all = linesOf(text);
    const at = all.indexOf(CAPACITY_LINES[0] ?? '');
    expect(all[at - 1]).toBe('');
    expect(all[at - 2]).toMatch(/^- The cheapest bands /);
  });

  it('adds the comparison with the current score, with its basis, figures and notes', () => {
    // Bands 60 and 95 percent send 4 of the 10 orders to a person: 0.95 held, 0.9, 0.8 and 0.6 reviewed.
    const text = buildSummary(
      build({
        baseRate: 0.4,
        bands: { reviewFrom: 0.6, holdFrom: 0.95 },
        capacity: null,
        withCurrentScore: true,
      }),
    );
    const block = lines(text, 'Compared with your current score:', 7);
    expect(block).toEqual([
      'Compared with your current score:',
      'Review share: 40 percent of orders, the share your bands send to a person.',
      'The model catches 50 percent of fraud and your current score catches 25 percent: 25 percentage points more with the model.',
      'With the cheapest bands for each score, expected cost is $18,000 per 1,000 orders for the model (review from 11 percent, hold from 40 percent) and $25,000 for your current score (review from 6 percent, hold from 10 percent): $7,000 less with the model.',
      'Compared on the 10 orders that have both scores.',
      'Higher values of your current score are read as higher risk.',
      'This is on synthetic records and says nothing about your data.',
    ]);
    expect(linesOf(text)[linesOf(text).indexOf(block[0] ?? '') - 1]).toBe('');
  });

  it('lists the findings of the slice table and ends them with the reminder', () => {
    const table: SliceTable = {
      column: 'region',
      rows: [],
      totalGroups: 2,
      hidden: 0,
      smallGroups: 0,
      gaps: { review: null, hold: null },
      findings: [
        'Large gap in the share sent to review: 40 percent for North against 10 percent for South, 4 times as often.',
        'No large gap in the share held between groups of 20 or more orders (5 percent to 6 percent).',
      ],
    };
    const text = buildSummary({ ...build({ capacity: null }), slices: table });
    expect(lines(text, 'Who is flagged, by region:', 4)).toEqual([
      'Who is flagged, by region:',
      ...table.findings,
      CHECK_BEFORE_SETTING,
    ]);
    const all = linesOf(text);
    expect(all[all.indexOf(CHECK_BEFORE_SETTING) + 1]).toBe('');
    expect(all[all.indexOf(CHECK_BEFORE_SETTING) + 2]).toBe(ASSUMED_COSTS_CAVEAT);
  });

  it('says when the groups are too small to compare', () => {
    const text = buildSummary(build({ capacity: null, withSlices: true }));
    expect(lines(text, 'Who is flagged, by region:', 3)).toEqual([
      'Who is flagged, by region:',
      'Too few groups with 20 or more scored orders to compare.',
      CHECK_BEFORE_SETTING,
    ]);
  });

  it('puts the optional sections in a fixed order', () => {
    const text = buildSummary(build({ withCurrentScore: true, withSlices: true }));
    const at = (needle: string): number => text.indexOf(needle);
    const order = [
      at('For every 1,000 orders'),
      at('Review capacity:'),
      at('Compared with your current score:'),
      at('Who is flagged, by region:'),
      at(ASSUMED_COSTS_CAVEAT),
    ];
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

describe('the capacity statements', () => {
  const statements = (capacity: CapacityInput | null, cheapest = true): string[] => {
    const input = build({ capacity });
    const summary = must(input.capacity);
    return capacityStatements(cheapest ? summary : { ...summary, cheapest: null }, ORDERS);
  };

  it('set the capacity beside the cheapest bands and the current bands', () => {
    expect(statements(CAPACITY)).toEqual(CAPACITY_LINES);
  });

  it('say so when the bands fit inside what the team can review', () => {
    const lines = statements({ ordersPerDay: 100, reviewsPerDay: 80 });
    expect(lines[0]).toBe(
      'Review capacity: 100 orders a day and 80 reviews a day (80 percent of orders).',
    );
    expect(lines[lines.length - 1]).toBe(
      'Your bands send 67 percent of orders to a person (review and hold), about 67 a day, within the 80 a day your team can review.',
    );
  });

  it('say so when the team can review more than arrives', () => {
    const lines = statements({ ordersPerDay: 100, reviewsPerDay: 250 });
    expect(lines.slice(0, 2)).toEqual([
      'Review capacity: 100 orders a day and 250 reviews a day (100 percent of orders).',
      'Your team can review more than arrives each day, so every order can be reviewed.',
    ]);
    expect(lines).toContain(
      'Reviewing only what your capacity allows (no hold band) costs $12,000 per 1,000 orders. Your bands cost $3,000 more than that.',
    );
    expect(lines).toContain('That capacity implies Review from 5 percent.');
  });

  it('suggest no threshold when the capacity covers no orders', () => {
    const lines = statements({ ordersPerDay: 100, reviewsPerDay: 0 });
    expect(lines[0]).toBe(
      'Review capacity: 100 orders a day and 0 reviews a day (0 percent of orders).',
    );
    expect(lines[1]).toContain('review 0 percent of orders and catch 0 percent of fraud');
    expect(lines.some((line) => line.startsWith('That capacity implies'))).toBe(false);
    expect(lines[lines.length - 1]).toBe(
      'Your bands send 67 percent of orders to a person (review and hold), about 67 a day, 67 a day more than your team can review.',
    );
  });

  it('leave the cheapest bands out of the comparison when there are none', () => {
    expect(statements(CAPACITY, false)[1]).toBe(
      'At your capacity you would review 30 percent of orders and catch 25 percent of fraud.',
    );
  });
});

describe('the review share two scores are compared at', () => {
  it('is what the bands send to a person, when they send anyone', () => {
    expect(compareShare(0.2, 0.1)).toEqual({ share: 0.2, basis: 'bands' });
  });

  it('is the review capacity when the bands send nobody, then a small default', () => {
    expect(FALLBACK_COMPARE_SHARE).toBe(0.05);
    expect(compareShare(0, 0.1)).toEqual({ share: 0.1, basis: 'capacity' });
    expect(compareShare(0, null)).toEqual({ share: FALLBACK_COMPARE_SHARE, basis: 'fallback' });
    expect(compareShare(0, 0)).toEqual({ share: FALLBACK_COMPARE_SHARE, basis: 'fallback' });
    expect(compareShare(NaN, NaN)).toEqual({ share: FALLBACK_COMPARE_SHARE, basis: 'fallback' });
  });

  it('never goes above every order', () => {
    expect(compareShare(1.2, null)).toEqual({ share: 1, basis: 'bands' });
    expect(compareShare(0, 1.5)).toEqual({ share: 1, basis: 'capacity' });
  });
});

describe('the data behind the comparison with the current score', () => {
  const data = (baseRate = 0.4, rows: EvalRow[] = rowsOf(), task: EvalTask = TASK) =>
    currentScoreData(task, rows, TARGET, baseRate, COSTS);

  const fraudShare = (points: readonly BinaryPoint[]): number => {
    const weight = (point: BinaryPoint): number => point.weight ?? 1;
    const fraud = points
      .filter((point) => point.positive)
      .reduce((total, point) => total + weight(point), 0);
    return fraud / points.reduce((total, point) => total + weight(point), 0);
  };

  it('has nothing without a current score column', () => {
    expect(data(0.4, rowsOf(), makeSavedRun().task)).toBeNull();
  });

  it('has nothing when no order has a number in that column', () => {
    const rows = rowsOf().map((row) => ({
      ...row,
      record: { ...row.record, engine_score: 'n/a' },
    }));
    expect(data(0.4, rows)).toBeNull();
  });

  it('keeps the orders that have both scores and leaves out the rest', () => {
    const rows = rowsOf().map((row, index) =>
      index === 2 ? { ...row, record: { ...row.record, engine_score: null } } : row,
    );
    expect(must(data(0.4, rows)).paired).toBe(9);
    expect(must(data()).paired).toBe(10);
  });

  it('prices each score with its own cheapest bands', () => {
    const found = must(data());
    const model = must(found.modelCheapest);
    const current = must(found.currentCheapest);
    // Raw weights: the model holds 0.4 and above and reviews 0.11 up for $180, the current score
    // holds everything from 0.1 up, leaving only the lowest order approved, for $250.
    expect(model.policy).toEqual({ reviewFrom: 0.11, holdFrom: 0.4 });
    expect(model.outcome.cost.perCase * 1000).toBeCloseTo(18_000, 6);
    expect(current.policy).toEqual({ reviewFrom: 0.06, holdFrom: 0.1 });
    expect(current.outcome.cost.perCase * 1000).toBeCloseTo(25_000, 6);
  });

  it('re-weights both scores to the production fraud share, kept inside what the model accepts', () => {
    const found = must(data(0.04));
    expect(fraudShare(found.model)).toBeCloseTo(0.04, 12);
    expect(fraudShare(found.current)).toBeCloseTo(0.04, 12);
    expect(fraudShare(must(data(5)).model)).toBeCloseTo(0.999, 12);
  });

  it('stretches a current score outside 0 to 1 onto that range without changing the ranking', () => {
    const found = must(data(0.4, rowsOf(100)));
    expect(found.rescaled).toBe(true);
    const scores = found.current.map((point) => point.score);
    expect(Math.min(...scores)).toBeCloseTo(0, 12);
    expect(Math.max(...scores)).toBeCloseTo(1, 12);
    expect(recallAtReviewRate(found.current, 0.4)).toBeCloseTo(0.25, 12);
    expect(must(data()).rescaled).toBe(false);
  });

  it('finds the share of fraud each score catches at the same review share', () => {
    const at = compareAtShare(must(data()), { share: 0.4, basis: 'bands' });
    expect(at).toEqual({
      share: 0.4,
      basis: 'bands',
      modelRecall: expect.closeTo(0.5, 12),
      currentRecall: expect.closeTo(0.25, 12),
    });
  });
});

describe('the comparison with the current score in words', () => {
  const found = must(currentScoreData(TASK, rowsOf(), TARGET, 0.4, COSTS));
  const comparison = (overrides: Partial<ShareComparison> = {}): ShareComparison => ({
    share: 0.4,
    basis: 'bands',
    modelRecall: 0.5,
    currentRecall: 0.25,
    ...overrides,
  });

  it('says how much more fraud the model catches and how much cheaper its bands are', () => {
    expect(
      currentScoreWords(found, compareAtShare(found, { share: 0.4, basis: 'bands' }), ORDERS),
    ).toEqual({
      basis: 'Review share: 40 percent of orders, the share your bands send to a person.',
      recall:
        'The model catches 50 percent of fraud and your current score catches 25 percent: 25 percentage points more with the model.',
      cost: 'With the cheapest bands for each score, expected cost is $18,000 per 1,000 orders for the model (review from 11 percent, hold from 40 percent) and $25,000 for your current score (review from 6 percent, hold from 10 percent): $7,000 less with the model.',
      notes: [
        'Compared on the 10 orders that have both scores.',
        'Higher values of your current score are read as higher risk.',
        'This is on synthetic records and says nothing about your data.',
      ],
    });
  });

  it('says less with the model when the current score catches more', () => {
    const words = currentScoreWords(
      found,
      comparison({ modelRecall: 0.35, currentRecall: 0.5 }),
      ORDERS,
    );
    expect(words.recall).toBe(
      'The model catches 35 percent of fraud and your current score catches 50 percent: 15 percentage points less with the model.',
    );
  });

  it('treats under half a point as the same and says one point in the singular', () => {
    expect(
      currentScoreWords(found, comparison({ modelRecall: 0.5, currentRecall: 0.502 }), ORDERS)
        .recall,
    ).toBe(
      'The model catches 50 percent of fraud and your current score catches 50 percent: about the same.',
    );
    expect(
      currentScoreWords(found, comparison({ modelRecall: 0.51, currentRecall: 0.5 }), ORDERS)
        .recall,
    ).toBe(
      'The model catches 51 percent of fraud and your current score catches 50 percent: 1 percentage point more with the model.',
    );
  });

  it('leaves the recall sentence out when either score has no fraud to find', () => {
    const words = currentScoreWords(
      found,
      comparison({ modelRecall: null, currentRecall: null }),
      ORDERS,
    );
    expect(words.recall).toBeNull();
    expect(words.cost).toContain('expected cost is $18,000 per 1,000 orders');
  });

  it('says how the review share was chosen', () => {
    const basis = (value: ShareComparison['basis']): string =>
      currentScoreWords(
        found,
        comparison({ basis: value, share: value === 'fallback' ? 0.05 : 0.3 }),
        ORDERS,
      ).basis;
    expect(basis('capacity')).toBe(
      'Review share: 30 percent of orders, the share your review capacity covers.',
    );
    expect(basis('fallback')).toBe(
      'Review share: 5 percent of orders, a default, because your bands send nothing to a person.',
    );
  });

  it('adds a note when the current score had to be stretched onto 0 to 1', () => {
    const stretched = must(currentScoreData(TASK, rowsOf(100), TARGET, 0.4, COSTS));
    const words = currentScoreWords(
      stretched,
      compareAtShare(stretched, { share: 0.4, basis: 'bands' }),
      ORDERS,
    );
    expect(words.notes).toEqual([
      'Compared on the 10 orders that have both scores.',
      'Higher values of your current score are read as higher risk.',
      'Your current score was outside 0 to 1, so it was stretched onto that range to place thresholds. That does not change which orders rank highest.',
      'This is on synthetic records and says nothing about your data.',
    ]);
  });

  it('never calls the current score legacy or names its column', () => {
    const words = currentScoreWords(
      found,
      compareAtShare(found, { share: 0.4, basis: 'bands' }),
      ORDERS,
    );
    expect(JSON.stringify(words)).not.toMatch(/legacy|engine_score/i);
  });
});
