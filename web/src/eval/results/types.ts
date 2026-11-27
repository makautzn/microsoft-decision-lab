import type { ChartSeriesInput } from '../../ui/viz/charts';

/*
 * What the result components draw. Every string is already formatted, so the components only lay it out
 * and the logic stays testable without React. Chart series use the chart kit's own input type.
 */

/** One labelled value for a compact definition list. */
export interface Fact {
  term: string;
  value: string;
  /** A short remark under the value. */
  note?: string;
  /** Drawn with less weight, for a number that is easy to misread. */
  quiet?: boolean;
}

export interface TableColumn {
  header: string;
  numeric?: boolean;
}

export interface TableRow {
  key: string;
  /** One cell per column; the first cell is the row header. */
  cells: readonly string[];
}

export interface TableView {
  /** Read out for the table and shown to nobody else, so it can repeat a nearby heading. */
  caption: string;
  columns: readonly TableColumn[];
  rows: readonly TableRow[];
}

export interface MatrixView {
  title: string;
  labels: readonly string[];
  /** counts[actual][predicted] */
  counts: readonly (readonly number[])[];
  /** With two labels, the class whose cells are named true or false positive. */
  positiveIndex?: number;
}

export interface PrChartView {
  title: string;
  series: readonly ChartSeriesInput[];
  prevalence: number | null;
  operating: { recall: number; precision: number; label: string } | null;
}

export interface RocChartView {
  title: string;
  series: readonly ChartSeriesInput[];
  operating: { fpr: number; tpr: number; label: string } | null;
}

export interface ReliabilityChartView {
  title: string;
  series: readonly ChartSeriesInput[];
  bins: readonly { predicted: number; count: number }[];
}

export interface BaselineView {
  sentence: string;
  facts: readonly Fact[];
  table: TableView | null;
  /** Why there is nothing to compare, when that is so. */
  unavailable: string | null;
}

export interface BinaryView {
  kind: 'binary';
  key: string;
  heading: string;
  intro: string;
  /** Why the curves (or everything) cannot be drawn, when that is so. */
  unavailable: string | null;
  threshold: number;
  thresholdText: string;
  pr: PrChartView | null;
  ranking: readonly Fact[];
  matrix: MatrixView | null;
  atThreshold: readonly Fact[];
  review: { heading: string; table: TableView; note: string } | null;
  baseline: BaselineView | null;
  /** Null when there is nothing to say about calibration. */
  calibration: { chart: ReliabilityChartView | null; text: string } | null;
  roc: { chart: RocChartView; facts: readonly Fact[]; note: string } | null;
  /** One sentence for a screen reader after the threshold moves. */
  announcement: string;
}

export interface MulticlassView {
  kind: 'multiclass';
  key: string;
  heading: string;
  intro: string;
  unavailable: string | null;
  facts: readonly Fact[];
  matrix: MatrixView | null;
  matrixNote: string | null;
  classes: TableView | null;
  notes: readonly string[];
}

export interface OrdinalView {
  kind: 'ordinal';
  key: string;
  heading: string;
  intro: string;
  unavailable: string | null;
  facts: readonly Fact[];
  matrix: MatrixView | null;
  notes: readonly string[];
}

export interface MultilabelView {
  kind: 'multilabel';
  key: string;
  heading: string;
  intro: string;
  unavailable: string | null;
  facts: readonly Fact[];
  labels: TableView | null;
  notes: readonly string[];
}

export type TargetView = BinaryView | MulticlassView | OrdinalView | MultilabelView;

export interface SliceColumnView {
  column: string;
  /** Which target the rates describe, and at which threshold. */
  basis: string;
  table: TableView | null;
  /** Says which small slices were left out and why. */
  hidden: string | null;
  /** Gaps between slices in plain words, or the reason there is nothing to compare. */
  findings: readonly string[];
  /** Shown instead of the table when no slice is large enough. */
  empty: string | null;
}

export interface SlicesView {
  columns: readonly SliceColumnView[];
  /** Set when the task has no yes/no or category target to break down. */
  unavailable: string | null;
}

export interface OperationsView {
  latency: { basis: string; facts: readonly Fact[] } | null;
  tokens: readonly Fact[] | null;
  cost: { facts: readonly Fact[]; note: string } | null;
  /** Shown when the run recorded neither latency nor token counts. */
  empty: string | null;
  /** What could not be shown, in plain words. */
  notes: readonly string[];
}

export interface RunSummaryView {
  state: 'empty' | 'unanswered' | 'ready';
  /** The state's explanation, for an empty run or one without a single answer. */
  message: string | null;
  facts: readonly Fact[];
  failures: TableView | null;
  /** Rows a target could not use, one plain sentence each. */
  notes: readonly string[];
}
