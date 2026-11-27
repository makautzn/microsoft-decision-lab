import {
  capacityPolicy,
  evaluatePolicy,
  optimizeBands,
  reweightPoints,
  type BandOutcome,
  type BandPolicy,
  type BinaryPoint,
  type CapacityOutcome,
  type OptimizedBands,
  type PolicyCosts,
  type PolicyOutcome,
} from '@shared/index';
import type { Noun } from '../../eval/results/text';
import { BAND_OFF, DEFAULT_BASE_RATE, ILLUSTRATIVE_COSTS } from './defaults';
import { clampBaseRate, describeValue, floorThreshold } from './fields';
import type { ScopeDefaults } from './policyStore';
import { compareCost, formatCost, formatPerThousand, percentWords } from './text';

export type BandAction = 'approve' | 'review' | 'hold';

export const BAND_ACTIONS: readonly BandAction[] = ['approve', 'review', 'hold'];

export const ACTION_NAME: Record<BandAction, string> = {
  approve: 'Approve',
  review: 'Review',
  hold: 'Hold',
};

export const ACTION_MEANING: Record<BandAction, string> = {
  approve: 'let it through',
  review: 'a person looks',
  hold: 'pause the shipment until a person verifies',
};

export const actionLabel = (action: BandAction): string =>
  `${ACTION_NAME[action]} (${ACTION_MEANING[action]})`;

/** The four cost fields as the person typed them, already validated. */
export interface CostFields {
  missedFraud: number;
  reviewCase: number;
  falseHold: number;
  reviewerRecall: number;
}

export function toPolicyCosts(values: CostFields): PolicyCosts {
  return {
    missedFraud: values.missedFraud,
    reviewCase: values.reviewCase,
    falseHold: values.falseHold,
    reviewerRecall: values.reviewerRecall,
  };
}

/** True while the four costs are still the placeholders the tab starts with. */
export function costsAreIllustrative(values: CostFields): boolean {
  return (
    values.missedFraud === ILLUSTRATIVE_COSTS.missedFraud &&
    values.reviewCase === ILLUSTRATIVE_COSTS.reviewCase &&
    values.falseHold === ILLUSTRATIVE_COSTS.falseHold &&
    values.reviewerRecall === ILLUSTRATIVE_COSTS.reviewerRecall
  );
}

/** The scored orders re-weighted to the production fraud share. Empty when that is impossible (one class only). */
export function productionPoints(points: readonly BinaryPoint[], baseRate: number): BinaryPoint[] {
  return reweightPoints(points, clampBaseRate(baseRate));
}

/**
 * What a run starts from: the dataset's suggested fraud share (1 percent when it has none) and the cheapest
 * bands for these points at that share and the costs in force.
 */
export function scopeDefaults(
  points: readonly BinaryPoint[],
  suggestedRate: number | null,
): ScopeDefaults {
  return {
    baseRate: suggestedRate ?? DEFAULT_BASE_RATE,
    bandsFor: (values) =>
      optimizeBands(productionPoints(points, values.baseRate), toPolicyCosts(values))?.policy ??
      null,
  };
}

export type BandNoticeKind = 'ok' | 'review-empty' | 'cheapest-no-review' | 'hold-off' | 'all-off';

export interface BandNotice {
  kind: BandNoticeKind;
  /** What to tell the person about the two thresholds; null when they need no comment. */
  message: string | null;
}

const sameThreshold = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

/**
 * Says in words what an unusual pair of thresholds does. The thresholds are never moved to make them fit.
 * When `cheapest` is given and the bands are those bands, a band that sends nothing to review is described
 * as the cheapest answer rather than as a slip.
 */
