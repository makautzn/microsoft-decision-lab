import {
  Button,
  buttonClassNames,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components';
import { ChevronDown16Regular, ChevronRight16Regular } from '@fluentui/react-icons';
import {
  memo,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react';
import { formatInteger, formatNumber } from '../../format';
import {
  areaPath,
  clamp,
  curveBoxes,
  downsample,
  isFinitePoint,
  linePath,
  nearestIndex,
  niceTicks,
  placeBox,
  scaleLinear,
  sortedByX,
  spreadLabels,
  stepIndex,
  wrapLabel,
  type Box,
  type Scale,
  type XYPoint,
} from './chartMath';
import { TONES, type Tone } from './palette';
import { useElementWidth } from './useElementWidth';

export type { XYPoint } from './chartMath';

export interface XYSeries {
  id: string;
  label: string;
  points: readonly XYPoint[];
  line: 'solid' | 'dashed' | 'dotted';
  tone?: Tone;
  /** Hold each value until the next x (precision-recall curves). */
  step?: boolean;
  area?: boolean;
  dots?: boolean;
}

export interface XYMarker {
  id: string;
  kind: 'point' | 'vline' | 'hline';
  x?: number;
  y?: number;
  label: string;
  tone?: Tone;
}

/** Bars in a strip under the x axis, on the same x scale (for example how many orders fall in each bin). */
export interface XYStrip {
  label: string;
  bars: readonly { x: number; value: number }[];
}

export interface XYChartProps {
  /** The caption above the plot. It is a figcaption, not a heading. */
  title: string;
  /** The text alternative: what is plotted and the one-sentence reading. */
  description: string;
  xLabel: string;
  yLabel: string;
  xDomain: [number, number];
  yDomain: [number, number];
  xTicks?: readonly number[];
  yTicks?: readonly number[];
  formatX?: (n: number) => string;
  formatY?: (n: number) => string;
  /** Used in the readout and the data table when they should be more precise than the axis labels. */
  formatXReadout?: (n: number) => string;
  formatYReadout?: (n: number) => string;
  /** At most four series are drawn. */
  series: readonly XYSeries[];
  markers?: readonly XYMarker[];
  /** A thin dashed neutral line, such as the y = x diagonal. */
  reference?: { label: string; points: readonly XYPoint[] } | null;
  strip?: XYStrip | null;
  height?: number;
}

const MAX_SERIES = 4;
const MAX_DOTS = 60;
const TABLE_ROWS = 25;
const STRIP_HEIGHT = 24;
const NARROW_WIDTH = 420;
const SWATCH = 22;
const SWATCH_GAP = 6;
const COLUMN_GAP = 12;
const EPS = 1e-9;
const DEFAULT_TONES: readonly Tone[] = ['brand', 'neutral', 'caution', 'danger'];
const DASH: Record<XYSeries['line'], string | undefined> = {
  solid: undefined,
  dashed: '6 4',
  dotted: '0.5 5',
};
const REFERENCE_DASH = '4 4';
const IDLE_HINT = 'Point at the chart, or focus it and use the arrow keys, to read values.';
const KEY_HELP =
  'Use the left and right arrow keys to move the crosshair, Home and End to jump to the ends, Escape to clear it.';

const focusRing = {
  outline: `2px solid ${tokens.colorStrokeFocus2}`,
  outlineOffset: '2px',
} as const;

const useStyles = makeStyles({
  figure: {
    margin: 0,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXS,
  },
  caption: {
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
  },
  plot: {
    position: 'relative',
    minWidth: 0,
    touchAction: 'pan-y',
    borderRadius: tokens.borderRadiusSmall,
    ':focus-visible': focusRing,
  },
  svg: { display: 'block', maxWidth: '100%' },
  probe: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '10em',
    height: 0,
    visibility: 'hidden',
    pointerEvents: 'none',
    fontSize: tokens.fontSizeBase200,
  },
  hidden: {
    position: 'absolute',
    width: '1px',
    height: '1px',
    margin: '-1px',
    padding: 0,
    border: 0,
    overflow: 'hidden',
    clipPath: 'inset(50%)',
    whiteSpace: 'nowrap',
  },
  empty: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxSizing: 'border-box',
    minWidth: 0,
    margin: 0,
    padding: tokens.spacingHorizontalL,
    border: `1px dashed ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    textAlign: 'center',
  },
  readout: {
    margin: 0,
    minHeight: `calc(2 * ${tokens.lineHeightBase200})`,
    maxWidth: '72ch',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    fontVariantNumeric: 'tabular-nums',
    overflowWrap: 'anywhere',
  },
  readoutValue: { color: tokens.colorNeutralForeground1 },
  readoutHint: { color: tokens.colorNeutralForeground2 },
  // Set like a details summary (global.css): a 16px chevron and a semibold label in the primary text colour, also on hover and press.
  toggle: {
    alignSelf: 'flex-start',
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    fontWeight: tokens.fontWeightSemibold,
    lineHeight: tokens.lineHeightBase300,
    [`& .${buttonClassNames.icon}`]: { fontSize: '16px', width: '16px', height: '16px' },
    ':hover': {
      color: tokens.colorNeutralForeground1Hover,
      [`& .${buttonClassNames.icon}`]: { color: tokens.colorNeutralForeground1Hover },
    },
    ':hover:active,:active:focus-visible': {
      color: tokens.colorNeutralForeground1Pressed,
      [`& .${buttonClassNames.icon}`]: { color: tokens.colorNeutralForeground1Pressed },
    },
  },
  tableWrap: {
    minWidth: 0,
    maxHeight: '320px',
    overflow: 'auto',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    ':focus-visible': focusRing,
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    fontVariantNumeric: 'tabular-nums',
  },
  colHead: {
    position: 'sticky',
    top: 0,
    padding: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalM}`,
    backgroundColor: tokens.colorNeutralBackground1,
    borderBottom: `1px solid ${tokens.colorNeutralStroke1}`,
    color: tokens.colorNeutralForeground2,
    fontWeight: tokens.fontWeightSemibold,
    textAlign: 'right',
  },
  rowHead: {
    padding: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalM}`,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    fontWeight: tokens.fontWeightRegular,
    textAlign: 'left',
  },
  cell: {
    padding: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalM}`,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    textAlign: 'right',
  },
  left: { textAlign: 'left' },
  svgText: {
    fontFamily: 'inherit',
    fontSize: tokens.fontSizeBase200,
    fontVariantNumeric: 'tabular-nums',
  },
  tick: { fill: tokens.colorNeutralForeground2 },
  strong: { fill: tokens.colorNeutralForeground1 },
  halo: {
    stroke: tokens.colorNeutralBackground1,
    strokeWidth: '3px',
    strokeLinejoin: 'round',
    paintOrder: 'stroke',
  },
});

