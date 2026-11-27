import { formatInteger, formatPercent, formatUsd, plural } from '../../format';
import { interpolateAt, isFinitePoint, sortedByX, stepValueAt } from './chartMath';
import type { XYPoint } from './chartMath';

export const NO_DATA_TEXT = 'No data to plot yet.';

export interface TextSeries {
  label: string;
  points: readonly XYPoint[];
}

/** A series reduced to its finite points, ordered by x. Never empty. */
interface Curve {
  label: string;
  points: readonly XYPoint[];
}

const PRECISION_LEVELS = [0.9, 0.8, 0.7, 0.5] as const;
const ROC_PROBE = 0.05;
const GAINS_DEFAULT_SHARE = 0.1;
const CALIBRATED_WITHIN = 0.03;

const pct = (value: number): string => formatPercent(value, 0);
const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** "a", "a and b", "a, b and c". */
export function joinList(items: readonly string[]): string {
  if (items.length < 2) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;
}

function toCurves(series: readonly TextSeries[]): Curve[] {
  const curves: Curve[] = [];
  for (const item of series) {
    const points = sortedByX(item.points.filter(isFinitePoint));
    if (points.length > 0) curves.push({ label: item.label, points });
  }
  return curves;
}

function collect(curves: readonly Curve[], phrase: (curve: Curve) => string | undefined): string[] {
  const out: string[] = [];
  for (const curve of curves) {
    const text = phrase(curve);
    if (text !== undefined) out.push(text);
  }
  return out;
}

const names = (curves: readonly Curve[]): string => joinList(curves.map((curve) => curve.label));

/** Where precision starts to give way, and where it ends. */
function precisionReading(points: readonly XYPoint[]): string {
  const first = points[0] as XYPoint;
  const last = points[points.length - 1] as XYPoint;
  for (const level of PRECISION_LEVELS) {
    if (first.y < level || last.y >= level) continue;
    const drop = points.find((point) => point.y < level);
    if (!drop) continue;
    const until = `Precision stays above ${pct(level)} until recall reaches ${pct(drop.x)}`;
    return drop === last
      ? `${until}, where it falls to ${pct(last.y)}.`
      : `${until}, then falls to ${pct(last.y)} at ${pct(last.x)} recall.`;
  }
  const floor = Math.min(...points.map((point) => point.y));
  const held = PRECISION_LEVELS.find((level) => floor >= level);
  if (held !== undefined)
    return `Precision stays above ${pct(held)} at every recall level up to ${pct(last.x)}.`;
  return `Precision is ${pct(first.y)} at ${pct(first.x)} recall and ${pct(last.y)} at ${pct(last.x)} recall.`;
}

export interface PrecisionRecallTextInput {
  series: readonly TextSeries[];
  prevalence?: number;
  operating?: { recall: number; precision: number; label: string };
}

export function describePrecisionRecall({
  series,
  prevalence,
  operating,
}: PrecisionRecallTextInput): string {
  const curves = toCurves(series);
  const lead = curves[0];
  if (!lead) return NO_DATA_TEXT;
  const reading = precisionReading(lead.points);
  const out = [
    `Precision (the share of flagged orders that are fraud) against recall (the share of fraud caught) for ${names(curves)}.`,
    curves.length > 1 ? `For ${lead.label}, ${lowerFirst(reading)}` : reading,
  ];
  const held = collect(curves, (curve) => {
    const value = stepValueAt(curve.points, 0.5);
    return value === undefined ? undefined : `${pct(value)} for ${curve.label}`;
  });
  if (held.length > 1) out.push(`At 50% recall, precision is ${joinList(held)}.`);
  if (prevalence !== undefined && Number.isFinite(prevalence)) {
    out.push(
      `A model that guessed would have precision of ${formatPercent(prevalence, 1)}, the share of orders that are fraud.`,
    );
  }
  if (operating) {
    out.push(
      `The marked point (${operating.label}) is at ${pct(operating.recall)} recall and ${pct(operating.precision)} precision.`,
    );
  }
  return out.join(' ');
}

/** Trapezoid area under a curve that runs from x = 0 to x = 1. null when it does not. */
function areaUnder(points: readonly XYPoint[]): number | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || first.x > 1e-6 || last.x < 1 - 1e-6) return null;
  let area = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1] as XYPoint;
    const b = points[i] as XYPoint;
    area += ((a.y + b.y) / 2) * (b.x - a.x);
  }
  return area;
}

export interface RocTextInput {
  series: readonly TextSeries[];
  operating?: { fpr: number; tpr: number; label: string };
}

export function describeRoc({ series, operating }: RocTextInput): string {
  const curves = toCurves(series);
  if (curves.length === 0) return NO_DATA_TEXT;
  const out = [
    `True positive rate (the share of fraud caught) against false positive rate (the share of genuine orders flagged) for ${names(curves)}. The diagonal is chance.`,
  ];
  const caught = collect(curves, (curve) => {
    const value = interpolateAt(curve.points, ROC_PROBE);
    return value === undefined ? undefined : `${pct(value)} for ${curve.label}`;
  });
  if (caught.length > 0) {
    out.push(
      `At a ${pct(ROC_PROBE)} false positive rate, the share of fraud caught is ${joinList(caught)}.`,
    );
  }
  const areas = collect(curves, (curve) => {
    const area = areaUnder(curve.points);
    return area === null ? undefined : `${area.toFixed(2)} for ${curve.label}`;
  });
  if (areas.length > 0) out.push(`Area under the curve is ${joinList(areas)}.`);
  if (operating) {
    out.push(
      `The marked point (${operating.label}) catches ${pct(operating.tpr)} of fraud and flags ${pct(operating.fpr)} of genuine orders.`,
    );
  }
  return out.join(' ');
}

