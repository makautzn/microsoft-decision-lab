import {
  targetLabel,
  wilsonInterval,
  type BinaryTargetSummary,
  type EvalRow,
  type EvalTask,
  type Interval,
  type RunSummary,
  type SliceStats,
} from '@shared/index';
import { formatInteger, formatPercent, plural } from '../../format';
import { classOutcomes, MISSING_SLICE, sliceLabel, type ClassOutcome } from './outcomes';
import { formatPoints, formatThreshold, type Noun } from './text';
import type { SliceColumnView, SlicesView, TableView } from './types';

export interface SlicesViewInput {
  task: EvalTask;
  rows: readonly EvalRow[];
  summary: RunSummary;
  /** Slices with fewer scored rows than this are hidden. */
  minSliceCount: number;
  noun: Noun;
}

/** A gap between two slices counts as large from this many points of rate. */
export const LARGE_GAP = 0.1;
const MAX_NAMES_LISTED = 5;
/** The run summary keeps this many slices per column, and the category breakdown follows suit. */
const MAX_SLICES = 50;

const pct = (value: number | null | undefined): string => formatPercent(value, 1);

interface Scored {
  slice: string;
  value: number;
  ci: Interval | null;
}

type Gap =
  | { kind: 'uncomparable' }
  | { kind: 'small' }
  | { kind: 'large'; low: Scored; high: Scored; gap: number; clear: boolean };

/** The two slices furthest apart on one measure. Ties go to the earlier (larger) slice. */
export function gapBetween(items: readonly Scored[]): Gap {
  const [first, ...rest] = items;
  if (first === undefined || rest.length === 0) return { kind: 'uncomparable' };
  let low = first;
  let high = first;
  for (const item of rest) {
    if (item.value < low.value) low = item;
    if (item.value > high.value) high = item;
  }
  const gap = high.value - low.value;
  if (gap < LARGE_GAP) return { kind: 'small' };
  const clear = low.ci !== null && high.ci !== null && low.ci.high < high.ci.low;
  return { kind: 'large', low, high, gap, clear };
}

function scoredOf<T extends { slice: string }>(
  slices: readonly T[],
  value: (slice: T) => number | null,
  ci: (slice: T) => Interval | null,
): Scored[] {
  const scored: Scored[] = [];
  for (const slice of slices) {
    const v = value(slice);
    if (v !== null) scored.push({ slice: slice.slice, value: v, ci: ci(slice) });
  }
  return scored;
}

const chanceNote = (clear: boolean): string =>
  clear
    ? 'Their 95% confidence intervals do not overlap, so chance is an unlikely explanation.'
    : 'Their 95% confidence intervals overlap, so at this sample size the gap could be chance.';

function lowestFirst(measure: string, gap: Extract<Gap, { kind: 'large' }>): string {
  const { low, high } = gap;
  return `${measure} is lowest in ${low.slice} (${pct(low.value)}) and highest in ${high.slice} (${pct(high.value)}), a gap of ${formatPoints(gap.gap)}. ${chanceNote(gap.clear)}`;
}

function highestFirst(measure: string, gap: Extract<Gap, { kind: 'large' }>): string {
  const { low, high } = gap;
  return `${measure} is highest in ${high.slice} (${pct(high.value)}) and lowest in ${low.slice} (${pct(low.value)}), a gap of ${formatPoints(gap.gap)}. ${chanceNote(gap.clear)}`;
}

const noLargeGap = (measures: string): string =>
  `No gap of ${formatPoints(LARGE_GAP)} or more in ${measures} between these slices.`;

function listNames(names: readonly string[]): string {
  const shown = names.slice(0, MAX_NAMES_LISTED).join(', ');
  const more = names.length - MAX_NAMES_LISTED;
  return more > 0 ? `${shown} and ${formatInteger(more)} more` : shown;
}