interface SeriesModel {
  id: string;
  label: string;
  line: XYSeries['line'];
  color: string;
  fill: string;
  step: boolean;
  area: boolean;
  dots: boolean;
  /** Ordered by x. A point that is not finite is a gap where the line breaks. */
  drawn: readonly XYPoint[];
  /** The finite points: what readouts and the data table use. */
  points: readonly XYPoint[];
  xs: readonly number[];
  lineD: string;
  areaD: string;
  dotPx: readonly XYPoint[];
}

interface Tick {
  value: number;
  label: string;
}

interface XTick extends Tick {
  x: number;
  labelX: number;
}

interface LegendItem {
  key: string;
  kind: 'series' | 'reference' | 'strip';
  color: string;
  dash: string | undefined;
  text: string;
  lines: string[];
  /** Where the line ends, so the label can sit level with it. */
  last: XYPoint | undefined;
  x: number;
  y: number;
}

interface MarkerModel {
  id: string;
  kind: XYMarker['kind'];
  px: number;
  py: number;
  color: string;
  lines: string[];
  labelX: number;
  labelY: number;
  anchor: 'start' | 'end';
}

interface StripModel {
  label: string;
  baseline: number;
  rects: Box[];
  xs: number[];
  values: number[];
}

interface Formatters {
  x: (n: number) => string;
  y: (n: number) => string;
  readX: (n: number) => string;
  readY: (n: number) => string;
}

interface ChartModel {
  width: number;
  height: number;
  lineH: number;
  plot: Box;
  xDomain: [number, number];
  sx: Scale;
  sy: Scale;
  xLabel: string;
  yLabel: string;
  xTicks: XTick[];
  yTicks: Tick[];
  xTitleY: number;
  series: SeriesModel[];
  reference: string | null;
  legend: LegendItem[];
  markers: MarkerModel[];
  strip: StripModel | null;
  /** The x values the crosshair can stop at. */
  gridXs: number[];
  fmt: Formatters;
}

interface ModelInput {
  series: readonly XYSeries[];
  markers: readonly XYMarker[];
  reference: XYChartProps['reference'];
  strip: XYStrip | null;
  xDomain: readonly [number, number];
  yDomain: readonly [number, number];
  xTicks: readonly number[] | undefined;
  yTicks: readonly number[] | undefined;
  xLabel: string;
  yLabel: string;
  fmt: Formatters;
  width: number;
  height: number;
  fontPx: number;
}

