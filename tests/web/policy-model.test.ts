import { describe, expect, it } from 'vitest';
import {
  evaluatePolicy,
  optimizeBands,
  type BandPolicy,
  type BinaryPoint,
  type PolicyCosts,
} from '@shared/index';
import type { Noun } from '../../web/src/eval/results/text';
import {
  calibrationShareNote,
  calibrationView,
  capacityMarker,
  costChartData,
  currentReviewMarker,
  gainsSeries,
  operatingPoint,
  prSeries,
} from '../../web/src/tabs/policy/chartData';
import { BAND_OFF, ILLUSTRATIVE_COSTS } from '../../web/src/tabs/policy/defaults';
import {
  actionLabel,
  bandNotice,
  bandsText,
  capacityApplication,
  capacityApplicationNote,
  capacitySentence,
  capacityView,
  contextSentences,
  costContext,
  costOfOutcome,
  costReference,
  costsAreIllustrative,
  liveSummary,
  outcomeStatements,
  outcomeView,
  productionPoints,
  toPolicyCosts,
  totalRow,
  workloadOf,
} from '../../web/src/tabs/policy/policyModel';
import { dataNotice, runOptions, scoredWords } from '../../web/src/tabs/policy/runChoice';
import { countPoints } from '../../web/src/tabs/policy/scored';
import {
  basisNote,
  compareCost,
  costGap,
  formatCost,
  formatPerThousand,
  oneIn,
  percentText,
  percentWords,
  pointsWords,
  scoredCount,
} from '../../web/src/tabs/policy/text';
import { makeSavedRun } from '../helpers/savedRun';

const ORDERS: Noun = { one: 'order', many: 'orders' };

const fraud = (...scores: number[]): BinaryPoint[] =>
  scores.map((score) => ({ score, positive: true }));
const legit = (...scores: number[]): BinaryPoint[] =>
  scores.map((score) => ({ score, positive: false }));

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected a value');
  return value;
}

/*
 * Four fraud and six legitimate orders, small enough to price by hand. With the bands below
 * (review from 0.3, hold from 0.9):
 *   approve: fraud 0.2, legitimate 0.1 and 0.05
 *   review:  fraud 0.8 and 0.4, legitimate 0.6, 0.35 and 0.3
 *   hold:    fraud 0.95, legitimate 0.9
 */
const POINTS: BinaryPoint[] = [
  ...fraud(0.95, 0.8, 0.4, 0.2),
  ...legit(0.9, 0.6, 0.35, 0.3, 0.1, 0.05),
];
const COSTS: PolicyCosts = { missedFraud: 100, reviewCase: 10, falseHold: 50, reviewerRecall: 0.5 };
const BANDS: BandPolicy = { reviewFrom: 0.3, holdFrom: 0.9 };

function evaluate(points: BinaryPoint[], bands: BandPolicy) {
  return must(evaluatePolicy(points, bands, COSTS));
}

describe('scored order counts', () => {
  it('counts the classes and the share of fraud', () => {
    expect(countPoints(POINTS)).toEqual({
      scored: 10,
      positives: 4,
      negatives: 6,
      prevalence: 0.4,
      status: 'ready',
      smallSample: true,
    });
  });

  it('calls fewer than 50 scored orders a small sample', () => {
    expect(
      countPoints([...fraud(...Array(24).fill(0.5)), ...legit(...Array(25).fill(0.5))]).smallSample,
    ).toBe(true);
    expect(
      countPoints([...fraud(...Array(25).fill(0.5)), ...legit(...Array(25).fill(0.5))]).smallSample,
    ).toBe(false);
  });

  it('knows when there is nothing to price', () => {
    expect(countPoints([])).toMatchObject({ scored: 0, prevalence: null, status: 'no-rows' });
    expect(countPoints(fraud(0.9, 0.8)).status).toBe('one-class');
    expect(countPoints(legit(0.1)).status).toBe('one-class');
  });
});