export function bandNotice(bands: BandPolicy, cheapest: BandPolicy | null = null): BandNotice {
  const reviewOff = bands.reviewFrom > 1;
  const holdOff = bands.holdFrom > 1;
  const isCheapest =
    cheapest !== null &&
    sameThreshold(cheapest.reviewFrom, bands.reviewFrom) &&
    sameThreshold(cheapest.holdFrom, bands.holdFrom);
  if (reviewOff && holdOff) {
    return isCheapest
      ? {
          kind: 'cheapest-no-review',
          message:
            'Both bands are off, so every order is approved. At your costs and this fraud share that is the cheapest answer. Lower Review from or Hold from to send orders to a person.',
        }
      : { kind: 'all-off', message: 'Both bands are off, so every order is approved.' };
  }
  if (bands.reviewFrom >= bands.holdFrom) {
    const hold = describeValue('holdFrom', bands.holdFrom);
    if (isCheapest) {
      return {
        kind: 'cheapest-no-review',
        message: `At your costs and this fraud share the cheapest bands send no order to review: orders from Hold from (${hold}) up are held and the rest are approved. Lower Review from to add a review band.`,
      };
    }
    return {
      kind: 'review-empty',
      message: reviewOff
        ? `Review from is Off, so no order goes to a person for review. Orders from Hold from (${hold}) up are held and the rest are approved.`
        : `The review band is empty: Hold from (${hold}) is not above Review from (${describeValue('reviewFrom', bands.reviewFrom)}). Orders from Hold from up are held, none are reviewed and the rest are approved. Raise Hold from, or lower Review from, to send orders to a person for review.`,
    };
  }
  if (holdOff) {
    return {
      kind: 'hold-off',
      message: `Hold from is Off, so no shipment is paused. Orders from ${describeValue('reviewFrom', bands.reviewFrom)} up are reviewed and the rest are approved.`,
    };
  }
  return { kind: 'ok', message: null };
}

/** The two thresholds in words, starting in lower case so it can follow a colon: "review from 12 percent, hold from 85 percent". */
export function bandsText(bands: BandPolicy): string {
  const reviewOff = bands.reviewFrom > 1;
  const holdOff = bands.holdFrom > 1;
  if (reviewOff && holdOff) return 'approve every order';
  const hold = describeValue('holdFrom', bands.holdFrom);
  const review = describeValue('reviewFrom', bands.reviewFrom);
  if (holdOff) return `review from ${review}, no hold`;
  if (reviewOff || bands.reviewFrom >= bands.holdFrom) return `no review, hold from ${hold}`;
  return `review from ${review}, hold from ${hold}`;
}

const perThousandOf = (value: number, total: number): number =>
  total > 0 ? (value / total) * 1000 : 0;

export interface BandRowView {
  action: BandAction;
  /** Orders in the band for every 1,000 orders. */
  perThousand: number;
  share: number;
  fraudPerThousand: number;
  legitimatePerThousand: number;
}

/** The three bands added up: every order, all the fraud and all the legitimate orders. */
export function totalRow(rows: readonly BandRowView[]): Omit<BandRowView, 'action'> {
  const sum = (pick: (row: BandRowView) => number): number =>
    rows.reduce((total, row) => total + pick(row), 0);
  return {
    perThousand: sum((row) => row.perThousand),
    share: sum((row) => row.share),
    fraudPerThousand: sum((row) => row.fraudPerThousand),
    legitimatePerThousand: sum((row) => row.legitimatePerThousand),
  };
}

export interface OutcomeView {
  rows: readonly BandRowView[];
  fraudCaughtPerThousand: number;
  fraudMissedPerThousand: number;
  /** Share of all fraud caught; null when there is none. */
  fraudCaughtShare: number | null;
  legitimateHeldPerThousand: number;
  /** Share of legitimate orders held; null when there are none. */
  legitimateHeldShare: number | null;
  /** Share of the review queue that is fraud; null when nothing is reviewed. */
  reviewFraudShare: number | null;
  /** Share of held orders that are fraud; null when nothing is held. */
  holdFraudShare: number | null;
  costPerThousand: number;
  costParts: { missedFraud: number; review: number; falseHold: number };
}