function finiteDomain(domain: readonly [number, number]): [number, number] {
  const [a, b] = domain;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return [0, 1];
  if (a === b) return [a - 0.5, a + 0.5];
  return a < b ? [a, b] : [b, a];
}

function within(value: number, domain: readonly [number, number]): boolean {
  const slack = (domain[1] - domain[0]) * EPS;
  return Number.isFinite(value) && value >= domain[0] - slack && value <= domain[1] + slack;
}

function pickTicks(
  domain: readonly [number, number],
  custom: readonly number[] | undefined,
  count: number,
): number[] {
  return (custom ?? niceTicks(domain[0], domain[1], count)).filter((value) =>
    within(value, domain),
  );
}

function prepareSeries(series: XYSeries, index: number): SeriesModel {
  const tone = series.tone ?? DEFAULT_TONES[index % DEFAULT_TONES.length] ?? 'brand';
  const drawn = sortedByX(series.points);
  const points = drawn.filter(isFinitePoint);
  return {
    id: series.id,
    label: series.label,
    line: series.line,
    color: TONES[tone].icon,
    fill: TONES[tone].fill,
    step: series.step === true,
    area: series.area === true,
    dots: series.dots === true || points.length === 1,
    drawn,
    points,
    xs: points.map((point) => point.x),
    lineD: '',
    areaD: '',
    dotPx: [],
  };
}

/** The point a series reads at `x`: its nearest point, or for a step curve the value it holds there. */
function lookup(series: SeriesModel, x: number): XYPoint | undefined {
  const { points, xs } = series;
  const first = xs[0];
  const last = xs[xs.length - 1];
  if (first === undefined || last === undefined || x < first - EPS || x > last + EPS)
    return undefined;
  if (series.step) {
    const held = points[stepIndex(xs, x)];
    return held ? { x, y: held.y } : undefined;
  }
  return points[nearestIndex(xs, x)];
}

function readoutParts(model: ChartModel, x: number): { label: string; value: string }[] {
  const parts = [{ label: model.xLabel, value: model.fmt.readX(x) }];
  for (const series of model.series) {
    const point = lookup(series, x);
    parts.push({ label: series.label, value: point ? model.fmt.readY(point.y) : '–' });
  }
  if (model.strip) {
    const count = model.strip.values[nearestIndex(model.strip.xs, x)];
    parts.push({
      label: model.strip.label,
      value: count === undefined ? '–' : formatInteger(count),
    });
  }
  return parts;
}

function readoutText(model: ChartModel, index: number): string {
  const x = model.gridXs[index];
  if (x === undefined) return '';
  return readoutParts(model, x)
    .map((part) => `${part.label} ${part.value}`)
    .join(' · ');
}

type LabelBox = Box & { anchor: 'start' | 'end' };

function legendItem(
  key: string,
  kind: LegendItem['kind'],
  color: string,
  dash: string | undefined,
  text: string,
  last: XYPoint | undefined,
): LegendItem {
  return { key, kind, color, dash, text, lines: [], last, x: 0, y: 0 };
}