describe('production points', () => {
  it('re-weights fraud to the production share and keeps the total', () => {
    const weighted = productionPoints(POINTS, 0.04);
    const weights = (positive: boolean): number[] =>
      weighted.filter((point) => point.positive === positive).map((point) => point.weight ?? 0);
    for (const weight of weights(true)) expect(weight).toBeCloseTo(0.1, 12);
    for (const weight of weights(false)) expect(weight).toBeCloseTo(1.6, 12);
    expect(weighted.reduce((total, point) => total + (point.weight ?? 0), 0)).toBeCloseTo(10, 12);
  });

  it('keeps the base rate inside what the model accepts', () => {
    expect(productionPoints(POINTS, 5)).toEqual(productionPoints(POINTS, 0.999));
    expect(productionPoints(POINTS, 0)).toEqual(productionPoints(POINTS, 0.0001));
    expect(productionPoints(POINTS, NaN)).toEqual(productionPoints(POINTS, 0.01));
  });

  it('has nothing to weight when only one class is present', () => {
    expect(productionPoints(fraud(0.9, 0.8), 0.01)).toEqual([]);
    expect(productionPoints(legit(0.1, 0.2), 0.01)).toEqual([]);
    expect(productionPoints([], 0.01)).toEqual([]);
  });
});

describe('what the bands cost', () => {
  it('prices the bands by hand on the tiny data set', () => {
    const view = outcomeView(evaluate(POINTS, BANDS));
    // missed fraud: 100 * (1 approved + 0.5 * 2 reviewed) = 200; reviews: 10 * 5 = 50; held legitimate: 50 * 1 = 50
    expect(view.costPerThousand).toBeCloseTo(30000, 6);
    expect(view.costParts.missedFraud).toBeCloseTo(20000, 6);
    expect(view.costParts.review).toBeCloseTo(5000, 6);
    expect(view.costParts.falseHold).toBeCloseTo(5000, 6);
  });

  it('re-weights to the production share before pricing', () => {
    const weighted = productionPoints(POINTS, 0.04);
    const view = outcomeView(evaluate(weighted, BANDS));
    // fraud weighs 0.1 and legitimate 1.6: missed 100 * 0.2 = 20, reviews 10 * 5 = 50, held legitimate 50 * 1.6 = 80
    expect(view.costPerThousand).toBeCloseTo(15000, 6);
    expect(view.costParts.missedFraud).toBeCloseTo(2000, 6);
    expect(view.costParts.review).toBeCloseTo(5000, 6);
    expect(view.costParts.falseHold).toBeCloseTo(8000, 6);
  });

  it('shows the three bands per 1,000 orders', () => {
    const view = outcomeView(evaluate(POINTS, BANDS));
    expect(view.rows.map((row) => row.action)).toEqual(['approve', 'review', 'hold']);
    expect(view.rows.map((row) => Math.round(row.perThousand))).toEqual([300, 500, 200]);
    expect(view.rows.map((row) => Math.round(row.fraudPerThousand))).toEqual([100, 200, 100]);
    expect(view.rows.map((row) => Math.round(row.legitimatePerThousand))).toEqual([200, 300, 100]);
    expect(view.fraudCaughtPerThousand).toBeCloseTo(200, 6);
    expect(view.fraudMissedPerThousand).toBeCloseTo(200, 6);
    expect(view.legitimateHeldPerThousand).toBeCloseTo(100, 6);
    expect(view.fraudCaughtShare).toBeCloseTo(0.5, 12);
    expect(view.legitimateHeldShare).toBeCloseTo(1 / 6, 12);
    expect(view.reviewFraudShare).toBeCloseTo(0.4, 12);
    expect(view.holdFraudShare).toBeCloseTo(0.5, 12);
    const total = totalRow(view.rows);
    expect(total.perThousand).toBeCloseTo(1000, 6);
    expect(total.share).toBeCloseTo(1, 12);
    expect(total.fraudPerThousand).toBeCloseTo(400, 6);
    expect(total.legitimatePerThousand).toBeCloseTo(600, 6);
  });

  it('prices a capacity outcome the same way evaluatePolicy prices a policy', () => {
    const outcome = evaluate(POINTS, BANDS);
    const cost = costOfOutcome(outcome, COSTS);
    expect(cost.total).toBeCloseTo(outcome.cost.total, 9);
    expect(cost.perCase).toBeCloseTo(outcome.cost.perCase, 12);
    expect(
      costOfOutcome(outcome, { missedFraud: -5, reviewCase: NaN, falseHold: 50 }).total,
    ).toBeCloseTo(50, 9);
  });

  it('says it in words, one line per figure', () => {
    const view = outcomeView(evaluate(POINTS, BANDS));
    expect(outcomeStatements(view, ORDERS)).toEqual([
      { term: 'Fraud caught', value: '200 per 1,000 orders, 50 percent of fraud' },
      { term: 'Fraud missed', value: '200 per 1,000 orders' },
      {
        term: 'Legitimate orders held',
        value: '100 per 1,000 orders, 16.7 percent of legitimate orders',
      },
      { term: 'Share of the review queue that is fraud', value: '40 percent' },
      { term: 'Share of held orders that is fraud', value: '50 percent' },
      {
        term: 'Expected cost',
        value:
          '$30,000 per 1,000 orders ($20,000 for missed fraud, $5,000 for reviews and $5,000 for held legitimate orders)',
      },
    ]);
    expect(liveSummary(BANDS, view, ORDERS)).toBe(
      'Bands: review from 30 percent, hold from 90 percent. Per 1,000 orders: 300 approved, 500 reviewed, 200 held. Fraud caught: 200 (50 percent of fraud). Expected cost: $30,000 per 1,000 orders.',
    );
  });

  it('says so when nobody is reviewed or held', () => {
    const view = outcomeView(evaluate(POINTS, { reviewFrom: BAND_OFF, holdFrom: BAND_OFF }));
    const statements = new Map(
      outcomeStatements(view, ORDERS).map(({ term, value }) => [term, value]),
    );
    expect(statements.get('Share of the review queue that is fraud')).toBe(
      'No orders are reviewed',
    );
    expect(statements.get('Share of held orders that is fraud')).toBe('No orders are held');
    expect(view.reviewFraudShare).toBeNull();
    expect(view.holdFraudShare).toBeNull();
  });

  it('puts the cost next to approving everything, reviewing everything and the cheapest bands', () => {
    const weighted = productionPoints(POINTS, 0.04);
    const current = evaluate(weighted, BANDS);
    const reference = must(costReference(weighted, COSTS));
    expect(reference.approveAll.cost.perCase * 1000).toBeCloseTo(4000, 6);
    expect(reference.reviewAll.cost.perCase * 1000).toBeCloseTo(12000, 6);
    // at 4 percent fraud a review costs more than it saves, so the cheapest bands only hold the top fraud
    const cheapest = must(optimizeBands(weighted, COSTS));
    expect(cheapest.policy).toEqual({ reviewFrom: 0.91, holdFrom: 0.95 });
    expect(cheapest.outcome.cost.perCase * 1000).toBeCloseTo(3000, 6);

    const context = costContext(current, reference, cheapest);
    expect(context.approveAll.comparison).toBe('$11,000 more than approving every order');
    expect(context.reviewAll.comparison).toBe('$3,000 more than reviewing every order');
    expect(must(context.cheapest).comparison).toBe('$12,000 more than the cheapest bands');
    expect(contextSentences(context, ORDERS)).toEqual([
      'Approving every order costs $4,000 per 1,000 orders. Your bands cost $11,000 more than approving every order.',
      'Reviewing every order costs $12,000 per 1,000 orders. Your bands cost $3,000 more than reviewing every order.',
      'The cheapest bands (review from 91 percent, hold from 95 percent) cost $3,000 per 1,000 orders. Your bands cost $12,000 more than the cheapest bands.',
    ]);
  });

  it('leaves out the cheapest bands when there are none, and has no reference without both classes', () => {
    const weighted = productionPoints(POINTS, 0.04);
    const context = costContext(
      evaluate(weighted, BANDS),
      must(costReference(weighted, COSTS)),
      null,
    );
    expect(context.cheapest).toBeNull();
    expect(contextSentences(context, ORDERS)).toHaveLength(2);
    expect(costReference([], COSTS)).toBeNull();
    expect(costReference(productionPoints(fraud(0.9, 0.8), 0.01), COSTS)).toBeNull();
  });

  it('prices the empty review band exactly like having no review band', () => {
    for (const reviewFrom of [0.9, 0.95, BAND_OFF]) {
      const outcome = evaluate(POINTS, { reviewFrom, holdFrom: 0.9 });
      expect(outcome.bands.review.count).toBe(0);
      expect(outcome.cost.total).toBe(
        evaluate(POINTS, { reviewFrom: BAND_OFF, holdFrom: 0.9 }).cost.total,
      );
    }
  });
});

