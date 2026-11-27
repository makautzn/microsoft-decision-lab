import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { formatInteger, formatNumber, formatPercent, formatUsd } from '../../format';
import { niceTicks } from './chartMath';
import type { XYPoint } from './chartMath';
import {
  describeExpectedCost,
  describeGains,
  describePrecisionRecall,
  describeReliability,
  describeRoc,
} from './chartText';
import type { Tone } from './palette';
import { XYChart } from './XYChart';
import type { XYChartProps, XYMarker, XYSeries, XYStrip } from './XYChart';

export type { XYPoint } from './chartMath';

/** One curve to draw. `line` and `tone` default by position so an overlay is still told apart without colour. */
export interface ChartSeriesInput {
  id: string;
  label: string;
  points: readonly XYPoint[];
  line?: XYSeries['line'];
  tone?: Tone;
}

interface ChartCommonProps {
  /** One to four curves. The first is the one the generated description reads in detail. */
  series: readonly ChartSeriesInput[];
  /** Replaces the default caption. */
  title?: string;
  /** Replaces the description generated from the data. */
  description?: string;
  height?: number;
}

const LINES: readonly XYSeries['line'][] = ['solid', 'dashed', 'dotted', 'dashed'];
const MAX_SERIES = 4;
const UNIT: [number, number] = [0, 1];
const DIAGONAL: readonly XYPoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];
const NO_MARKERS: readonly XYMarker[] = [];

const percentTick = (value: number): string => formatPercent(value, 0);
const percentReadout = (value: number): string => formatPercent(value, 1);

function toLines(
  series: readonly ChartSeriesInput[],
  extras: { step?: boolean; dots?: boolean } = {},
): XYSeries[] {
  return series.slice(0, MAX_SERIES).map((item, index) => ({
    id: item.id,
    label: item.label,
    points: item.points,
    tone: item.tone,
    line: item.line ?? LINES[index] ?? 'solid',
    ...extras,
  }));
}

/** Axes and formats shared by the four charts whose both axes are shares between 0 and 100%. */
const PERCENT_AXES = {
  xDomain: UNIT,
  yDomain: UNIT,
  formatX: percentTick,
  formatY: percentTick,
  formatXReadout: percentReadout,
  formatYReadout: percentReadout,
} satisfies Partial<XYChartProps>;

function diagonal(label: string): NonNullable<XYChartProps['reference']> {
  return { label, points: DIAGONAL };
}

export interface PrecisionRecallChartProps extends ChartCommonProps {
  /** Share of orders that are fraud. Draws the no-skill line a model that guessed would sit on. */
  prevalence?: number;
  operating?: { recall: number; precision: number; label: string };
}

export function PrecisionRecallChart({
  series,
  prevalence,
  operating,
  title = 'Precision against recall',
  description,
  height,
}: PrecisionRecallChartProps): ReactElement {
  const lines = useMemo(() => toLines(series, { step: true }), [series]);
  const reference = useMemo<XYChartProps['reference']>(
    () =>
      prevalence !== undefined && Number.isFinite(prevalence)
        ? {
            label: `No skill: prevalence ${formatPercent(prevalence, 1)}`,
            points: [
              { x: 0, y: prevalence },
              { x: 1, y: prevalence },
            ],
          }
        : null,
    [prevalence],
  );
  const markers = useMemo<readonly XYMarker[]>(
    () =>
      operating
        ? [
            {
              id: 'operating',
              kind: 'point',
              x: operating.recall,
              y: operating.precision,
              label: operating.label,
            },
          ]
        : NO_MARKERS,
    [operating],
  );
  const text = useMemo(
    () => description ?? describePrecisionRecall({ series, prevalence, operating }),
    [description, series, prevalence, operating],
  );
  return (
    <XYChart
      {...PERCENT_AXES}
      title={title}
      description={text}
      xLabel="Recall"
      yLabel="Precision"
      series={lines}
      markers={markers}
      reference={reference}
      height={height}
    />
  );
}

export interface RocChartProps extends ChartCommonProps {
  operating?: { fpr: number; tpr: number; label: string };
}

export function RocChart({
  series,
  operating,
  title = 'True positive rate against false positive rate',
  description,
  height,
}: RocChartProps): ReactElement {
  const lines = useMemo(() => toLines(series), [series]);
  const reference = useMemo(() => diagonal('Chance'), []);
  const markers = useMemo<readonly XYMarker[]>(
    () =>
      operating
        ? [
            {
              id: 'operating',
              kind: 'point',
              x: operating.fpr,
              y: operating.tpr,
              label: operating.label,
            },
          ]
        : NO_MARKERS,
    [operating],
  );
  const text = useMemo(
    () => description ?? describeRoc({ series, operating }),
    [description, series, operating],
  );
  return (
    <XYChart
      {...PERCENT_AXES}
      title={title}
      description={text}
      xLabel="False positive rate"
      yLabel="True positive rate"
      series={lines}
      markers={markers}
      reference={reference}
      height={height}
    />
  );
}

export interface ReliabilityChartProps extends ChartCommonProps {
  /** How many orders fall in each predicted-probability bin. Drawn as a strip under the x axis. */
  bins?: readonly { predicted: number; count: number }[];
}

