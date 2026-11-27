import type { Fact, TableView } from './types';

/*
 * What the comparison component draws. As in `types.ts`, every string is already formatted.
 */

/** What each side of the comparison is called on screen. Always two different names. */
export interface RunNames {
  a: string;
  b: string;
}

/** Why no statistics are shown. */
export interface ComparisonBlock {
  code: 'same_run' | 'dataset' | 'overlap';
  title: string;
  message: string;
}

export interface ComparisonTargetView {
  key: string;
  heading: string;
  kind: 'binary' | 'multiclass';
  /** What the numbers are based on. Always shown. */
  sample: string;
  /** One plain sentence saying what the evidence supports. Null when there are no statistics for this target. */
  reading: string | null;
  /** Why this target has no statistics, when that is so. */
  unavailable: string | null;
  table: TableView | null;
  /** Says how to read the Change column. */
  tableNote: string | null;
  /** The paired test and the interval of the difference. */
  tests: readonly Fact[];
  notes: readonly string[];
}

export interface ComparisonOperationsView {
  /** Says where the latency numbers come from. Null when neither run has any. */
  basis: string | null;
  table: TableView | null;
  /** Says how to read the Change column. */
  tableNote: string | null;
  notes: readonly string[];
  /** Shown instead of the table when neither run recorded timings or token counts. */
  empty: string | null;
}

export interface ComparisonView {
  state: 'ready' | 'blocked';
  blocked: ComparisonBlock | null;
  /** The two runs side by side, whatever the state. */
  runs: TableView;
  /** How the rows were paired. Empty when the runs cannot be compared. */
  pairing: readonly string[];
  /** Targets that were left out, in plain words. */
  notes: readonly string[];
  threshold: number;
  thresholdText: string;
  /** Whether any number on screen depends on the flag threshold, so the control is worth showing. */
  usesThreshold: boolean;
  targets: readonly ComparisonTargetView[];
  /** Null when the runs cannot be compared. */
  operations: ComparisonOperationsView | null;
}
