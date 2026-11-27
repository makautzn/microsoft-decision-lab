import type { BandPolicy } from '@shared/index';

/**
 * Placeholders so the tab shows something sensible on first load. They are illustrations, not
 * measurements: the page says so and asks the person to replace them with their own numbers.
 */
export const ILLUSTRATIVE_COSTS = {
  /** Dollars lost when one fraudulent order gets through. */
  missedFraud: 250,
  /** Dollars for one manual review. */
  reviewCase: 8,
  /** Dollars lost when one legitimate order is held. */
  falseHold: 40,
  /** Share of the fraud in the review queue that the person catches, 0 to 1. */
  reviewerRecall: 0.9,
} as const;

/** Used when the dataset has no suggested fraud share (for example an uploaded dataset). */
export const DEFAULT_BASE_RATE = 0.01;
export const BASE_RATE_MIN = 0.0001;
export const BASE_RATE_MAX = 0.999;

/** A threshold above 1 is never reached, which switches that band off. */
export const BAND_OFF = 1.01;
export const DEFAULT_BANDS: BandPolicy = { reviewFrom: 0.3, holdFrom: 0.9 };

export const DEFAULT_CAPACITY = { ordersPerDay: 5000, reviewsPerDay: 150 } as const;

/** The Evaluate scenario that scores the orders this tab is built around. */
export const EVALUATE_SCENARIO = 'f1-order-risk-at-booking';

/** Fewer scored orders than this still work, but the page warns that the numbers are noisy. */
export const SMALL_SAMPLE_ROWS = 50;
/** A slice value with fewer scored orders than this is marked as a small group. */
export const SMALL_GROUP_ROWS = 20;

export const NO_AUTO_REJECT =
  'Hold pauses a shipment for a person to verify. This lab never rejects an order automatically.';

export const ILLUSTRATIVE_CAVEAT =
  'The default costs are illustrative placeholders, not measurements. Replace with your own numbers.';

/** Said instead of the caveat above once the person has replaced the placeholders. */
export const ASSUMED_COSTS_CAVEAT =
  'The costs above are assumptions entered in this tab, not measurements from the dataset. Check them against your own figures.';