function hiddenMessage(
  small: readonly string[],
  omitted: number,
  minCount: number,
  noun: Noun,
): string | null {
  const parts: string[] = [];
  if (small.length > 0) {
    const verb = small.length === 1 ? 'has' : 'have';
    const is = small.length === 1 ? 'is' : 'are';
    parts.push(
      `${plural(small.length, 'slice')} ${verb} fewer than ${formatInteger(minCount)} ${noun.many} and ${is} left out, because rates from so few ${noun.many} are mostly noise: ${listNames(small)}.`,
    );
  }
  if (omitted > 0) {
    parts.push(
      `${plural(omitted, 'other slice')}, the smallest, ${omitted === 1 ? 'is' : 'are'} not listed.`,
    );
  }
  return parts.length === 0 ? null : parts.join(' ');
}

function emptyMessage(column: string, total: number, minCount: number, noun: Noun): string {
  return total === 0
    ? `No ${noun.one} is scored, so there is nothing to break down by "${column}".`
    : `No value of "${column}" has ${formatInteger(minCount)} ${noun.many} or more, so no slice is large enough to show.`;
}

const TOO_FEW = 'Fewer than two slices have enough rows to compare.';

function binaryColumn(
  column: string,
  target: BinaryTargetSummary,
  slices: readonly SliceStats[],
  omitted: number,
  extra: { minCount: number; noun: Noun; severalTargets: boolean },
): SliceColumnView {
  const visible = slices.filter((slice) => !slice.small);
  const small = slices.filter((slice) => slice.small).map((slice) => slice.slice);
  const parts = [
    `Rates for "${target.label}", flagging a row when its probability is at least ${formatThreshold(target.threshold)}.`,
  ];
  if (extra.severalTargets) parts.push('Breakdowns follow the first yes/no target only.');
  if (slices.some((slice) => slice.slice === MISSING_SLICE)) {
    parts.push(`Rows with no value in "${column}" are grouped as ${MISSING_SLICE}.`);
  }
  const common = {
    column,
    basis: parts.join(' '),
    hidden: hiddenMessage(small, omitted, extra.minCount, extra.noun),
  };
  if (visible.length === 0) {
    return {
      ...common,
      table: null,
      findings: [],
      empty: emptyMessage(column, slices.length, extra.minCount, extra.noun),
    };
  }
  const table: TableView = {
    caption: `Recall, false positive rate and precision for each value of ${column}`,
    columns: [
      { header: column },
      { header: 'Rows', numeric: true },
      { header: 'Positives', numeric: true },
      { header: 'Recall', numeric: true },
      { header: 'False positive rate', numeric: true },
      { header: 'Precision', numeric: true },
    ],
    rows: visible.map((slice, position) => ({
      key: `slice-${position}`,
      cells: [
        slice.slice,
        formatInteger(slice.n),
        formatInteger(slice.positives),
        pct(slice.tpr),
        pct(slice.fpr),
        pct(slice.precision),
      ],
    })),
  };
  return { ...common, table, findings: binaryFindings(visible), empty: null };
}

function binaryFindings(visible: readonly SliceStats[]): string[] {
  if (visible.length < 2) return [TOO_FEW];
  const recall = gapBetween(
    scoredOf(
      visible,
      (slice) => slice.tpr,
      (slice) => slice.tprCi,
    ),
  );
  const falseAlarms = gapBetween(
    scoredOf(
      visible,
      (slice) => slice.fpr,
      (slice) => slice.fprCi,
    ),
  );
  const findings: string[] = [];
  if (recall.kind === 'large') findings.push(lowestFirst('Recall', recall));
  if (falseAlarms.kind === 'large')
    findings.push(highestFirst('The false positive rate', falseAlarms));
  if (recall.kind === 'uncomparable') {
    findings.push('Recall cannot be compared, because fewer than two slices contain positives.');
  }
  if (falseAlarms.kind === 'uncomparable') {
    findings.push(
      'The false positive rate cannot be compared, because fewer than two slices contain negatives.',
    );
  }
  if (findings.length === 0) findings.push(noLargeGap('recall or false positive rate'));
  return findings;
}

interface ClassSlice {
  slice: string;
  n: number;
  correct: number;
  accuracy: number;
  ci: Interval | null;
  small: boolean;
}