export function ReliabilityChart({
  series,
  bins,
  title = 'Observed frequency against predicted probability',
  description,
  height,
}: ReliabilityChartProps): ReactElement {
  const lines = useMemo(() => toLines(series, { dots: true }), [series]);
  const reference = useMemo(() => diagonal('Perfectly calibrated'), []);
  const strip = useMemo<XYStrip | null>(
    () =>
      bins && bins.length > 0
        ? {
            label: 'Orders per bin',
            bars: bins.map((bin) => ({ x: bin.predicted, value: bin.count })),
          }
        : null,
    [bins],
  );
  const text = useMemo(
    () => description ?? describeReliability({ series, bins }),
    [description, series, bins],
  );
  return (
    <XYChart
      {...PERCENT_AXES}
      title={title}
      description={text}
      xLabel="Predicted probability"
      yLabel="Observed frequency"
      series={lines}
      reference={reference}
      strip={strip}
      height={height}
    />
  );
}

export interface GainsChartProps extends ChartCommonProps {
  /** The share of orders the team can review in a day. Draws a vertical line. */
  capacity?: { share: number; label: string };
}

export function GainsChart({
  series,
  capacity,
  title = 'Share of fraud caught against share of orders reviewed',
  description,
  height,
}: GainsChartProps): ReactElement {
  const lines = useMemo(() => toLines(series), [series]);
  const reference = useMemo(() => diagonal('Random order'), []);
  const markers = useMemo<readonly XYMarker[]>(
    () =>
      capacity && Number.isFinite(capacity.share)
        ? [{ id: 'capacity', kind: 'vline', x: capacity.share, label: capacity.label }]
        : NO_MARKERS,
    [capacity],
  );
  const text = useMemo(
    () => description ?? describeGains({ series, capacity }),
    [description, series, capacity],
  );
  return (
    <XYChart
      {...PERCENT_AXES}
      title={title}
      description={text}
      xLabel="Share of orders reviewed, riskiest first"
      yLabel="Share of fraud caught"
      series={lines}
      markers={markers}
      reference={reference}
      height={height}
    />
  );
}

function wholeUsd(value: number): string {
  return `${value < 0 ? '-' : ''}$${formatInteger(Math.abs(value))}`;
}

function compactUsd(value: number): string {
  const sign = value < 0 ? '-' : '';
  const magnitude = Math.abs(value);
  if (magnitude >= 1_000_000) return `${sign}$${formatNumber(magnitude / 1_000_000)}M`;
  if (magnitude >= 1_000) return `${sign}$${formatNumber(magnitude / 1_000)}k`;
  return wholeUsd(value);
}

/** Axis labels that stay short on big numbers and keep cents on small ones. */
function costTickFormat(top: number): (value: number) => string {
  if (top >= 10_000) return compactUsd;
  if (top >= 10) return wholeUsd;
  return formatUsd;
}

/** Starts at zero and ends on a round number above the highest cost. */
function costDomain(
  series: readonly ChartSeriesInput[],
  optimumCost: number | undefined,
): [number, number] {
  let lo = 0;
  let hi = 0;
  for (const item of series.slice(0, MAX_SERIES)) {
    for (const point of item.points) {
      if (!Number.isFinite(point.y)) continue;
      lo = Math.min(lo, point.y);
      hi = Math.max(hi, point.y);
    }
  }
  if (optimumCost !== undefined && Number.isFinite(optimumCost)) {
    lo = Math.min(lo, optimumCost);
    hi = Math.max(hi, optimumCost);
  }
  if (!(hi > lo)) return [0, 1];
  const ticks = niceTicks(lo, hi, 5);
  return [ticks[0] ?? lo, ticks[ticks.length - 1] ?? hi];
}

export interface ExpectedCostChartProps extends ChartCommonProps {
  /** The threshold with the lowest expected cost. */
  optimum?: { threshold: number; cost: number; label: string };
  /** The threshold in use now. Draws a vertical line. */
  current?: { threshold: number; label: string };
  /** Formats a cost on the axis, in the readout and in the description. Defaults to US dollars. */
  formatCost?: (cost: number) => string;
}

export function ExpectedCostChart({
  series,
  optimum,
  current,
  formatCost,
  title = 'Expected cost against decision threshold',
  description,
  height,
}: ExpectedCostChartProps): ReactElement {
  const lines = useMemo(() => toLines(series), [series]);
  const yDomain = useMemo(() => costDomain(series, optimum?.cost), [series, optimum]);
  const markers = useMemo<readonly XYMarker[]>(() => {
    const out: XYMarker[] = [];
    if (optimum) {
      out.push({
        id: 'optimum',
        kind: 'point',
        x: optimum.threshold,
        y: optimum.cost,
        label: optimum.label,
        tone: 'neutral',
      });
    }
    if (current)
      out.push({ id: 'current', kind: 'vline', x: current.threshold, label: current.label });
    return out.length > 0 ? out : NO_MARKERS;
  }, [optimum, current]);
  const text = useMemo(
    () => description ?? describeExpectedCost({ series, optimum, current, formatCost }),
    [description, series, optimum, current, formatCost],
  );
  return (
    <XYChart
      title={title}
      description={text}
      xLabel="Decision threshold"
      yLabel="Expected cost"
      xDomain={UNIT}
      yDomain={yDomain}
      formatX={percentTick}
      formatXReadout={percentReadout}
      formatY={formatCost ?? costTickFormat(yDomain[1])}
      formatYReadout={formatCost ?? formatUsd}
      series={lines}
      markers={markers}
      height={height}
    />
  );
}