function furthestFromDiagonal(points: readonly XYPoint[]): { x: number; y: number; size: number } {
  let best = points[0] as XYPoint;
  let size = Math.abs(best.y - best.x);
  for (const point of points) {
    const gap = Math.abs(point.y - point.x);
    if (gap > size) {
      best = point;
      size = gap;
    }
  }
  return { x: best.x, y: best.y, size };
}

/** The predicted probability at or below which half of all orders fall. */
function halfOfOrders(
  bins: readonly { predicted: number; count: number }[],
): { total: number; predicted: number } | null {
  const usable = bins
    .filter((bin) => Number.isFinite(bin.predicted) && Number.isFinite(bin.count) && bin.count > 0)
    .sort((a, b) => a.predicted - b.predicted);
  const total = usable.reduce((sum, bin) => sum + bin.count, 0);
  let running = 0;
  for (const bin of usable) {
    running += bin.count;
    if (running >= total / 2) return { total, predicted: bin.predicted };
  }
  return null;
}

export interface ReliabilityTextInput {
  series: readonly TextSeries[];
  bins?: readonly { predicted: number; count: number }[];
}

export function describeReliability({ series, bins }: ReliabilityTextInput): string {
  const curves = toCurves(series);
  const lead = curves[0];
  if (!lead) return NO_DATA_TEXT;
  const worst = furthestFromDiagonal(lead.points);
  const out = [
    `Observed frequency against predicted probability for ${names(curves)}. The diagonal is perfect calibration.`,
    worst.size <= CALIBRATED_WITHIN
      ? `${lead.label} stays within ${Math.round(CALIBRATED_WITHIN * 100)} points of the diagonal throughout.`
      : `${lead.label} is furthest from the diagonal at a predicted probability of ${pct(worst.x)}, where the observed frequency is ${pct(worst.y)}. It ${worst.y < worst.x ? 'overestimates' : 'underestimates'} the probability there.`,
  ];
  if (curves.length > 1) {
    const gaps = curves.map((curve) => {
      const points = Math.round(furthestFromDiagonal(curve.points).size * 100);
      return `${plural(points, 'point')} for ${curve.label}`;
    });
    out.push(`Largest gap from the diagonal: ${joinList(gaps)}.`);
  }
  const half = halfOfOrders(bins ?? []);
  if (half) {
    out.push(
      `Half of the ${formatInteger(half.total)} orders have a predicted probability of ${pct(half.predicted)} or lower.`,
    );
  }
  return out.join(' ');
}

export interface GainsTextInput {
  series: readonly TextSeries[];
  capacity?: { share: number; label: string };
}

export function describeGains({ series, capacity }: GainsTextInput): string {
  const curves = toCurves(series);
  if (curves.length === 0) return NO_DATA_TEXT;
  const marked = capacity && Number.isFinite(capacity.share) ? capacity : undefined;
  const share = marked?.share ?? GAINS_DEFAULT_SHARE;
  const out = [
    `Share of fraud caught against share of orders reviewed, riskiest first, for ${names(curves)}. The diagonal is reviewing orders in random order.`,
  ];
  if (marked) out.push(`The marked line (${marked.label}) is at ${pct(share)} of orders.`);
  const caught = collect(curves, (curve) => {
    const value = interpolateAt(curve.points, share);
    return value === undefined ? undefined : `${pct(value)} of fraud with ${curve.label}`;
  });
  if (caught.length > 0) {
    out.push(
      `Reviewing the riskiest ${pct(share)} of orders catches ${joinList(caught)}, against ${pct(share)} in random order.`,
    );
  }
  return out.join(' ');
}

export interface ExpectedCostTextInput {
  series: readonly TextSeries[];
  optimum?: { threshold: number; cost: number; label: string };
  current?: { threshold: number; label: string };
  formatCost?: (cost: number) => string;
}

function cheapest(points: readonly XYPoint[]): XYPoint {
  let best = points[0] as XYPoint;
  for (const point of points) if (point.y < best.y) best = point;
  return best;
}

export function describeExpectedCost({
  series,
  optimum,
  current,
  formatCost = formatUsd,
}: ExpectedCostTextInput): string {
  const curves = toCurves(series);
  const lead = curves[0];
  if (!lead) return NO_DATA_TEXT;
  const lows = curves.map((curve, index) => {
    const known =
      index === 0 && optimum && Number.isFinite(optimum.threshold) && Number.isFinite(optimum.cost);
    const low = known ? { x: optimum.threshold, y: optimum.cost } : cheapest(curve.points);
    return { label: curve.label, x: low.x, y: low.y };
  });
  const out = [
    `Expected cost (missed fraud plus false alarms) against decision threshold for ${names(curves)}.`,
    `The lowest expected cost is ${joinList(lows.map((low) => `${formatCost(low.y)} at a threshold of ${pct(low.x)} for ${low.label}`))}.`,
  ];
  const leadLow = lows[0];
  const here = current ? interpolateAt(lead.points, current.threshold) : undefined;
  if (current && here !== undefined && leadLow) {
    const above = here - leadLow.y;
    const stem = `At the current threshold of ${pct(current.threshold)} the expected cost is ${formatCost(here)}`;
    out.push(
      above > 1e-9 + 0.001 * Math.abs(leadLow.y)
        ? `${stem}, ${formatCost(above)} above the lowest.`
        : `${stem}, the lowest.`,
    );
  }
  return out.join(' ');
}
