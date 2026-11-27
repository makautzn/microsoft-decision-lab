/** Pure helpers for the SVG charts. No React and no DOM, so every function runs (and is tested) in Node. */

export interface XYPoint {
  x: number;
  y: number;
}

export type CurveMode = 'linear' | 'step-after';
export type Scale = (value: number) => number;

/** A rectangle by its top-left corner. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const TICK_EPSILON = 1e-9;
const MAX_TICKS = 200;
const SQRT10 = Math.sqrt(10);
const SQRT50 = Math.sqrt(50);

/** Exact decimal powers of ten (`10 ** -4` is not always the double closest to 0.0001). */
function pow10(exponent: number): number {
  return Number(`1e${exponent}`);
}

export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

export function isFinitePoint(point: XYPoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

/** Smallest and largest finite value. `[0, 1]` when there is none. */
export function extent(values: Iterable<number>): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    if (value < lo) lo = value;
    if (value > hi) hi = value;
  }
  return lo <= hi ? [lo, hi] : [0, 1];
}

/**
 * Increasing "nice" tick values (steps of 1, 2 or 5 times a power of ten) that cover [min, max]:
 * the first tick is at or below `min` and the last at or above `max`. A single value is widened first.
 */
export function niceTicks(min: number, max: number, approxCount = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  let lo = Math.min(min, max);
  let hi = Math.max(min, max);
  if (lo === hi) {
    if (lo === 0) {
      hi = 1;
    } else {
      const pad = Math.abs(lo) / 2;
      lo -= pad;
      hi += pad;
    }
  }
  const intervals = Math.max(1, (Number.isFinite(approxCount) ? Math.floor(approxCount) : 5) - 1);
  const rawStep = (hi - lo) / intervals;
  if (!(rawStep > 0) || !Number.isFinite(rawStep)) return [lo, hi];

  const exponent = Math.floor(Math.log10(rawStep));
  const error = rawStep / pow10(exponent);
  const mantissa = error >= SQRT50 ? 10 : error >= SQRT10 ? 5 : error >= Math.SQRT2 ? 2 : 1;
  const step = mantissa * pow10(exponent);
  const first = Math.floor(lo / step + TICK_EPSILON);
  const last = Math.ceil(hi / step - TICK_EPSILON);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last - first > MAX_TICKS)
    return [lo, hi];

  // Whole multiples of the step, divided by a power of ten, so 0.3 never comes out as 0.30000000000000004.
  const ticks: number[] = [];
  for (let k = first; k <= last; k += 1) {
    const value =
      exponent >= 0 ? k * mantissa * pow10(exponent) : (k * mantissa) / pow10(-exponent);
    ticks.push(value + 0);
  }
  return ticks;
}

/** A linear map from `domain` to `range`. It does not clamp. A zero-width domain maps everything to the middle of the range. */
export function scaleLinear(
  domain: readonly [number, number],
  range: readonly [number, number],
): Scale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  if (!Number.isFinite(span) || span === 0) {
    const middle = (r0 + r1) / 2;
    return () => middle;
  }
  const factor = (r1 - r0) / span;
  return (value) => r0 + (value - d0) * factor;
}

function format(value: number): string {
  return String(Math.round(value * 100) / 100);
}

type Run = Array<readonly [number, number]>;

/** Splits the points into runs of consecutive points whose data and screen coordinates are all finite. */
function scaledRuns(points: readonly XYPoint[], sx: Scale, sy: Scale): Run[] {
  const runs: Run[] = [];
  let run: Run | null = null;
  for (const point of points) {
    const x = sx(point.x);
    const y = sy(point.y);
    if (
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y) ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      run = null;
      continue;
    }
    if (!run) {
      run = [];
      runs.push(run);
    }
    run.push([x, y]);
  }
  return runs;
}