function classSlices(
  outcomes: readonly ClassOutcome[],
  column: string,
  minCount: number,
): ClassSlice[] {
  const groups = new Map<string, { n: number; correct: number }>();
  for (const outcome of outcomes) {
    const slice = sliceLabel(outcome.row.record[column]);
    const group = groups.get(slice) ?? { n: 0, correct: 0 };
    group.n++;
    if (outcome.correct) group.correct++;
    groups.set(slice, group);
  }
  const slices: ClassSlice[] = [];
  for (const [slice, group] of groups) {
    slices.push({
      slice,
      n: group.n,
      correct: group.correct,
      accuracy: group.correct / group.n,
      ci: wilsonInterval(group.correct, group.n),
      small: group.n < minCount,
    });
  }
  return slices.sort((a, b) => b.n - a.n || (a.slice < b.slice ? -1 : a.slice > b.slice ? 1 : 0));
}

function classColumn(
  column: string,
  label: string,
  hasAbstain: boolean,
  all: readonly ClassSlice[],
  extra: { minCount: number; noun: Noun },
): SliceColumnView {
  const slices = all.slice(0, MAX_SLICES);
  const visible = slices.filter((slice) => !slice.small);
  const small = slices.filter((slice) => slice.small).map((slice) => slice.slice);
  const parts = [`Accuracy for "${label}".`];
  if (hasAbstain) parts.push('An abstention counts as a miss.');
  if (all.some((slice) => slice.slice === MISSING_SLICE)) {
    parts.push(`Rows with no value in "${column}" are grouped as ${MISSING_SLICE}.`);
  }
  const common = {
    column,
    basis: parts.join(' '),
    hidden: hiddenMessage(small, Math.max(0, all.length - MAX_SLICES), extra.minCount, extra.noun),
  };
  if (visible.length === 0) {
    return {
      ...common,
      table: null,
      findings: [],
      empty: emptyMessage(column, all.length, extra.minCount, extra.noun),
    };
  }
  const table: TableView = {
    caption: `Accuracy for each value of ${column}`,
    columns: [
      { header: column },
      { header: 'Rows', numeric: true },
      { header: 'Right', numeric: true },
      { header: 'Accuracy', numeric: true },
    ],
    rows: visible.map((slice, position) => ({
      key: `slice-${position}`,
      cells: [
        slice.slice,
        formatInteger(slice.n),
        formatInteger(slice.correct),
        pct(slice.accuracy),
      ],
    })),
  };
  let findings: string[];
  if (visible.length < 2) {
    findings = [TOO_FEW];
  } else {
    const gap = gapBetween(
      scoredOf(
        visible,
        (slice) => slice.accuracy,
        (slice) => slice.ci,
      ),
    );
    findings = gap.kind === 'large' ? [lowestFirst('Accuracy', gap)] : [noLargeGap('accuracy')];
  }
  return { ...common, table, findings, empty: null };
}

/**
 * The breakdown by slice column. It follows the first yes/no target, whose slices the run summary already
 * holds, and otherwise the first category target. Null when the task has no slice columns.
 */
export function buildSlicesView(input: SlicesViewInput): SlicesView | null {
  const { task, rows, summary, minSliceCount, noun } = input;
  const columns = [...new Set(task.sliceColumns)];
  if (columns.length === 0) return null;

  const binaries = summary.targets.filter(
    (target): target is BinaryTargetSummary => target.kind === 'binary',
  );
  const binary = binaries[0];
  if (binary !== undefined) {
    const extra = { minCount: minSliceCount, noun, severalTargets: binaries.length > 1 };
    return {
      unavailable: null,
      columns: columns.map((column) => {
        const found = summary.slices.find((entry) => entry.column === column);
        return binaryColumn(column, binary, found?.slices ?? [], found?.omittedSlices ?? 0, extra);
      }),
    };
  }

  const multiclass = task.targets.find((target) => target.kind === 'multiclass');
  if (multiclass === undefined) {
    return {
      columns: [],
      unavailable:
        'A breakdown needs a yes/no or category target to measure, and this task has neither.',
    };
  }
  const { outcomes } = classOutcomes(multiclass, task, rows);
  const label = targetLabel(multiclass);
  const hasAbstain = multiclass.abstain !== undefined;
  return {
    unavailable: null,
    columns: columns.map((column) =>
      classColumn(column, label, hasAbstain, classSlices(outcomes, column, minSliceCount), {
        minCount: minSliceCount,
        noun,
      }),
    ),
  };
}