describe('the two thresholds in words', () => {
  it('has nothing to say about ordinary bands', () => {
    expect(bandNotice(BANDS)).toEqual({ kind: 'ok', message: null });
    expect(bandsText(BANDS)).toBe('review from 30 percent, hold from 90 percent');
  });

  it('says the review band is empty when Hold from is not above Review from, and moves nothing', () => {
    for (const reviewFrom of [0.9, 0.95]) {
      const bands = { reviewFrom, holdFrom: 0.9 };
      const notice = bandNotice(bands);
      expect(notice.kind).toBe('review-empty');
      expect(notice.message).toContain(
        'The review band is empty: Hold from (90 percent) is not above Review from',
      );
      expect(bandsText(bands)).toBe('no review, hold from 90 percent');
      expect(bands).toEqual({ reviewFrom, holdFrom: 0.9 });
    }
  });

  it('calls an empty review band the cheapest answer, not a slip, when the bands are the cheapest bands', () => {
    const cheapest = { reviewFrom: 0.9, holdFrom: 0.9 };
    const notice = bandNotice(cheapest, cheapest);
    expect(notice.kind).toBe('cheapest-no-review');
    expect(notice.message).toContain('the cheapest bands send no order to review');
    expect(bandNotice({ reviewFrom: 0.9 + 1e-12, holdFrom: 0.9 }, cheapest).kind).toBe(
      'cheapest-no-review',
    );
    expect(bandNotice({ reviewFrom: 0.95, holdFrom: 0.9 }, cheapest).kind).toBe('review-empty');
    const none = { reviewFrom: BAND_OFF, holdFrom: BAND_OFF };
    expect(bandNotice(none, none).kind).toBe('cheapest-no-review');
    expect(bandNotice(none, cheapest).kind).toBe('all-off');
    expect(bandNotice(BANDS, BANDS)).toEqual({ kind: 'ok', message: null });
  });

  it('explains each way a band can be switched off', () => {
    expect(bandNotice({ reviewFrom: BAND_OFF, holdFrom: 0.9 })).toEqual({
      kind: 'review-empty',
      message:
        'Review from is Off, so no order goes to a person for review. Orders from Hold from (90 percent) up are held and the rest are approved.',
    });
    expect(bandNotice({ reviewFrom: 0.3, holdFrom: BAND_OFF })).toEqual({
      kind: 'hold-off',
      message:
        'Hold from is Off, so no shipment is paused. Orders from 30 percent up are reviewed and the rest are approved.',
    });
    expect(bandNotice({ reviewFrom: BAND_OFF, holdFrom: BAND_OFF })).toEqual({
      kind: 'all-off',
      message: 'Both bands are off, so every order is approved.',
    });
    expect(bandsText({ reviewFrom: 0.3, holdFrom: BAND_OFF })).toBe(
      'review from 30 percent, no hold',
    );
    expect(bandsText({ reviewFrom: BAND_OFF, holdFrom: BAND_OFF })).toBe('approve every order');
  });
});