/** The outcome of a policy per 1,000 orders at the production fraud share. */
export function outcomeView(outcome: PolicyOutcome): OutcomeView {
  const total = outcome.total;
  return {
    rows: BAND_ACTIONS.map((action) => {
      const band = outcome.bands[action];
      return {
        action,
        perThousand: perThousandOf(band.count, total),
        share: outcome.shares[action],
        fraudPerThousand: perThousandOf(band.positives, total),
        legitimatePerThousand: perThousandOf(band.negatives, total),
      };
    }),
    fraudCaughtPerThousand: perThousandOf(outcome.fraudCaught, total),
    fraudMissedPerThousand: perThousandOf(outcome.fraudMissed, total),
    fraudCaughtShare: outcome.recall,
    legitimateHeldPerThousand: perThousandOf(outcome.falseHolds, total),
    legitimateHeldShare: outcome.falseHoldRate,
    reviewFraudShare: outcome.reviewPrecision,
    holdFraudShare: outcome.holdPrecision,
    costPerThousand: outcome.cost.perCase * 1000,
    costParts: {
      missedFraud: perThousandOf(outcome.cost.missedFraud, total),
      review: perThousandOf(outcome.cost.review, total),
      falseHold: perThousandOf(outcome.cost.falseHold, total),
    },
  };
}

const money = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);

/** Prices any band outcome, such as the one a review capacity implies, the same way `evaluatePolicy` prices a policy. */
export function costOfOutcome(outcome: BandOutcome, costs: PolicyCosts): PolicyOutcome['cost'] {
  const missedFraud = money(costs.missedFraud) * outcome.fraudMissed;
  const review = money(costs.reviewCase) * outcome.bands.review.count;
  const falseHold = money(costs.falseHold) * outcome.falseHolds;
  const total = missedFraud + review + falseHold;
  return {
    missedFraud,
    review,
    falseHold,
    total,
    perCase: outcome.total > 0 ? total / outcome.total : 0,
  };
}

export const APPROVE_EVERYTHING: BandPolicy = { reviewFrom: BAND_OFF, holdFrom: BAND_OFF };
export const REVIEW_EVERYTHING: BandPolicy = { reviewFrom: 0, holdFrom: BAND_OFF };

export interface CostReference {
  approveAll: PolicyOutcome;
  reviewAll: PolicyOutcome;
}

/** What approving every order and reviewing every order would cost, at the same costs. */
export function costReference(
  weighted: readonly BinaryPoint[],
  costs: PolicyCosts,
): CostReference | null {
  const approveAll = evaluatePolicy(weighted, APPROVE_EVERYTHING, costs);
  const reviewAll = evaluatePolicy(weighted, REVIEW_EVERYTHING, costs);
  return approveAll && reviewAll ? { approveAll, reviewAll } : null;
}

/** One line of the outcome: a term and what it comes to. */
export interface Statement {
  term: string;
  value: string;
}

/** What the bands do per 1,000 orders in words, written once for the page and for the copied summary. */
export function outcomeStatements(outcome: OutcomeView, noun: Noun): Statement[] {
  const per = (value: number): string => `${formatPerThousand(value)} per 1,000 ${noun.many}`;
  const caughtShare =
    outcome.fraudCaughtShare === null ? '' : `, ${percentWords(outcome.fraudCaughtShare)} of fraud`;
  const heldShare =
    outcome.legitimateHeldShare === null
      ? ''
      : `, ${percentWords(outcome.legitimateHeldShare, 1)} of legitimate ${noun.many}`;
  const { missedFraud, review, falseHold } = outcome.costParts;
  return [
    { term: 'Fraud caught', value: `${per(outcome.fraudCaughtPerThousand)}${caughtShare}` },
    { term: 'Fraud missed', value: per(outcome.fraudMissedPerThousand) },
    {
      term: `Legitimate ${noun.many} held`,
      value: `${per(outcome.legitimateHeldPerThousand)}${heldShare}`,
    },
    {
      term: 'Share of the review queue that is fraud',
      value:
        outcome.reviewFraudShare === null
          ? `No ${noun.many} are reviewed`
          : percentWords(outcome.reviewFraudShare),
    },
    {
      term: `Share of held ${noun.many} that is fraud`,
      value:
        outcome.holdFraudShare === null
          ? `No ${noun.many} are held`
          : percentWords(outcome.holdFraudShare),
    },
    {
      term: 'Expected cost',
      value: `${formatCost(outcome.costPerThousand)} per 1,000 ${noun.many} (${formatCost(missedFraud)} for missed fraud, ${formatCost(review)} for reviews and ${formatCost(falseHold)} for held legitimate ${noun.many})`,
    },
  ];
}

const ACTION_PAST: Record<BandAction, string> = {
  approve: 'approved',
  review: 'reviewed',
  hold: 'held',
};