function runSegments(run: Run, mode: CurveMode): string {
  let d = '';
  for (const [x, y] of run.slice(1)) {
    d += mode === 'step-after' ? ` H${format(x)} V${format(y)}` : ` L${format(x)} ${format(y)}`;
  }
  return d;
}

/**
 * An SVG path through the points. Points that are not finite break the line (the next point starts a new `M`).
 * `step-after` holds each value until the next x, then jumps. Returns '' when no point can be drawn.
 */
export function linePath(
  points: readonly XYPoint[],
  sx: Scale,
  sy: Scale,
  mode: CurveMode = 'linear',
): string {
  const parts: string[] = [];
  for (const run of scaledRuns(points, sx, sy)) {
    const start = run[0];
    if (start) parts.push(`M${format(start[0])} ${format(start[1])}${runSegments(run, mode)}`);
  }
  return parts.join(' ');
}

/** The same curve as `linePath`, closed down to `baselineY`. Runs of a single point have no area and are skipped. */
export function areaPath(
  points: readonly XYPoint[],
  sx: Scale,
  sy: Scale,
  baselineY: number,
  mode: CurveMode = 'linear',
): string {
  const base = format(baselineY);
  const parts: string[] = [];
  for (const run of scaledRuns(points, sx, sy)) {
    const start = run[0];
    const end = run[run.length - 1];
    if (!start || !end || run.length < 2) continue;
    parts.push(
      `M${format(start[0])} ${base} L${format(start[0])} ${format(start[1])}${runSegments(run, mode)} L${format(end[0])} ${base} Z`,
    );
  }
  return parts.join(' ');
}

/** Index of the value closest to `x` in an ascending array (ties go to the lower index). -1 when empty or `x` is NaN. */
export function nearestIndex(xs: readonly number[], x: number): number {
  const count = xs.length;
  if (count === 0 || Number.isNaN(x)) return -1;
  if (x <= xs[0]!) return 0;
  if (x >= xs[count - 1]!) return count - 1;
  let lo = 0;
  let hi = count - 1;
  while (hi - lo > 1) {
    const middle = (lo + hi) >>> 1;
    if (xs[middle]! <= x) lo = middle;
    else hi = middle;
  }
  return x - xs[lo]! <= xs[hi]! - x ? lo : hi;
}

/** Index of the last value at or below `x` in an ascending array. -1 when there is none. */
export function stepIndex(xs: readonly number[], x: number): number {
  if (xs.length === 0 || Number.isNaN(x)) return -1;
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const middle = (lo + hi) >>> 1;
    if (xs[middle]! <= x) lo = middle + 1;
    else hi = middle;
  }
  return lo - 1;
}

/**
 * At most `maxCount` evenly spaced items that always include the first and the last.
 * The input itself comes back when it already fits.
 */
export function downsample<T>(items: readonly T[], maxCount: number): readonly T[] {
  const count = items.length;
  if (count <= maxCount) return items;
  const keep = Math.floor(maxCount);
  if (!(keep >= 1)) return [];
  const first = items[0] as T;
  if (keep === 1) return [first];
  const out: T[] = [];
  for (let k = 0; k < keep; k += 1)
    out.push(items[Math.round((k * (count - 1)) / (keep - 1))] as T);
  return out;
}

/**
 * The points ordered by x (stable). The input itself comes back when it is already ordered.
 * Points whose x is not finite are dropped, but only when a sort is needed.
 */
export function sortedByX<T extends XYPoint>(points: readonly T[]): readonly T[] {
  let previous = -Infinity;
  for (const point of points) {
    if (!Number.isFinite(point.x)) continue;
    if (point.x < previous)
      return points.filter((p) => Number.isFinite(p.x)).sort((a, b) => a.x - b.x);
    previous = point.x;
  }
  return points;
}

