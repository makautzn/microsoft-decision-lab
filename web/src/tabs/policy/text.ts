import { formatInteger, formatNumber, formatPercent, formatUsd, plural } from '../../format';
import type { Noun } from '../../eval/results/text';

const NOT_AVAILABLE = 'n/a';

/** "100 scored orders", for the sentences that say what a number rests on. */
export const scoredCount = (count: number, noun: Noun): string =>
  plural(count, `scored ${noun.one}`, `scored ${noun.many}`);

/** Says what the figures rest on, so none of them reads as a claim about real traffic. */
export const basisNote = (scored: number, noun: Noun, baseRate: number): string =>
  `These figures are on the ${scoredCount(scored, noun)} in this run, at your costs, re-weighted to ${percentWords(baseRate, 2)} fraud. They are not measurements of your own traffic.`;

function trimZeros(text: string): string {
  return text.includes('.') ? text.replace(/0+%$/, '%').replace(/\.%$/, '%') : text;
}

/** A share with its percent sign for a table cell: "12%", "0.5%". "n/a" when there is nothing to show. */
export function percentText(share: number | null | undefined, digits = 0): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return NOT_AVAILABLE;
  return trimZeros(formatPercent(share, digits));
}

/** A share in running prose: "12 percent", "under 0.1 percent". */
export function percentWords(share: number | null | undefined, digits = 0): string {
  const text = percentText(share, digits);
  if (text === NOT_AVAILABLE) return text;
  if (text.startsWith('<')) return `under ${text.slice(1).replace('%', ' percent')}`;
  if (text.startsWith('>')) return `over ${text.slice(1).replace('%', ' percent')}`;
  return text.replace('%', ' percent');
}

/** Percentage points between two shares, for example "3.5 percentage points". */
export function pointsWords(difference: number): string {
  const points = Math.abs(difference) * 100;
  const text = formatNumber(Math.round(points * 10) / 10);
  return `${text} ${text === '1' ? 'percentage point' : 'percentage points'}`;
}

const wholeDollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

/** Dollars: "$0" for nothing, whole dollars from $100, cents below that, "$1.2M" from a million. */
export function formatCost(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  if (value === 0) return '$0';
  const magnitude = Math.abs(value);
  if (magnitude >= 1_000_000)
    return `${value < 0 ? '-' : ''}$${formatNumber(magnitude / 1_000_000)}M`;
  if (magnitude >= 100) return wholeDollars.format(value);
  return formatUsd(value);
}

/** Orders or cases per 1,000: whole numbers from 100, one decimal below that. */
export function formatPerThousand(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  if (Math.abs(value) >= 100) return formatInteger(value);
  const rounded = Math.round(value * 10) / 10;
  if (rounded === 0 && value > 0) return 'under 0.1';
  return formatNumber(rounded);
}

/** "1 in 12" for a share; null when the share is zero or unknown. */
export function oneIn(share: number | null | undefined): string | null {
  if (share === null || share === undefined || !Number.isFinite(share) || share <= 0) return null;
  return `1 in ${formatInteger(Math.max(1, Math.round(1 / share)))}`;
}

export type CostGap = { kind: 'same' } | { kind: 'less' | 'more'; amount: number };

/**
 * How one cost per 1,000 orders compares with another. A difference under 50 cents, or under 0.1 percent
 * of the reference, counts as the same.
 */
export function costGap(cost: number, reference: number): CostGap {
  const difference = reference - cost;
  if (Math.abs(difference) < Math.max(0.5, 0.001 * Math.abs(reference))) return { kind: 'same' };
  return difference > 0
    ? { kind: 'less', amount: difference }
    : { kind: 'more', amount: -difference };
}

/** A cost next to a reference, in words: "$120 less than approving every order". */
export function compareCost(cost: number, reference: number, referenceName: string): string {
  const gap = costGap(cost, reference);
  return gap.kind === 'same'
    ? `about the same as ${referenceName}`
    : `${formatCost(gap.amount)} ${gap.kind} than ${referenceName}`;
}