function computeModel(input: ModelInput): ChartModel | null {
  const { width, fmt } = input;
  const lineH = Math.round(input.fontPx * 1.25);
  const charW = (input.fontPx * 7) / 12;
  const prepared = input.series.slice(0, MAX_SERIES).map(prepareSeries);
  if (!prepared.some((item) => item.points.length > 0)) return null;

  const xDomain = finiteDomain(input.xDomain);
  const yDomain = finiteDomain(input.yDomain);
  const referencePoints = input.reference
    ? sortedByX(input.reference.points).filter(isFinitePoint)
    : [];
  const referenceLabel =
    input.reference && referencePoints.length > 1 ? input.reference.label : null;
  const stripBars = (input.strip?.bars ?? [])
    .filter((bar) => Number.isFinite(bar.x) && Number.isFinite(bar.value) && bar.value >= 0)
    .sort((a, b) => a.x - b.x);
  const stripLabel = input.strip && stripBars.length > 0 ? input.strip.label : null;

  const narrow = width < NARROW_WIDTH;
  const top = lineH + 12;
  const tickBand = 8 + lineH;
  const stripBand = stripLabel === null ? 0 : 6 + STRIP_HEIGHT;
  const bottomBand = tickBand + stripBand + 4 + lineH + 4;
  const plotH = Math.max(96, input.height - top - bottomBand);

  const yCount = clamp(Math.floor(plotH / (lineH * 2.6)), 2, 8);
  const yTicks = pickTicks(yDomain, input.yTicks, yCount).map((value) => ({
    value,
    label: fmt.y(value),
  }));
  const left = Math.max(
    32,
    Math.ceil(Math.max(0, ...yTicks.map((tick) => tick.label.length)) * charW) + 14,
  );

  const legend: LegendItem[] = prepared.map((item) =>
    legendItem(
      `series:${item.id}`,
      'series',
      item.color,
      DASH[item.line],
      item.label,
      item.points[item.points.length - 1],
    ),
  );
  if (referenceLabel !== null) {
    const last = referencePoints[referencePoints.length - 1];
    legend.push(
      legendItem(
        'reference',
        'reference',
        tokens.colorNeutralForeground3,
        REFERENCE_DASH,
        referenceLabel,
        last,
      ),
    );
  }
  if (stripLabel !== null) {
    legend.push(
      legendItem(
        'strip',
        'strip',
        tokens.colorNeutralForeground4,
        undefined,
        stripLabel,
        undefined,
      ),
    );
  }
  const longest = Math.max(1, ...legend.map((item) => item.text.length));
  const columnCap = clamp(Math.round(width * 0.32), 96, 220);
  const columnW = narrow
    ? 0
    : clamp(Math.ceil(longest * charW) + SWATCH + SWATCH_GAP, 96, columnCap);
  const textChars = Math.max(
    6,
    Math.floor(((narrow ? width - 24 : columnW) - SWATCH - SWATCH_GAP) / charW),
  );
  for (const item of legend) item.lines = wrapLabel(item.text, textChars, 3);
  const legendBlock = narrow
    ? 8 + legend.reduce((sum, item) => sum + item.lines.length * lineH + 6, 0)
    : 0;

  const right = narrow ? 16 : COLUMN_GAP + columnW + 4;
  const plotW = Math.max(120, width - left - right);
  const plotRight = left + plotW;
  const plotBottom = top + plotH;
  const plot: Box = { x: left, y: top, width: plotW, height: plotH };
  const sx = scaleLinear(xDomain, [left, plotRight]);
  const sy = scaleLinear(yDomain, [plotBottom, top]);

  const widest = Math.max(
    1,
    ...pickTicks(xDomain, input.xTicks, 5).map((value) => fmt.x(value).length),
  );
  const xCount = clamp(Math.floor(plotW / (widest * charW + 24)), 2, 10);
  const xTicks: XTick[] = [];
  let edge = -Infinity;
  for (const value of pickTicks(xDomain, input.xTicks, xCount)) {
    const label = fmt.x(value);
    const half = (label.length * charW) / 2;
    const x = sx(value);
    if (x - half < edge + 6) continue;
    xTicks.push({ value, label, x, labelX: clamp(x, half, Math.max(half, width - half)) });
    edge = x + half;
  }

  const baseline = clamp(sy(0), top, plotBottom);
  const series = prepared.map((item): SeriesModel => {
    const mode = item.step ? 'step-after' : 'linear';
    const visible = item.dots
      ? item.points.filter((p) => within(p.x, xDomain) && within(p.y, yDomain))
      : [];
    return {
      ...item,
      lineD: linePath(item.drawn, sx, sy, mode),
      areaD: item.area ? areaPath(item.points, sx, sy, baseline, mode) : '',
      dotPx: downsample(visible, MAX_DOTS).map((p) => ({ x: sx(p.x), y: sy(p.y) })),
    };
  });

  let strip: StripModel | null = null;
  if (stripLabel !== null) {
    const stripBase = plotBottom + tickBand + 6 + STRIP_HEIGHT;
    const gaps: number[] = [];
    for (let i = 1; i < stripBars.length; i += 1) {
      const gap = (stripBars[i]?.x ?? 0) - (stripBars[i - 1]?.x ?? 0);
      if (gap > 0) gaps.push(gap);
    }
    gaps.sort((a, b) => a - b);
    const medianGap = gaps[Math.floor(gaps.length / 2)];
    const barW =
      medianGap === undefined
        ? 12
        : Math.max(3, medianGap * (plotW / (xDomain[1] - xDomain[0])) * 0.8);
    const maxValue = Math.max(0, ...stripBars.map((bar) => bar.value));
    strip = {
      label: stripLabel,
      baseline: stripBase,
      rects: stripBars.map((bar) => {
        const barH =
          bar.value > 0 && maxValue > 0 ? Math.max(1, (bar.value / maxValue) * STRIP_HEIGHT) : 0;
        return { x: sx(bar.x) - barW / 2, y: stripBase - barH, width: barW, height: barH };
      }),
      xs: stripBars.map((bar) => bar.x),
      values: stripBars.map((bar) => bar.value),
    };
  }

  if (narrow) {
    let y = plotBottom + bottomBand + 8;
    for (const item of legend) {
      const h = item.lines.length * lineH;
      item.x = 12;
      item.y = y + h / 2;
      y += h + 6;
    }
  } else {
    const floating = legend.filter((item) => item.kind !== 'strip');
    const slots = floating.map((item) => ({
      y: clamp(sy(item.last?.y ?? yDomain[0]), top, plotBottom),
      height: item.lines.length * lineH,
    }));
    const centres = spreadLabels(slots, top, plotBottom, 4);
    floating.forEach((item, i) => {
      item.x = plotRight + COLUMN_GAP;
      item.y = centres[i] ?? top;
    });
    for (const item of legend) {
      if (item.kind === 'strip' && strip) {
        item.x = plotRight + COLUMN_GAP;
        item.y = strip.baseline - STRIP_HEIGHT / 2;
      }
    }
  }

  const anchors: { marker: XYMarker; px: number; py: number }[] = [];
  for (const marker of input.markers) {
    const { x, y } = marker;
    const hasX = x !== undefined && within(x, xDomain);
    const hasY = y !== undefined && within(y, yDomain);
    const drawable = marker.kind === 'point' ? hasX && hasY : marker.kind === 'vline' ? hasX : hasY;
    if (drawable)
      anchors.push({
        marker,
        px: x === undefined ? left : sx(x),
        py: y === undefined ? top : sy(y),
      });
  }
  const occupied: Box[] = [
    ...anchors.map(({ marker, px, py }): Box =>
      marker.kind === 'point'
        ? { x: px - 7, y: py - 7, width: 14, height: 14 }
        : marker.kind === 'vline'
          ? { x: px - 1, y: top, width: 2, height: plotH }
          : { x: left, y: py - 1, width: plotW, height: 2 },
    ),
    ...curveBoxes(series, sx, sy, plot),
  ];
  const markers = anchors.map(({ marker, px, py }): MarkerModel => {
    const lines = wrapLabel(marker.label, 22, 2);
    const w = Math.ceil(Math.max(1, ...lines.map((line) => line.length)) * charW) + 2;
    const h = lines.length * lineH;
    const box = (x: number, y: number, anchor: LabelBox['anchor']): LabelBox => ({
      x,
      y,
      width: w,
      height: h,
      anchor,
    });
    let options: LabelBox[];
    if (marker.kind === 'point') {
      options = [
        box(px + 9, py - h - 2, 'start'),
        box(px + 9, py + 2, 'start'),
        box(px - 9 - w, py - h - 2, 'end'),
        box(px - 9 - w, py + 2, 'end'),
      ];
    } else if (marker.kind === 'vline') {
      const rows = [0, 1, 2].map((k) => top + 4 + k * (h + 2));
      options = [
        ...rows.map((y) => box(px + 6, y, 'start')),
        ...rows.map((y) => box(px - 6 - w, y, 'end')),
      ];
    } else {
      options = [box(plotRight - 4 - w, py - h - 3, 'end'), box(plotRight - 4 - w, py + 3, 'end')];
    }
    const spot = placeBox(options, occupied, plot) ?? box(px, py, 'start');
    occupied.push(spot);
    return {
      id: marker.id,
      kind: marker.kind,
      px,
      py,
      color:
        marker.kind === 'point' && marker.tone !== 'neutral'
          ? TONES[marker.tone ?? 'brand'].icon
          : tokens.colorNeutralForeground1,
      lines,
      labelX: spot.anchor === 'start' ? spot.x : spot.x + spot.width,
      labelY: spot.y,
      anchor: spot.anchor,
    };
  });

  let grid: SeriesModel | undefined;
  for (const item of prepared) if (!grid || item.xs.length > grid.xs.length) grid = item;
  const gridXs = (grid?.xs ?? []).filter((x, i, all) => i === 0 || x !== all[i - 1]);

  return {
    width,
    height: top + plotH + bottomBand + legendBlock,
    lineH,
    plot,
    xDomain,
    sx,
    sy,
    xLabel: input.xLabel,
    yLabel: input.yLabel,
    xTicks,
    yTicks,
    xTitleY: plotBottom + tickBand + stripBand + 4,
    series,
    reference: referenceLabel === null ? null : linePath(referencePoints, sx, sy),
    legend,
    markers,
    strip,
    gridXs,
    fmt,
  };
}