/** y of the polyline through x-ordered points, at `x`. undefined outside the x-range of the points. */
export function interpolateAt(points: readonly XYPoint[], x: number): number | undefined {
  const count = points.length;
  const first = points[0];
  const last = points[count - 1];
  if (!first || !last || !Number.isFinite(x) || x < first.x || x > last.x) return undefined;
  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const middle = (lo + hi) >>> 1;
    if ((points[middle] as XYPoint).x < x) lo = middle + 1;
    else hi = middle;
  }
  const after = points[lo] as XYPoint;
  const before = points[lo - 1];
  if (after.x === x || !before) return after.y;
  return before.y + ((after.y - before.y) * (x - before.x)) / (after.x - before.x);
}

/** y of the last x-ordered point at or before `x`, which is the value a `step-after` line holds there. undefined outside the x-range. */
export function stepValueAt(points: readonly XYPoint[], x: number): number | undefined {
  const last = points[points.length - 1];
  if (!last || x > last.x) return undefined;
  const index = stepIndex(
    points.map((p) => p.x),
    x,
  );
  return points[index]?.y;
}

export interface LabelSlot {
  /** Where the label would like its vertical centre to be. */
  y: number;
  height: number;
}

/**
 * Vertical centres for labels so that none overlap, none leave [lo, hi] and their order is kept.
 * Labels that collide become one block, centred where they would have been on average, which keeps
 * the total displacement as small as it can be. Results are in input order.
 */
export function spreadLabels(
  slots: readonly LabelSlot[],
  lo: number,
  hi: number,
  gap = 2,
): number[] {
  interface Block {
    items: number[];
    /** The sum of (preferred top − offset inside the block) over the items. */
    sum: number;
    height: number;
    top: number;
  }
  const settle = (block: Block): number =>
    Math.max(lo, Math.min(hi - block.height, block.sum / block.items.length));
  const at = (index: number): LabelSlot => slots[index] as LabelSlot;

  const order = slots.map((_, index) => index).sort((a, b) => at(a).y - at(b).y || a - b);
  const blocks: Block[] = [];
  for (const index of order) {
    const slot = at(index);
    const block: Block = {
      items: [index],
      sum: slot.y - slot.height / 2,
      height: slot.height,
      top: 0,
    };
    block.top = settle(block);
    blocks.push(block);
    for (;;) {
      const current = blocks[blocks.length - 1] as Block;
      const previous = blocks[blocks.length - 2];
      if (!previous || previous.top + previous.height + gap <= current.top + TICK_EPSILON) break;
      previous.sum += current.sum - current.items.length * (previous.height + gap);
      previous.items.push(...current.items);
      previous.height += gap + current.height;
      previous.top = settle(previous);
      blocks.pop();
    }
  }

  const centres = new Array<number>(slots.length).fill(0);
  for (const block of blocks) {
    let offset = 0;
    for (const index of block.items) {
      const { height } = at(index);
      centres[index] = block.top + offset + height / 2;
      offset += height + gap;
    }
  }
  return centres;
}

/** `text`, or its first characters and an ellipsis so the result is at most `maxChars` long. */
export function truncateLabel(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

/** Greedy word wrap to at most `maxLines` lines of `maxChars`. What does not fit ends in an ellipsis. */
export function wrapLabel(text: string, maxChars: number, maxLines = 2): string[] {
  const limit = Math.max(1, Math.floor(maxChars));
  const budget = Math.max(1, Math.floor(maxLines));
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= limit || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);

  const kept = lines.slice(0, budget).map((line) => truncateLabel(line, limit));
  if (lines.length > budget) {
    const lastIndex = kept.length - 1;
    const last = kept[lastIndex] ?? '';
    kept[lastIndex] = last.endsWith('…') ? last : truncateLabel(`${last}…`, limit);
  }
  return kept;
}

/** The area two boxes share. */
export function overlapArea(a: Box, b: Box): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

/** Moves a box the shortest way to lie inside `bounds` (left/top win when it is larger than the bounds). */
export function clampBox<T extends Box>(box: T, bounds: Box): T {
  return {
    ...box,
    x: Math.max(bounds.x, Math.min(box.x, bounds.x + bounds.width - box.width)),
    y: Math.max(bounds.y, Math.min(box.y, bounds.y + bounds.height - box.height)),
  };
}