describe('review capacity', () => {
  it('reviews the best-scoring share of orders', () => {
    const view = must(capacityView({ ordersPerDay: 100, reviewsPerDay: 30 }, POINTS, COSTS));
    expect(view).toMatchObject({
      requestedShare: 0.3,
      share: 0.3,
      overVolume: false,
      reviewFrom: 0.8,
      suggestedReviewFrom: 0.8,
    });
    // the top three scores (0.95, 0.9, 0.8) hold two fraud, and the reviewer catches half of them
    expect(view.outcome.recall).toBeCloseTo(0.25, 12);
    expect(view.cost.total).toBeCloseTo(330, 9);
    expect(view.cost.perCase).toBeCloseTo(33, 9);
  });

  it('reviews everything when the team could review more than arrives', () => {
    const view = must(capacityView({ ordersPerDay: 100, reviewsPerDay: 250 }, POINTS, COSTS));
    expect(view.overVolume).toBe(true);
    expect(view.requestedShare).toBe(2.5);
    expect(view.share).toBe(1);
    expect(view.outcome.shares.review).toBe(1);
    expect(view.reviewFrom).toBe(0.05);
  });

  it('reviews nobody when there is no capacity, whatever was typed', () => {
    for (const reviewsPerDay of [0, -5, NaN]) {
      const view = must(capacityView({ ordersPerDay: 100, reviewsPerDay }, POINTS, COSTS));
      expect(view.reviewsPerDay).toBe(0);
      expect(view.share).toBe(0);
      expect(view.reviewFrom).toBeNull();
      expect(view.suggestedReviewFrom).toBeNull();
    }
  });

  it('has no answer without orders per day or without both classes', () => {
    for (const ordersPerDay of [0, -1, NaN, Infinity]) {
      expect(capacityView({ ordersPerDay, reviewsPerDay: 30 }, POINTS, COSTS)).toBeNull();
    }
    expect(capacityView({ ordersPerDay: 100, reviewsPerDay: 30 }, [], COSTS)).toBeNull();
    expect(
      capacityView(
        { ordersPerDay: 100, reviewsPerDay: 30 },
        productionPoints(legit(0.1, 0.2), 0.01),
        COSTS,
      ),
    ).toBeNull();
  });

  it('counts held orders as work for a person', () => {
    const outcome = evaluate(POINTS, BANDS);
    const busy = workloadOf(outcome, { ordersPerDay: 1000, reviewsPerDay: 150 });
    expect(busy.personShare).toBeCloseTo(0.7, 12);
    expect(busy.perDay).toBeCloseTo(700, 9);
    expect(busy.capacityPerDay).toBe(150);
    expect(busy.overBy).toBeCloseTo(550, 9);
    expect(workloadOf(outcome, { ordersPerDay: 100, reviewsPerDay: 90 }).overBy).toBe(0);
  });

  it('applies the capacity as the review band and leaves Hold from where it is', () => {
    const view = must(capacityView({ ordersPerDay: 100, reviewsPerDay: 30 }, POINTS, COSTS));
    const application = capacityApplication(view, BANDS, POINTS, COSTS);
    expect(application.kind).toBe('ready');
    if (application.kind !== 'ready') return;
    expect(application.policy).toEqual({ reviewFrom: 0.8, holdFrom: 0.9 });
    expect(application.personShare).toBeCloseTo(0.3, 12);
    expect(application.overCapacity).toBe(false);
    expect(capacityApplicationNote(application, view, ORDERS)).toBeNull();
  });

  it('says why the capacity cannot be applied', () => {
    const view = must(capacityView({ ordersPerDay: 100, reviewsPerDay: 30 }, POINTS, COSTS));
    expect(capacityApplication(view, { reviewFrom: 0.3, holdFrom: 0.5 }, POINTS, COSTS)).toEqual({
      kind: 'unavailable',
      reason:
        'Your capacity implies Review from 80 percent, which is not below Hold from (50 percent). Raise Hold from first, or set it to Off.',
    });
    const withoutHold = capacityApplication(
      view,
      { reviewFrom: 0.3, holdFrom: BAND_OFF },
      POINTS,
      COSTS,
    );
    expect(withoutHold.kind === 'ready' && withoutHold.policy).toEqual({
      reviewFrom: 0.8,
      holdFrom: BAND_OFF,
    });
    const none = must(capacityView({ ordersPerDay: 100, reviewsPerDay: 0 }, POINTS, COSTS));
    expect(capacityApplication(none, BANDS, POINTS, COSTS)).toEqual({
      kind: 'unavailable',
      reason: 'Your capacity covers no orders, so there is no threshold to copy.',
    });
  });

  it('warns when a tie in scores makes the applied band send more orders to a person than capacity allows', () => {
    const tied = [...fraud(0.8, 0.8, 0.1, 0.1), ...legit(0.8, 0.8, 0.8, 0.1, 0.1, 0.1)];
    const view = must(capacityView({ ordersPerDay: 100, reviewsPerDay: 20 }, tied, COSTS));
    const application = capacityApplication(
      view,
      { reviewFrom: 0.5, holdFrom: BAND_OFF },
      tied,
      COSTS,
    );
    expect(application.kind === 'ready' && application.personShare).toBeCloseTo(0.5, 12);
    expect(application.kind === 'ready' && application.overCapacity).toBe(true);
    expect(capacityApplicationNote(application, view, ORDERS)).toBe(
      'Applying this would send 50 percent of orders to a person (review and hold), above the 20 percent your team can review.',
    );
  });

  it('compares the capacity with the cheapest bands in one sentence', () => {
    const view = must(capacityView({ ordersPerDay: 100, reviewsPerDay: 30 }, POINTS, COSTS));
    expect(capacitySentence(view, null, ORDERS)).toBe(
      'At your capacity you would review 30 percent of orders and catch 25 percent of fraud.',
    );
    // holding every order from 0.4 up (3 fraud, 2 legitimate) and reviewing the 3 below it costs 50 + 30 + 100 = 180
    const cheapest = must(optimizeBands(POINTS, COSTS));
    expect(cheapest.policy).toEqual({ reviewFrom: 0.11, holdFrom: 0.4 });
    expect(cheapest.outcome.cost.total).toBeCloseTo(180, 9);
    expect(capacitySentence(view, cheapest, ORDERS)).toBe(
      'At your capacity you would review 30 percent of orders and catch 25 percent of fraud; the cheapest bands review 30 percent and hold 50 percent, and catch 88 percent of fraud.',
    );
  });
});