/** The one sentence a screen reader hears after the bands change: where they sit and what they do per 1,000 orders. */
export function liveSummary(bands: BandPolicy, outcome: OutcomeView, noun: Noun): string {
  const split = outcome.rows
    .map((row) => `${formatPerThousand(row.perThousand)} ${ACTION_PAST[row.action]}`)
    .join(', ');
  const share =
    outcome.fraudCaughtShare === null
      ? ''
      : ` (${percentWords(outcome.fraudCaughtShare)} of fraud)`;
  return `Bands: ${bandsText(bands)}. Per 1,000 ${noun.many}: ${split}. Fraud caught: ${formatPerThousand(outcome.fraudCaughtPerThousand)}${share}. Expected cost: ${formatCost(outcome.costPerThousand)} per 1,000 ${noun.many}.`;
}

export interface CostComparison {
  perThousand: number;
  /** For example "$1,080 less than approving every order". */
  comparison: string;
}

export interface CostContext {
  approveAll: CostComparison;
  reviewAll: CostComparison;
  cheapest: (CostComparison & { policy: BandPolicy }) | null;
}

/** Puts the cost of the current bands next to the three things worth comparing it with. */
export function costContext(
  current: PolicyOutcome,
  reference: CostReference,
  cheapest: OptimizedBands | null,
): CostContext {
  const now = current.cost.perCase * 1000;
  const against = (other: PolicyOutcome, name: string): CostComparison => {
    const perThousand = other.cost.perCase * 1000;
    return { perThousand, comparison: compareCost(now, perThousand, name) };
  };
  return {
    approveAll: against(reference.approveAll, 'approving every order'),
    reviewAll: against(reference.reviewAll, 'reviewing every order'),
    cheapest: cheapest
      ? { ...against(cheapest.outcome, 'the cheapest bands'), policy: cheapest.policy }
      : null,
  };
}

/** The three cost comparisons as sentences, written once for the page and for the copied summary. */
export function contextSentences(context: CostContext, noun: Noun): string[] {
  const sentences = [
    `Approving every ${noun.one} costs ${formatCost(context.approveAll.perThousand)} per 1,000 ${noun.many}. Your bands cost ${context.approveAll.comparison}.`,
    `Reviewing every ${noun.one} costs ${formatCost(context.reviewAll.perThousand)} per 1,000 ${noun.many}. Your bands cost ${context.reviewAll.comparison}.`,
  ];
  if (context.cheapest) {
    sentences.push(
      `The cheapest bands (${bandsText(context.cheapest.policy)}) cost ${formatCost(context.cheapest.perThousand)} per 1,000 ${noun.many}. Your bands cost ${context.cheapest.comparison}.`,
    );
  }
  return sentences;
}

export interface CapacityInput {
  ordersPerDay: number;
  reviewsPerDay: number;
}

export interface CapacityView {
  ordersPerDay: number;
  reviewsPerDay: number;
  /** Reviews a day over orders a day; above 1 when the team could review more than arrives. */
  requestedShare: number;
  /** The share used: the requested share kept inside 0 to 1. */
  share: number;
  overVolume: boolean;
  /** The best-scoring `share` of orders reviewed, with no hold band. */
  outcome: CapacityOutcome;
  cost: PolicyOutcome['cost'];
  /** The lowest score that is reviewed; null when nobody is. */
  reviewFrom: number | null;
  /** `reviewFrom` rounded down to the 0.1 percent the inputs show; null when nobody is reviewed. */
  suggestedReviewFrom: number | null;
}

/** The best use of a fixed review capacity: review the highest-scoring share of orders and nothing else. */
export function capacityView(
  input: CapacityInput,
  weighted: readonly BinaryPoint[],
  costs: PolicyCosts,
): CapacityView | null {
  if (!Number.isFinite(input.ordersPerDay) || input.ordersPerDay <= 0) return null;
  const reviews = Number.isFinite(input.reviewsPerDay) ? Math.max(0, input.reviewsPerDay) : 0;
  const requestedShare = reviews / input.ordersPerDay;
  const share = Math.min(1, requestedShare);
  const outcome = capacityPolicy(weighted, share, { reviewerRecall: costs.reviewerRecall });
  if (!outcome) return null;
  return {
    ordersPerDay: input.ordersPerDay,
    reviewsPerDay: reviews,
    requestedShare,
    share,
    overVolume: requestedShare > 1,
    outcome,
    cost: costOfOutcome(outcome, costs),
    reviewFrom: outcome.reviewFrom,
    suggestedReviewFrom: outcome.reviewFrom === null ? null : floorThreshold(outcome.reviewFrom),
  };
}