/**
 * The first candidate that lies inside `bounds` without touching anything in `occupied`; failing that,
 * the one with the least overlap (then the least movement to fit). undefined without candidates.
 * Extra properties of a candidate (such as a text anchor) come back with it.
 */
export function placeBox<T extends Box>(
  candidates: readonly T[],
  occupied: readonly Box[],
  bounds: Box,
): T | undefined {
  let best: T | undefined;
  let bestScore = Infinity;
  for (const candidate of candidates) {
    const box = clampBox(candidate, bounds);
    let overlap = 0;
    for (const other of occupied) overlap += overlapArea(box, other);
    const score = overlap * 1000 + Math.abs(box.x - candidate.x) + Math.abs(box.y - candidate.y);
    if (score < bestScore) {
      best = box;
      bestScore = score;
    }
    if (score === 0) break;
  }
  return best;
}

/** A line as `curveBoxes` reads it: points in x order, where one that is not finite breaks the line. */
export interface CurveLine {
  drawn: readonly XYPoint[];
  step: boolean;
}

/** Each line is covered by boxes this wide, each grown on every side by this much. */
const CURVE_COLUMN = 6;
const CURVE_PAD = 2;

/**
 * The ground the lines cover, as occupied space for placing labels: one box per narrow column of the
 * plot, spanning the line's height inside that column. Only what lies inside `plot` counts.
 */
export function curveBoxes(lines: readonly CurveLine[], sx: Scale, sy: Scale, plot: Box): Box[] {
  const right = plot.x + plot.width;
  const bottom = plot.y + plot.height;
  const boxes: Box[] = [];
  for (const line of lines) {
    const spans = new Map<number, { low: number; high: number }>();
    const cover = (x0: number, y0: number, x1: number, y1: number): void => {
      const from = Math.max(plot.x, Math.min(x0, x1));
      const to = Math.min(right, Math.max(x0, x1));
      if (from > to) return;
      const vertical = x0 === x1;
      const slope = vertical ? 0 : (y1 - y0) / (x1 - x0);
      const first = Math.floor((from - plot.x) / CURVE_COLUMN);
      const last = Math.max(first, Math.ceil((to - plot.x) / CURVE_COLUMN) - 1);
      for (let column = first; column <= last; column += 1) {
        const start = Math.max(from, plot.x + column * CURVE_COLUMN);
        const end = Math.min(to, plot.x + (column + 1) * CURVE_COLUMN);
        const a = vertical ? y0 : y0 + (start - x0) * slope;
        const b = vertical ? y1 : y0 + (end - x0) * slope;
        const low = Math.max(plot.y, Math.min(a, b));
        const high = Math.min(bottom, Math.max(a, b));
        if (low > high) continue;
        const span = spans.get(column);
        if (span) {
          span.low = Math.min(span.low, low);
          span.high = Math.max(span.high, high);
        } else {
          spans.set(column, { low, high });
        }
      }
    };
    let previous: { x: number; y: number } | undefined;
    for (const point of line.drawn) {
      if (!isFinitePoint(point)) {
        previous = undefined;
        continue;
      }
      const here = { x: sx(point.x), y: sy(point.y) };
      if (previous) {
        if (line.step) {
          cover(previous.x, previous.y, here.x, previous.y);
          cover(here.x, previous.y, here.x, here.y);
        } else {
          cover(previous.x, previous.y, here.x, here.y);
        }
      }
      previous = here;
    }
    for (const [column, span] of spans) {
      boxes.push({
        x: plot.x + column * CURVE_COLUMN - CURVE_PAD,
        y: span.low - CURVE_PAD,
        width: CURVE_COLUMN + 2 * CURVE_PAD,
        height: span.high - span.low + 2 * CURVE_PAD,
      });
    }
  }
  return boxes;
}