describe('costs', () => {
  it('knows whether the placeholder costs are still in use', () => {
    const placeholders = { ...ILLUSTRATIVE_COSTS };
    expect(costsAreIllustrative(placeholders)).toBe(true);
    expect(costsAreIllustrative({ ...placeholders, reviewCase: 9 })).toBe(false);
    expect(costsAreIllustrative({ ...placeholders, reviewerRecall: 0.8 })).toBe(false);
    expect(toPolicyCosts(placeholders)).toEqual(placeholders);
  });

  it('names the three actions with what they mean', () => {
    expect(actionLabel('approve')).toBe('Approve (let it through)');
    expect(actionLabel('review')).toBe('Review (a person looks)');
    expect(actionLabel('hold')).toBe('Hold (pause the shipment until a person verifies)');
  });
});

describe('chart data', () => {
  it('prices every single review threshold per 1,000 orders and finds the cheapest', () => {
    const data = must(costChartData(POINTS, COSTS));
    const points = must(data.series[0]).points;
    expect(points).toHaveLength(101);
    expect(must(points[0]).x).toBe(0);
    expect(must(points[0]).y).toBeCloseTo(30000, 6);
    expect(must(points[100]).x).toBe(1);
    expect(must(points[100]).y).toBeCloseTo(40000, 6);
    // reviewing everything from 0.11 up leaves only the two lowest-scoring legitimate orders approved
    expect(data.optimum.threshold).toBe(0.11);
    expect(data.optimum.cost).toBeCloseTo(28000, 6);
    expect(data.optimum.label).toBe('Cheapest: 11%');
    expect(Math.min(...points.map((point) => point.y))).toBeCloseTo(data.optimum.cost, 6);
  });

  it('has no cost curve without scored orders', () => {
    expect(costChartData([], COSTS)).toBeNull();
  });

  it('marks the review threshold only when it is on the chart', () => {
    expect(currentReviewMarker(0.3)).toEqual({ threshold: 0.3, label: 'Review from 30%' });
    expect(currentReviewMarker(0.125)).toEqual({ threshold: 0.125, label: 'Review from 12.5%' });
    expect(currentReviewMarker(1)).toEqual({ threshold: 1, label: 'Review from 100%' });
    expect(currentReviewMarker(BAND_OFF)).toBeUndefined();
    expect(currentReviewMarker(-0.1)).toBeUndefined();
    expect(currentReviewMarker(NaN)).toBeUndefined();
  });

  it('draws gains from the origin to all the fraud, riskiest first', () => {
    const points = must(gainsSeries(POINTS)[0]).points;
    expect(must(points[0])).toEqual({ x: 0, y: 0 });
    expect(must(points[points.length - 1])).toEqual({ x: 1, y: 1 });
    // the top three orders (0.95, 0.9, 0.8) hold two of the four fraud
    const topThree = points.find((point) => Math.abs(point.x - 0.3) < 1e-9);
    expect(must(topThree).y).toBeCloseTo(0.5, 12);
    expect(gainsSeries(legit(0.1, 0.2))).toEqual([]);
    expect(gainsSeries([])).toEqual([]);
  });

  it('draws precision against recall and leaves it out for one class', () => {
    const points = must(prSeries(POINTS)[0]).points;
    expect(must(points[0])).toEqual({ x: 0, y: 1 });
    // from 0.3 up: 3 of 4 fraud found, 3 of 7 flagged orders are fraud
    expect(
      points.some((point) => Math.abs(point.x - 0.75) < 1e-9 && Math.abs(point.y - 3 / 7) < 1e-9),
    ).toBe(true);
    expect(prSeries(legit(0.1, 0.2))).toEqual([]);
    expect(prSeries(fraud(0.9))).toEqual([]);
  });

  it('places the current bands on the precision and recall curve', () => {
    const at = must(operatingPoint(POINTS, BANDS));
    expect(at.recall).toBeCloseTo(0.75, 12);
    expect(at.precision).toBeCloseTo(3 / 7, 12);
    expect(at.label).toBe('Your bands: from 30%');
    const holdOnly = must(operatingPoint(POINTS, { reviewFrom: BAND_OFF, holdFrom: 0.9 }));
    expect(holdOnly.recall).toBeCloseTo(0.25, 12);
    expect(holdOnly.precision).toBeCloseTo(0.5, 12);
    expect(operatingPoint(POINTS, { reviewFrom: BAND_OFF, holdFrom: BAND_OFF })).toBeUndefined();
    expect(operatingPoint(POINTS, { reviewFrom: 0.99, holdFrom: BAND_OFF })).toBeUndefined();
    expect(operatingPoint(legit(0.1, 0.2), BANDS)).toBeUndefined();
  });

  it('marks the review capacity only when it is a share of orders', () => {
    expect(capacityMarker(0.2)).toEqual({ share: 0.2, label: 'Review capacity: 20%' });
    expect(capacityMarker(0)).toEqual({ share: 0, label: 'Review capacity: 0%' });
    expect(capacityMarker(1)).toEqual({ share: 1, label: 'Review capacity: 100%' });
    for (const share of [null, NaN, 1.5, -0.1]) expect(capacityMarker(share)).toBeUndefined();
  });

  it('says in words what a score of about 30 percent has meant in this run', () => {
    const points = [...fraud(...Array(5).fill(0.3)), ...legit(...Array(5).fill(0.3))];
    const view = must(calibrationView(points, ORDERS));
    expect(view.example).toBe(
      'When the model says about 30 percent, about 50 percent of those 10 orders were fraud in this run.',
    );
    expect(view.error).toBe(
      'Expected calibration error is 20 percentage points: on average, the probability the model states is that far from the share of orders that were fraud.',
    );
    expect(view.bins).toEqual([{ predicted: expect.closeTo(0.3, 12), count: 10 }]);
    expect(must(view.series[0]).points).toEqual([{ x: expect.closeTo(0.3, 12), y: 0.5 }]);
  });

  it('uses the bin nearest to 30 percent, and speaks of a single order as one order', () => {
    const two = must(
      calibrationView([...fraud(0.1, 0.1, 0.1), ...legit(0.1, 0.1), ...fraud(0.9)], ORDERS),
    );
    expect(two.example).toBe(
      'When the model says about 10 percent, about 60 percent of those 5 orders were fraud in this run.',
    );
    const single = must(calibrationView([...fraud(0.3), ...legit(0.9)], ORDERS));
    expect(single.example).toBe(
      'When the model says about 30 percent, the 1 order scored near that was fraud in this run.',
    );
    const notFraud = must(calibrationView([...legit(0.3), ...fraud(0.9)], ORDERS));
    expect(notFraud.example).toBe(
      'When the model says about 30 percent, the 1 order scored near that was not fraud in this run.',
    );
    expect(calibrationView([], ORDERS)).toBeNull();
  });

  it('says that calibration does not move with the fraud share, and when that matters', () => {
    const base =
      'This chart uses the orders as scored in this run, so it does not change with the fraud share you set above.';
    expect(calibrationShareNote(0.27, 0.01)).toBe(
      `${base} This run is 27 percent fraud and your production share is 1 percent, so in production the same score would usually mean a lower chance of fraud.`,
    );
    expect(calibrationShareNote(0.01, 0.27)).toBe(
      `${base} This run is 1 percent fraud and your production share is 27 percent, so in production the same score would usually mean a higher chance of fraud.`,
    );
    for (const [run, production] of [
      [0.01, 0.012],
      [null, 0.01],
      [0, 0.01],
    ] as const) {
      expect(calibrationShareNote(run, production)).toBe(base);
    }
  });
});

