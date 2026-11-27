import { evaluatePolicy, type BandPolicy, type BinaryPoint, type PolicyCosts } from '@shared/index';
import { formatNumber } from '../../format';
import { SMALL_GROUP_ROWS } from './defaults';
import { clampBaseRate } from './fields';
import { sliceLabelOf, type ScoredRow } from './scored';
import { percentWords } from './text';

/** Rows shown before the table says how many groups it left out. */
export const MAX_SLICE_ROWS = 30;
/** A gap is large when one group is flagged at least this many times as often as another... */
export const GAP_RATIO = 2;
/** ...and the two differ by at least this share of orders... */
export const GAP_MIN_SHARE = 0.02;
/** ...or whatever the ratio, when they differ by at least this share of orders. */
export const GAP_ABSOLUTE_SHARE = 0.1;
/** Shares are sums of weights, so 0.3 less 0.2 comes out a hair under 0.1; the limits above are met up to this much. */
const SHARE_TOLERANCE = 1e-9;

const reaches = (value: number, limit: number): boolean => value + SHARE_TOLERANCE >= limit;

export const CHECK_BEFORE_SETTING =
  'Check this before you set a threshold: the same thresholds can flag some groups far more often.';
export const GAP_CAUSE_NOTE =
  'A gap can reflect real differences between groups or a score that works less well for one group. This table cannot tell which.';

export type SliceMeasure = 'review' | 'hold';

const MEASURE_NAME: Record<SliceMeasure, string> = {
  review: 'share sent to review',
  hold: 'share held',
};

export interface SliceRow {
  label: string;
  /** Orders in the group that have a score and a label. */
  scored: number;
  /** Fewer scored orders than a share can be trusted on. */
  small: boolean;
  reviewShare: number;
  holdShare: number;
  /** Share of the group's fraud the bands catch; null when the group has none. */
  fraudCaught: number | null;
  /** Share of the group's legitimate orders that are held; null when the group has none. */
  legitimateHeld: number | null;
  /** What to say about the group besides its numbers, for example "Highest review share". */
  notes: string[];
}

export interface ShareGap {
  measure: SliceMeasure;
  high: { label: string; share: number };
  low: { label: string; share: number };
  /** How many times as often the high group is flagged; null when the low group is never flagged. */
  ratio: number | null;
  large: boolean;
}

export interface SliceTable {
  column: string;
  /** The largest groups first, at most `MAX_SLICE_ROWS`. */
  rows: SliceRow[];
  totalGroups: number;
  hidden: number;
  smallGroups: number;
  gaps: Record<SliceMeasure, ShareGap | null>;
  /** Plain sentences about the gaps, so the finding never depends on colour. */
  findings: string[];
}

export interface ClassWeights {
  positive: number;
  negative: number;
}

/** The weight each fraud and each legitimate order gets so that fraud makes up `baseRate` of the whole run. Null with one class only. */
export function classWeights(
  positives: number,
  negatives: number,
  baseRate: number,
): ClassWeights | null {
  if (!(positives > 0) || !(negatives > 0)) return null;
  const rate = clampBaseRate(baseRate);
  const total = positives + negatives;
  return { positive: (rate * total) / positives, negative: ((1 - rate) * total) / negatives };
}

function gapOf(measure: SliceMeasure, rows: readonly SliceRow[]): ShareGap | null {
  const eligible = rows.filter((row) => !row.small);
  const first = eligible[0];
  if (!first || eligible.length < 2) return null;
  const share = (row: SliceRow): number => (measure === 'review' ? row.reviewShare : row.holdShare);
  let high = first;
  let low = first;
  for (const row of eligible) {
    if (share(row) > share(high)) high = row;
    if (share(row) < share(low)) low = row;
  }
  const top = share(high);
  const bottom = share(low);
  const difference = top - bottom;
  return {
    measure,
    high: { label: high.label, share: top },
    low: { label: low.label, share: bottom },
    ratio: bottom > 0 ? top / bottom : null,
    large:
      (reaches(top, GAP_RATIO * bottom) && reaches(difference, GAP_MIN_SHARE)) ||
      reaches(difference, GAP_ABSOLUTE_SHARE),
  };
}

function gapSentence(gap: ShareGap): string {
  const name = MEASURE_NAME[gap.measure];
  const range = `${percentWords(gap.low.share, 1)} to ${percentWords(gap.high.share, 1)}`;
  if (!gap.large) {
    return `No large gap in the ${name} between groups of ${SMALL_GROUP_ROWS} or more orders (${range}).`;
  }
  const times =
    gap.ratio === null ? '' : `, ${formatNumber(Math.round(gap.ratio * 10) / 10)} times as often`;
  return `Large gap in the ${name}: ${percentWords(gap.high.share, 1)} for ${gap.high.label} against ${percentWords(gap.low.share, 1)} for ${gap.low.label}${times}.`;
}

export interface SliceInput {
  scored: readonly ScoredRow[];
  column: string;
  baseRate: number;
  bands: BandPolicy;
  costs: PolicyCosts;
}

/**
 * What the bands do to each group of one slice column. The whole run is re-weighted to the production
 * fraud share first, then split into groups, so every group is re-weighted the same way. Null when the
 * run lacks fraud or legitimate orders.
 */
export function sliceTable({
  scored,
  column,
  baseRate,
  bands,
  costs,
}: SliceInput): SliceTable | null {
  let positives = 0;
  let negatives = 0;
  for (const { point } of scored) {
    if (point.positive) positives++;
    else negatives++;
  }
  const weights = classWeights(positives, negatives, baseRate);
  if (!weights) return null;

  const groups = new Map<string, BinaryPoint[]>();
  for (const { row, point } of scored) {
    const label = sliceLabelOf(row.record[column]);
    const members = groups.get(label) ?? [];
    members.push({
      score: point.score,
      positive: point.positive,
      weight: point.positive ? weights.positive : weights.negative,
    });
    groups.set(label, members);
  }

  const rows: SliceRow[] = [];
  for (const [label, members] of groups) {
    const outcome = evaluatePolicy(members, bands, costs);
    if (!outcome) continue;
    rows.push({
      label,
      scored: members.length,
      small: members.length < SMALL_GROUP_ROWS,
      reviewShare: outcome.shares.review,
      holdShare: outcome.shares.hold,
      fraudCaught: outcome.recall,
      legitimateHeld: outcome.falseHoldRate,
      notes: [],
    });
  }
  rows.sort((a, b) => b.scored - a.scored || a.label.localeCompare(b.label));

  const gaps: Record<SliceMeasure, ShareGap | null> = {
    review: gapOf('review', rows),
    hold: gapOf('hold', rows),
  };
  const findings: string[] = [];
  for (const measure of ['review', 'hold'] as const) {
    const gap = gaps[measure];
    if (!gap) continue;
    findings.push(gapSentence(gap));
    if (gap.large) {
      for (const row of rows) {
        if (row.label === gap.high.label) row.notes.push(`Highest ${measure} share`);
        if (row.label === gap.low.label) row.notes.push(`Lowest ${measure} share`);
      }
    }
  }
  if (!gaps.review && !gaps.hold) {
    findings.push(`Too few groups with ${SMALL_GROUP_ROWS} or more scored orders to compare.`);
  }
  for (const row of rows) if (row.small) row.notes.unshift('Small group');

  return {
    column,
    rows: rows.slice(0, MAX_SLICE_ROWS),
    totalGroups: rows.length,
    hidden: Math.max(0, rows.length - MAX_SLICE_ROWS),
    smallGroups: rows.filter((row) => row.small).length,
    gaps,
    findings,
  };
}