interface LayerProps {
  model: ChartModel;
  clipId: string;
}

/** Everything that does not move with the crosshair. Memoised on the model so a pointer move does not redraw it. */
const ChartLayer = memo(function ChartLayer({ model, clipId }: LayerProps): ReactElement {
  const styles = useStyles();
  const { plot, sy, lineH } = model;
  const plotRight = plot.x + plot.width;
  const plotBottom = plot.y + plot.height;
  const clip = `url(#${clipId})`;
  const mutedClass = mergeClasses(styles.svgText, styles.tick);
  const strongClass = mergeClasses(styles.svgText, styles.strong);
  const haloClass = mergeClasses(styles.svgText, styles.strong, styles.halo);

  return (
    <>
      <defs>
        <clipPath id={clipId}>
          <rect x={plot.x - 3} y={plot.y - 3} width={plot.width + 6} height={plot.height + 6} />
        </clipPath>
      </defs>
      <text x={0} y={2} dy="0.71em" className={mutedClass}>
        {model.yLabel}
      </text>
      {model.yTicks.map((tick) => {
        const y = sy(tick.value);
        return (
          <g key={tick.value}>
            <line
              x1={plot.x}
              x2={plotRight}
              y1={y}
              y2={y}
              stroke={tokens.colorNeutralStroke2}
              strokeWidth={1}
              shapeRendering="crispEdges"
            />
            <text x={plot.x - 8} y={y} dy="0.32em" textAnchor="end" className={mutedClass}>
              {tick.label}
            </text>
          </g>
        );
      })}
      <line
        x1={plot.x}
        x2={plotRight}
        y1={plotBottom}
        y2={plotBottom}
        stroke={tokens.colorNeutralStroke1}
        strokeWidth={1}
        shapeRendering="crispEdges"
      />
      <line
        x1={plot.x}
        x2={plot.x}
        y1={plot.y}
        y2={plotBottom}
        stroke={tokens.colorNeutralStroke1}
        strokeWidth={1}
        shapeRendering="crispEdges"
      />
      {model.xTicks.map((tick) => (
        <g key={tick.value}>
          <line
            x1={tick.x}
            x2={tick.x}
            y1={plotBottom}
            y2={plotBottom + 4}
            stroke={tokens.colorNeutralStroke1}
            strokeWidth={1}
            shapeRendering="crispEdges"
          />
          <text
            x={tick.labelX}
            y={plotBottom + 8}
            dy="0.71em"
            textAnchor="middle"
            className={mutedClass}
          >
            {tick.label}
          </text>
        </g>
      ))}
      <text
        x={plot.x + plot.width / 2}
        y={model.xTitleY}
        dy="0.71em"
        textAnchor="middle"
        className={mutedClass}
      >
        {model.xLabel}
      </text>

      {model.reference !== null && (
        <path
          d={model.reference}
          fill="none"
          stroke={tokens.colorNeutralForeground3}
          strokeWidth={1}
          strokeDasharray={REFERENCE_DASH}
          clipPath={clip}
        />
      )}
      {[...model.series].reverse().map((item) => (
        <g key={item.id} clipPath={clip}>
          {item.areaD !== '' && (
            <path d={item.areaD} fill={item.fill} fillOpacity={0.12} stroke="none" />
          )}
          <path
            d={item.lineD}
            fill="none"
            stroke={item.color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap={item.line === 'dotted' ? 'round' : 'butt'}
            strokeDasharray={DASH[item.line]}
          />
        </g>
      ))}
      {model.series.map((item) => (
        <g key={`dots:${item.id}`}>
          {item.dotPx.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={3.5}
              fill={item.color}
              stroke={tokens.colorNeutralBackground1}
              strokeWidth={1.5}
            />
          ))}
        </g>
      ))}

      {model.markers.map((marker) => (
        <g key={marker.id}>
          {marker.kind === 'vline' && (
            <line
              x1={marker.px}
              x2={marker.px}
              y1={plot.y}
              y2={plotBottom}
              stroke={marker.color}
              strokeWidth={1.5}
            />
          )}
          {marker.kind === 'hline' && (
            <line
              x1={plot.x}
              x2={plotRight}
              y1={marker.py}
              y2={marker.py}
              stroke={marker.color}
              strokeWidth={1.5}
            />
          )}
          {marker.kind === 'point' && (
            <circle
              cx={marker.px}
              cy={marker.py}
              r={5}
              fill={marker.color}
              stroke={tokens.colorNeutralBackground1}
              strokeWidth={2}
            />
          )}
          {marker.lines.map((line, i) => (
            <text
              key={i}
              x={marker.labelX}
              y={marker.labelY + (i + 0.5) * lineH}
              dy="0.32em"
              textAnchor={marker.anchor}
              className={haloClass}
            >
              {line}
            </text>
          ))}
        </g>
      ))}

      {model.strip && (
        <g>
          <line
            x1={plot.x}
            x2={plotRight}
            y1={model.strip.baseline}
            y2={model.strip.baseline}
            stroke={tokens.colorNeutralStroke1}
            strokeWidth={1}
            shapeRendering="crispEdges"
          />
          {model.strip.rects.map(
            (rect, i) =>
              rect.height > 0 && (
                <rect
                  key={i}
                  x={rect.x}
                  y={rect.y}
                  width={rect.width}
                  height={rect.height}
                  fill={tokens.colorNeutralForeground4}
                />
              ),
          )}
        </g>
      )}

      {model.legend.map((item) => {
        const first = item.y - ((item.lines.length - 1) * lineH) / 2;
        return (
          <g key={item.key}>
            {item.kind === 'strip' ? (
              [2, 9, 16].map((dx, i) => {
                const barH = [6, 12, 8][i] ?? 6;
                return (
                  <rect
                    key={dx}
                    x={item.x + dx}
                    y={item.y + 6 - barH}
                    width={4}
                    height={barH}
                    fill={tokens.colorNeutralForeground4}
                  />
                );
              })
            ) : (
              <line
                x1={item.x}
                x2={item.x + SWATCH}
                y1={item.y}
                y2={item.y}
                stroke={item.color}
                strokeWidth={item.kind === 'reference' ? 1 : 2}
                strokeDasharray={item.dash}
                strokeLinecap={item.dash === DASH.dotted ? 'round' : 'butt'}
              />
            )}
            {item.lines.map((line, i) => (
              <text
                key={i}
                x={item.x + SWATCH + SWATCH_GAP}
                y={first + i * lineH}
                dy="0.32em"
                className={strongClass}
              >
                {line}
              </text>
            ))}
          </g>
        );
      })}
    </>
  );
});