describe('choosing a run', () => {
  it('names a run by its label, how many orders it has and how it was made', () => {
    expect(runOptions([makeSavedRun()])).toEqual([
      { id: 'run-1', label: 'Baseline, 2 orders, Recorded replay' },
    ]);
    const options = runOptions([
      makeSavedRun(),
      makeSavedRun({ id: 'run-2', label: 'Candidate', mode: 'live' }),
    ]);
    expect(options.map((option) => option.label)).toEqual([
      'Baseline, 2 orders, Recorded replay',
      'Candidate, 2 orders, Live calls',
    ]);
  });

  it('tells apart runs that would read the same', () => {
    const later = runOptions([
      makeSavedRun(),
      makeSavedRun({ id: 'run-2', createdAt: '2026-02-20T10:00:00.000Z' }),
    ]);
    expect(new Set(later.map((option) => option.label)).size).toBe(2);
    for (const option of later)
      expect(option.label.startsWith('Baseline, 2 orders, Recorded replay, ')).toBe(true);
    const sameTime = runOptions([makeSavedRun(), makeSavedRun({ id: 'run-2' })]);
    expect(sameTime.map((option) => option.label.split(', ').slice(-1)[0])).toEqual([
      'run 1',
      'run 2',
    ]);
  });

  it('says what was scored and what was left out', () => {
    const counts = countPoints(POINTS);
    expect(scoredWords(counts, 10, ORDERS)).toBe(
      'Scored: 10 orders, 4 fraud and 6 legitimate (40 percent fraud in this run).',
    );
    expect(scoredWords(counts, 12, ORDERS)).toBe(
      'Scored: 10 orders, 4 fraud and 6 legitimate (40 percent fraud in this run). Left out: 2 orders (failed, or no label for this question).',
    );
    expect(scoredWords(countPoints([]), 3, ORDERS)).toBe(
      'No orders in this run have both a score and a label for this question.',
    );
  });

  it('blocks a run with nothing or only one class to price, and warns about a small sample', () => {
    expect(dataNotice(countPoints([]), ORDERS)).toMatchObject({
      kind: 'blocked',
      title: 'No scored orders',
    });
    const onlyFraud = must(dataNotice(countPoints(fraud(0.9, 0.8)), ORDERS));
    expect(onlyFraud).toMatchObject({
      kind: 'blocked',
      title: 'Needs both fraud and legitimate orders',
    });
    expect(onlyFraud.body).toContain('is fraud');
    expect(onlyFraud.body).toContain('there are no legitimate orders to let through');
    const onlyLegitimate = must(dataNotice(countPoints(legit(0.1, 0.2)), ORDERS));
    expect(onlyLegitimate.body).toContain('is legitimate');
    expect(onlyLegitimate.body).toContain('there is no fraud to catch');
    expect(dataNotice(countPoints(POINTS), ORDERS)).toMatchObject({
      kind: 'caution',
      title: 'Only 10 orders scored',
    });
    const fifty = countPoints([...fraud(...Array(25).fill(0.5)), ...legit(...Array(25).fill(0.5))]);
    expect(dataNotice(fifty, ORDERS)).toBeNull();
  });
});

