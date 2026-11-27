import { formatInteger, formatPercent } from '../../format';
import type { Rate } from './analysis';

/** A share as a whole percentage. */
export const percent = (value: number | null | undefined): string => formatPercent(value, 0);

/** A probability with one decimal, for tables of probabilities. */
export const probability = (value: number | null | undefined): string => formatPercent(value, 1);

/** A distance between two probabilities as a decimal, "0.04". */
export function distance(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? '–' : value.toFixed(2);
}

/** A change of probability in percentage points with its sign, "+12" or "-3". */
export function signedPoints(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  const points = Math.round(value * 100);
  return points === 0 ? '0' : `${points > 0 ? '+' : '-'}${Math.abs(points)}`;
}

/** A change of probability with its sign and two decimals, "-0.12", the way the findings write it. */
export function signedDecimal(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  const rounded = Number(value.toFixed(2));
  return `${rounded > 0 ? '+' : rounded < 0 ? '-' : ''}${Math.abs(rounded).toFixed(2)}`;
}

/** "7 of 30 (23%)". */
export function shareText(rate: Rate): string {
  return `${formatInteger(rate.count)} of ${formatInteger(rate.n)} (${percent(rate.rate)})`;
}

/** "12% to 41%", or a dash when the interval cannot be computed. */
export function intervalOf(rate: Rate): string {
  return rate.interval ? `${percent(rate.interval.low)} to ${percent(rate.interval.high)}` : '–';
}