export interface Workload {
  /** Share of orders that need a person: reviewed plus held. */
  personShare: number;
  perDay: number;
  capacityPerDay: number;
  /** Orders a day above what the team can do; 0 when it fits. */
  overBy: number;
}

/** How many orders a day the bands send to a person, against what the team can do. Held orders need a person too. */
export function workloadOf(outcome: BandOutcome, input: CapacityInput): Workload {
  const personShare = outcome.shares.review + outcome.shares.hold;
  const perDay = personShare * input.ordersPerDay;
  return {
    personShare,
    perDay,
    capacityPerDay: input.reviewsPerDay,
    overBy: Math.max(0, perDay - input.reviewsPerDay),
  };
}

export type CapacityApplication =
  | { kind: 'unavailable'; reason: string }
  | {
      kind: 'ready';
      policy: BandPolicy;
      outcome: PolicyOutcome;
      /** Share of orders sent to a person, review plus hold, once applied. */
      personShare: number;
      /** The review threshold takes a whole tie group, so the applied share can be above the capacity share. */
      overCapacity: boolean;
    };

const CAPACITY_SLACK = 0.005;

/** What "Use capacity as the review band" would do: the implied Review from, with Hold from left where it is. */
export function capacityApplication(
  view: CapacityView,
  bands: BandPolicy,
  weighted: readonly BinaryPoint[],
  costs: PolicyCosts,
): CapacityApplication {
  const suggested = view.suggestedReviewFrom;
  if (suggested === null) {
    return {
      kind: 'unavailable',
      reason: 'Your capacity covers no orders, so there is no threshold to copy.',
    };
  }
  if (suggested >= bands.holdFrom) {
    return {
      kind: 'unavailable',
      reason: `Your capacity implies Review from ${describeValue('reviewFrom', suggested)}, which is not below Hold from (${describeValue('holdFrom', bands.holdFrom)}). Raise Hold from first, or set it to Off.`,
    };
  }
  const policy: BandPolicy = { reviewFrom: suggested, holdFrom: bands.holdFrom };
  const outcome = evaluatePolicy(weighted, policy, costs);
  if (!outcome) return { kind: 'unavailable', reason: 'These orders cannot be priced.' };
  const personShare = outcome.shares.review + outcome.shares.hold;
  return {
    kind: 'ready',
    policy,
    outcome,
    personShare,
    overCapacity: personShare > view.share + CAPACITY_SLACK,
  };
}

/** Says what applying the capacity would do when it would send more orders to a person than the team can review; null otherwise. */
export function capacityApplicationNote(
  application: CapacityApplication,
  view: CapacityView,
  noun: Noun,
): string | null {
  if (application.kind !== 'ready' || !application.overCapacity) return null;
  return `Applying this would send ${percentWords(application.personShare, 1)} of ${noun.many} to a person (review and hold), above the ${percentWords(view.share, 1)} your team can review.`;
}

/** The comparison the capacity section leads with. */
export function capacitySentence(
  view: CapacityView,
  cheapest: OptimizedBands | null,
  noun: Noun,
): string {
  const own = `At your capacity you would review ${percentWords(view.share, 1)} of ${noun.many} and catch ${percentWords(view.outcome.recall, 0)} of fraud`;
  if (!cheapest) return `${own}.`;
  const reviewed = percentWords(cheapest.outcome.shares.review, 1);
  const held = cheapest.outcome.shares.hold;
  const sends =
    held > 0 ? `review ${reviewed} and hold ${percentWords(held, 1)}` : `review ${reviewed}`;
  return `${own}; the cheapest bands ${sends}, and catch ${percentWords(cheapest.outcome.recall, 0)} of fraud.`;
}

/** "$2,500 per 1,000 orders", with the unit every time a cost appears. */
export const costPerThousandText = (value: number): string =>
  `${formatCost(value)} per 1,000 orders`;