describe('number and money wording', () => {
  it('says what the figures rest on', () => {
    expect(scoredCount(1, ORDERS)).toBe('1 scored order');
    expect(scoredCount(100, ORDERS)).toBe('100 scored orders');
    expect(basisNote(100, ORDERS, 0.01)).toBe(
      'These figures are on the 100 scored orders in this run, at your costs, re-weighted to 1 percent fraud. They are not measurements of your own traffic.',
    );
  });

  it('writes shares for a table cell and for a sentence', () => {
    expect(percentText(0.12)).toBe('12%');
    expect(percentText(0.5, 1)).toBe('50%');
    expect(percentText(0.005, 1)).toBe('0.5%');
    for (const share of [null, undefined, NaN]) expect(percentText(share)).toBe('n/a');
    expect(percentWords(0.5)).toBe('50 percent');
    expect(percentWords(1 / 6, 1)).toBe('16.7 percent');
    expect(percentWords(0.0004, 1)).toBe('under 0.1 percent');
    expect(percentWords(0.9996, 1)).toBe('over 99.9 percent');
    expect(percentWords(null)).toBe('n/a');
    expect(pointsWords(0.035)).toBe('3.5 percentage points');
    expect(pointsWords(0.01)).toBe('1 percentage point');
    expect(pointsWords(-0.02)).toBe('2 percentage points');
  });

  it('writes money and orders per 1,000', () => {
    expect(formatCost(30000)).toBe('$30,000');
    expect(formatCost(250)).toBe('$250');
    expect(formatCost(12.5)).toBe('$12.50');
    expect(formatCost(0)).toBe('$0');
    expect(formatCost(-0)).toBe('$0');
    expect(formatCost(1_250_000)).toBe('$1.25M');
    expect(formatCost(-5000)).toBe('-$5,000');
    expect(formatCost(NaN)).toBe('–');
    expect(formatCost(null)).toBe('–');
    expect(formatPerThousand(300)).toBe('300');
    expect(formatPerThousand(1234)).toBe('1,234');
    expect(formatPerThousand(12.34)).toBe('12.3');
    expect(formatPerThousand(0.04)).toBe('under 0.1');
    expect(formatPerThousand(0)).toBe('0');
    expect(formatPerThousand(null)).toBe('–');
    expect(oneIn(0.25)).toBe('1 in 4');
    expect(oneIn(0)).toBeNull();
    expect(oneIn(null)).toBeNull();
  });

  it('compares two costs and ignores a difference that is only rounding', () => {
    expect(compareCost(1000, 1250, 'approving every order')).toBe(
      '$250 less than approving every order',
    );
    expect(compareCost(1250, 1000, 'approving every order')).toBe(
      '$250 more than approving every order',
    );
    expect(compareCost(100, 100.2, 'x')).toBe('about the same as x');
    expect(costGap(1_000_000, 1_000_900)).toEqual({ kind: 'same' });
    expect(costGap(1000, 1250)).toEqual({ kind: 'less', amount: 250 });
  });
});