function CursorLayer({ model, index }: { model: ChartModel; index: number }): ReactElement | null {
  const x = model.gridXs[index];
  if (x === undefined) return null;
  const { plot, sx, sy } = model;
  const px = sx(x);
  return (
    <g pointerEvents="none">
      <line
        x1={px}
        x2={px}
        y1={plot.y}
        y2={plot.y + plot.height}
        stroke={tokens.colorNeutralForeground3}
        strokeWidth={1}
        shapeRendering="crispEdges"
      />
      {model.series.map((item) => {
        const point = lookup(item, x);
        if (!point) return null;
        const py = sy(point.y);
        if (py < plot.y - 1 || py > plot.y + plot.height + 1) return null;
        return (
          <circle
            key={item.id}
            cx={item.step ? px : sx(point.x)}
            cy={py}
            r={4}
            fill={item.color}
            stroke={tokens.colorNeutralBackground1}
            strokeWidth={2}
          />
        );
      })}
    </g>
  );
}

function DataTable({
  model,
  id,
  title,
}: {
  model: ChartModel;
  id: string;
  title: string;
}): ReactElement {
  const styles = useStyles();
  const xs = useMemo(() => downsample(model.gridXs, TABLE_ROWS), [model]);
  const heads = [
    model.xLabel,
    ...model.series.map((item) => item.label),
    ...(model.strip ? [model.strip.label] : []),
  ];
  return (
    <div
      id={id}
      className={styles.tableWrap}
      role="region"
      tabIndex={0}
      aria-label={`Data for ${title}`}
    >
      <table className={styles.table}>
        <caption className={styles.hidden}>{title}</caption>
        <thead>
          <tr>
            {heads.map((head, i) => (
              <th
                key={i}
                scope="col"
                className={mergeClasses(styles.colHead, i === 0 && styles.left)}
              >
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {xs.map((x) => {
            const [first, ...rest] = readoutParts(model, x);
            return (
              <tr key={x}>
                <th scope="row" className={styles.rowHead}>
                  {first?.value}
                </th>
                {rest.map((part, i) => (
                  <td key={i} className={styles.cell}>
                    {part.value}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const NO_MARKERS: readonly XYMarker[] = [];

export function XYChart(props: XYChartProps): ReactElement {
  const { title, description, xLabel, yLabel, xDomain, yDomain, xTicks, yTicks, series } = props;
  const { markers = NO_MARKERS, reference = null, strip = null, height = 280 } = props;
  const fmtX = props.formatX ?? formatNumber;
  const fmtY = props.formatY ?? formatNumber;
  const readX = props.formatXReadout ?? fmtX;
  const readY = props.formatYReadout ?? fmtY;

  const styles = useStyles();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [plotRef, width] = useElementWidth<HTMLDivElement>(640);
  // Presenter mode scales the type tokens, so the layout measures what 10em is instead of assuming 12 px.
  const [probeRef, probeWidth] = useElementWidth<HTMLSpanElement>(120);
  const svgRef = useRef<SVGSVGElement>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [tableOpen, setTableOpen] = useState(false);

  const fontPx = clamp(probeWidth / 10, 10, 40);
  const model = useMemo(
    () =>
      computeModel({
        series,
        markers,
        reference,
        strip,
        xDomain,
        yDomain,
        xTicks,
        yTicks,
        xLabel,
        yLabel,
        fmt: { x: fmtX, y: fmtY, readX, readY },
        width,
        height,
        fontPx,
      }),
    [
      series,
      markers,
      reference,
      strip,
      xDomain,
      yDomain,
      xTicks,
      yTicks,
      xLabel,
      yLabel,
      fmtX,
      fmtY,
      readX,
      readY,
      width,
      height,
      fontPx,
    ],
  );

  if (model === null) {
    return (
      <figure className={styles.figure}>
        <figcaption className={styles.caption}>{title}</figcaption>
        <p className={styles.empty} style={{ minHeight: height }}>
          No data to plot yet.
        </p>
      </figure>
    );
  }

  const locate = (event: ReactPointerEvent<HTMLDivElement>): number | null => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const px = ((event.clientX - rect.left) / rect.width) * model.width;
    const py = ((event.clientY - rect.top) / rect.height) * model.height;
    const { plot, xDomain: domain } = model;
    if (
      px < plot.x - 8 ||
      px > plot.x + plot.width + 8 ||
      py < plot.y - 8 ||
      py > plot.y + plot.height + 8
    )
      return null;
    const x = domain[0] + ((px - plot.x) / plot.width) * (domain[1] - domain[0]);
    const index = nearestIndex(model.gridXs, x);
    return index < 0 ? null : index;
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || model.gridXs.length === 0) return;
    const last = model.gridXs.length - 1;
    let next: number | null;
    switch (event.key) {
      case 'ArrowRight':
        next = cursor === null ? 0 : Math.min(last, cursor + 1);
        break;
      case 'ArrowLeft':
        next = cursor === null ? last : Math.max(0, cursor - 1);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      case 'Escape':
        if (cursor === null) return;
        event.stopPropagation();
        next = null;
        break;
      default:
        return;
    }
    event.preventDefault();
    setCursor(next);
    setAnnouncement(next === null ? '' : readoutText(model, next));
  };

  const readout = cursor === null ? null : readoutText(model, cursor);

  return (
    <figure className={styles.figure}>
      <figcaption className={styles.caption}>{title}</figcaption>
      <div
        ref={plotRef}
        className={styles.plot}
        role="group"
        tabIndex={0}
        aria-label={`${title}. ${KEY_HELP}`}
        onKeyDown={onKeyDown}
        onPointerMove={(event) => setCursor(locate(event))}
        onPointerDown={(event) => setCursor(locate(event))}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch') setCursor(null);
        }}
        onBlur={() => {
          setCursor(null);
          setAnnouncement('');
        }}
      >
        <span id={`xy-desc-${uid}`} hidden>
          {description}
        </span>
        <svg
          ref={svgRef}
          role="img"
          aria-labelledby={`xy-desc-${uid}`}
          className={styles.svg}
          width="100%"
          height={model.height}
          viewBox={`0 0 ${model.width} ${model.height}`}
        >
          <ChartLayer model={model} clipId={`xy-clip-${uid}`} />
          {cursor !== null && <CursorLayer model={model} index={cursor} />}
        </svg>
        <span ref={probeRef} className={styles.probe} aria-hidden="true" />
      </div>
      <p
        className={mergeClasses(
          styles.readout,
          readout === null ? styles.readoutHint : styles.readoutValue,
        )}
        aria-hidden="true"
      >
        {readout ?? IDLE_HINT}
      </p>
      <div className={styles.hidden} aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      <Button
        className={styles.toggle}
        appearance="subtle"
        size="small"
        icon={tableOpen ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
        aria-expanded={tableOpen}
        aria-controls={tableOpen ? `xy-table-${uid}` : undefined}
        onClick={() => setTableOpen((open) => !open)}
      >
        {tableOpen ? 'Hide data table' : 'Show data table'}
      </Button>
      {tableOpen && <DataTable model={model} id={`xy-table-${uid}`} title={title} />}
    </figure>
  );
}
