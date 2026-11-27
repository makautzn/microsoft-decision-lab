import {
  averagePrecision,
  confusionAt,
  mcnemarExact,
  multiclassReport,
  pairedBootstrapDifference,
  rates,
  targetLabel,
  targetPoints,
  type BinaryPoint,
  type BinaryTarget,
  type EvalRow,
  type EvalTarget,
  type McNemarResult,
  type MulticlassTarget,
  type PairedDifference,
  type SavedRun,
} from '@shared/index';
import { formatDateTime, formatInteger, formatPercent, plural } from '../../format';
import { buildComparisonOperations, type ComparisonPrices } from './comparisonOperations';
import type {
  ComparisonBlock,
  ComparisonTargetView,
  ComparisonView,
  RunNames,
} from './comparisonTypes';
import { classOutcomes } from './outcomes';
import {
  countOf,
  entityNoun,
  formatPoints,
  formatPointsInterval,
  formatPValue,
  formatSignedNumber,
  formatSignedPoints,
  formatThreshold,
  modeName,
  type Noun,
} from './text';
import type { Fact, TableRow, TableView } from './types';
import { clampThreshold, DEFAULT_THRESHOLD } from './viewModel';

/** With fewer rows in common than this, no statistic is shown: any gap between two runs could be chance. */
export const MIN_OVERLAP = 20;

const LEVEL = 0.95;
const ITERATIONS = 500;
const LARGE_ITERATIONS = 200;
const LARGE_SAMPLE = 5000;

/** What each side is called: its label, with (A) and (B) added when both runs carry the same one. */
export function runNames(a: SavedRun, b: SavedRun): RunNames {
  const nameA = a.label.trim() || 'Run A';
  const nameB = b.label.trim() || 'Run B';
  return nameA === nameB ? { a: `${nameA} (A)`, b: `${nameB} (B)` } : { a: nameA, b: nameB };
}

interface PairedRow {
  a: EvalRow;
  b: EvalRow;
}

interface Pairing {
  rows: PairedRow[];
  onlyA: number;
  onlyB: number;
  duplicatesA: number;
  duplicatesB: number;
}

function firstById(rows: readonly EvalRow[]): { byId: Map<string, EvalRow>; duplicates: number } {
  const byId = new Map<string, EvalRow>();
  let duplicates = 0;
  for (const row of rows) {
    if (byId.has(row.id)) duplicates++;
    else byId.set(row.id, row);
  }
  return { byId, duplicates };
}

/** Pairs rows by id, in the first run's order. A repeated id keeps its first row. */
function pairRows(a: readonly EvalRow[], b: readonly EvalRow[]): Pairing {
  const left = firstById(a);
  const right = firstById(b);
  const rows: PairedRow[] = [];
  for (const [id, rowA] of left.byId) {
    const rowB = right.byId.get(id);
    if (rowB !== undefined) rows.push({ a: rowA, b: rowB });
  }
  return {
    rows,
    onlyA: left.byId.size - rows.length,
    onlyB: right.byId.size - rows.length,
    duplicatesA: left.duplicates,
    duplicatesB: right.duplicates,
  };
}

/** Two targets are the same question when they are scored against the same label column and positive value. */
function targetKey(target: EvalTarget): string {
  switch (target.kind) {
    case 'binary':
      return `binary:${target.labelColumn}:${String(target.positive).trim().toLowerCase()}`;
    case 'multiclass':
      return `multiclass:${target.labelColumn}`;
    case 'ordinal':
      return `ordinal:${target.labelColumn}`;
    case 'multilabel':
      return `multilabel:${target.labelColumn}`;
  }
}

interface MatchedTargets {
  pairs: { a: EvalTarget; b: EvalTarget }[];
  onlyA: EvalTarget[];
  onlyB: EvalTarget[];
}

function matchTargets(a: readonly EvalTarget[], b: readonly EvalTarget[]): MatchedTargets {
  const waiting = new Map<string, EvalTarget[]>();
  for (const target of b) {
    const key = targetKey(target);
    const list = waiting.get(key);
    if (list) list.push(target);
    else waiting.set(key, [target]);
  }
  const used = new Set<EvalTarget>();
  const pairs: MatchedTargets['pairs'] = [];
  const onlyA: EvalTarget[] = [];
  for (const target of a) {
    const other = waiting.get(targetKey(target))?.shift();
    if (other === undefined) {
      onlyA.push(target);
      continue;
    }
    used.add(other);
    pairs.push({ a: target, b: other });
  }
  return { pairs, onlyA, onlyB: b.filter((target) => !used.has(target)) };
}

interface BinaryPair {
  positive: boolean;
  scoreA: number;
  scoreB: number;
}

export interface PreparedBinary {
  kind: 'binary';
  key: string;
  heading: string;
  pairs: readonly BinaryPair[];
  /** Shared rows a run did not score, or that have no label. */
  unusable: number;
  /** Shared rows whose label differs between the runs. */
  clashes: number;
  /** Second run minus first, in average precision. Null without enough rows of both classes. */
  difference: PairedDifference | null;
}

interface ClassPair {
  actual: string;
  predictedA: string;
  predictedB: string;
  correctA: boolean;
  correctB: boolean;
}

export interface PreparedMulticlass {
  kind: 'multiclass';
  key: string;
  heading: string;
  pairs: readonly ClassPair[];
  unusable: number;
  clashes: number;
  labels: readonly string[];
  abstainA: string | undefined;
  abstainB: string | undefined;
  /** Second run minus first, in accuracy. */
  difference: PairedDifference | null;
}

export type PreparedTarget = PreparedBinary | PreparedMulticlass;

/** The part of a comparison that does not depend on the flag threshold or the price, and is the costly part. */
export interface PreparedComparison {
  readonly a: SavedRun;
  readonly b: SavedRun;
  readonly names: RunNames;
  readonly noun: Noun;
  readonly block: ComparisonBlock | null;
  /** Rows present in both runs, matched by id. */
  readonly shared: number;
  readonly onlyA: number;
  readonly onlyB: number;
  readonly duplicatesA: number;
  readonly duplicatesB: number;
  readonly targets: readonly PreparedTarget[];
  readonly notes: readonly string[];
}

export interface PrepareOptions {
  /** Bootstrap resamples. Default 500, or 200 for a very large sample. */
  iterations?: number;
}

export interface DescribeOptions extends ComparisonPrices {
  /** Rows are flagged when their probability is at least this. Default 0.5. */
  threshold?: number;
}

function blockFor(
  a: SavedRun,
  b: SavedRun,
  names: RunNames,
  noun: Noun,
  shared: number,
): ComparisonBlock | null {
  if (a.id === b.id) {
    return {
      code: 'same_run',
      title: 'These are the same run',
      message: `Both sides are the saved run "${a.label.trim() || a.id}". Choose two different runs to compare them.`,
    };
  }
  if (a.task.datasetId !== b.task.datasetId) {
    return {
      code: 'dataset',
      title: 'These runs used different datasets',
      message: `${names.a} used "${a.task.datasetId}" and ${names.b} used "${b.task.datasetId}". A comparison pairs the same row in both runs, so it needs two runs on the same dataset.`,
    };
  }
  if (shared < MIN_OVERLAP) {
    const have = shared === 0 ? `share no ${noun.many}` : `share only ${countOf(shared, noun)}`;
    return {
      code: 'overlap',
      title: 'Too few rows in common',
      message: `${names.a} and ${names.b} ${have}, matched by row id. A comparison needs at least ${MIN_OVERLAP}, because with fewer than that any gap between the runs could easily be chance. Run both on the same rows (same dataset, sample size and seed) and compare again.`,
    };
  }
  return null;
}

const averagePrecisionOf =
  (side: 'a' | 'b') =>
  (sample: readonly BinaryPair[]): number | null =>
    averagePrecision(
      sample.map((pair) => ({
        score: side === 'a' ? pair.scoreA : pair.scoreB,
        positive: pair.positive,
      })),
    );

const accuracyOf =
  (side: 'a' | 'b') =>
  (sample: readonly ClassPair[]): number | null =>
    sample.length === 0
      ? null
      : sample.filter((pair) => (side === 'a' ? pair.correctA : pair.correctB)).length /
        sample.length;

interface Sides {
  a: SavedRun;
  b: SavedRun;
}

function prepareBinary(
  index: number,
  targetA: BinaryTarget,
  targetB: BinaryTarget,
  sides: Sides,
  rows: readonly PairedRow[],
  options: { iterations: number | undefined; seed: string },
): PreparedBinary {
  const pairs: BinaryPair[] = [];
  let clashes = 0;
  for (const row of rows) {
    const pointA = targetPoints(targetA, sides.a.task, [row.a])[0];
    const pointB = targetPoints(targetB, sides.b.task, [row.b])[0];
    if (pointA === undefined || pointB === undefined) continue;
    if (pointA.positive !== pointB.positive) {
      clashes++;
      continue;
    }
    pairs.push({ positive: pointA.positive, scoreA: pointA.score, scoreB: pointB.score });
  }
  const positives = pairs.filter((pair) => pair.positive).length;
  const comparable = pairs.length >= MIN_OVERLAP && positives > 0 && positives < pairs.length;
  const iterations =
    options.iterations ?? (pairs.length > LARGE_SAMPLE ? LARGE_ITERATIONS : ITERATIONS);
  return {
    kind: 'binary',
    key: `target-${index}`,
    heading: targetLabel(targetA),
    pairs,
    unusable: rows.length - pairs.length - clashes,
    clashes,
    difference: comparable
      ? pairedBootstrapDifference(pairs, averagePrecisionOf('b'), averagePrecisionOf('a'), {
          iterations,
          seed: options.seed,
          level: LEVEL,
          stratify: (pair) => pair.positive,
        })
      : null,
  };
}

function prepareMulticlass(
  index: number,
  targetA: MulticlassTarget,
  targetB: MulticlassTarget,
  sides: Sides,
  rows: readonly PairedRow[],
  options: { iterations: number | undefined; seed: string },
): PreparedMulticlass {
  const outcomesA = classOutcomes(
    targetA,
    sides.a.task,
    rows.map((row) => row.a),
  );
  const outcomesB = classOutcomes(
    targetB,
    sides.b.task,
    rows.map((row) => row.b),
  );
  const byId = new Map(outcomesB.outcomes.map((outcome) => [outcome.row.id, outcome] as const));
  const pairs: ClassPair[] = [];
  let clashes = 0;
  for (const outcome of outcomesA.outcomes) {
    const other = byId.get(outcome.row.id);
    if (other === undefined) continue;
    if (other.actual !== outcome.actual) {
      clashes++;
      continue;
    }
    pairs.push({
      actual: outcome.actual,
      predictedA: outcome.predicted,
      predictedB: other.predicted,
      correctA: outcome.correct,
      correctB: other.correct,
    });
  }
  const iterations =
    options.iterations ?? (pairs.length > LARGE_SAMPLE ? LARGE_ITERATIONS : ITERATIONS);
  return {
    kind: 'multiclass',
    key: `target-${index}`,
    heading: targetLabel(targetA),
    pairs,
    unusable: rows.length - pairs.length - clashes,
    clashes,
    labels: [
      ...outcomesA.options,
      ...outcomesB.options.filter((option) => !outcomesA.options.includes(option)),
    ],
    abstainA: outcomesA.abstain,
    abstainB: outcomesB.abstain,
    difference:
      pairs.length >= MIN_OVERLAP
        ? pairedBootstrapDifference(pairs, accuracyOf('b'), accuracyOf('a'), {
            iterations,
            seed: options.seed,
            level: LEVEL,
          })
        : null,
  };
}

const tooFewToCompare = (n: number, noun: Noun): string =>
  n === 0
    ? `At least ${MIN_OVERLAP} ${noun.many} that both runs scored are needed before a gap between the runs says anything.`
    : `Only ${countOf(n, noun)} could be compared, and at least ${MIN_OVERLAP} are needed before a gap between the runs says anything.`;

const unsupportedNote = (target: EvalTarget): string =>
  `"${targetLabel(target)}" is ${
    target.kind === 'ordinal' ? 'an ordinal scale' : 'a multi-label target'
  }, and comparisons cover yes/no and category targets only, so it is left out.`;

/**
 * Pairs the two runs' rows and works out everything that does not move with the flag threshold, including
 * the seeded bootstrap intervals. Pure and deterministic: the same two runs always give the same result.
 */
export function prepareComparison(
  a: SavedRun,
  b: SavedRun,
  options: PrepareOptions = {},
): PreparedComparison {
  const names = runNames(a, b);
  const noun = entityNoun(a.task.datasetId);
  const pairing = pairRows(a.rows, b.rows);
  const shared = pairing.rows.length;
  const base = {
    a,
    b,
    names,
    noun,
    shared,
    onlyA: pairing.onlyA,
    onlyB: pairing.onlyB,
    duplicatesA: pairing.duplicatesA,
    duplicatesB: pairing.duplicatesB,
  };
  const block = blockFor(a, b, names, noun, shared);
  if (block !== null) return { ...base, block, targets: [], notes: [] };

  const matched = matchTargets(a.task.targets, b.task.targets);
  const targets: PreparedTarget[] = [];
  const notes: string[] = [];
  matched.pairs.forEach((pair, index) => {
    const seed = `decision-lab:compare:${index}:${targetKey(pair.a)}`;
    const settings = { iterations: options.iterations, seed };
    if (pair.a.kind === 'binary' && pair.b.kind === 'binary') {
      targets.push(prepareBinary(index, pair.a, pair.b, base, pairing.rows, settings));
    } else if (pair.a.kind === 'multiclass' && pair.b.kind === 'multiclass') {
      targets.push(prepareMulticlass(index, pair.a, pair.b, base, pairing.rows, settings));
    } else {
      notes.push(unsupportedNote(pair.a));
    }
  });
  for (const target of matched.onlyA) {
    notes.push(`"${targetLabel(target)}" is scored in ${names.a} only, so it is left out.`);
  }
  for (const target of matched.onlyB) {
    notes.push(`"${targetLabel(target)}" is scored in ${names.b} only, so it is left out.`);
  }
  if (targets.length === 0) {
    notes.push(
      'These runs have no yes/no or category target in common, so there is nothing to test. The speed and cost comparison below still applies.',
    );
  }
  return { ...base, block: null, targets, notes };
}

function runsTable(a: SavedRun, b: SavedRun, names: RunNames): TableView {
  const row = (key: string, name: string, run: SavedRun): TableRow => {
    const total = run.rows.length;
    const answered = run.rows.filter((entry) => entry.answers !== null).length;
    return {
      key,
      cells: [
        name,
        run.task.datasetId,
        formatDateTime(run.createdAt),
        modeName(run.mode),
        formatInteger(total),
        formatInteger(answered),
        formatInteger(total - answered),
      ],
    };
  };
  return {
    caption: 'The two runs being compared',
    columns: [
      { header: 'Run' },
      { header: 'Dataset' },
      { header: 'Saved' },
      { header: 'Answers from' },
      { header: 'Rows', numeric: true },
      { header: 'Answered', numeric: true },
      { header: 'Failed', numeric: true },
    ],
    rows: [row('a', names.a, a), row('b', names.b, b)],
  };
}

function pairingLines(prepared: PreparedComparison): string[] {
  const { names, noun } = prepared;
  const lines = [
    `Both runs used the dataset "${prepared.a.task.datasetId}". Rows are paired by row id, and ${countOf(prepared.shared, noun)} appear in both runs.`,
  ];
  const lonely: string[] = [];
  if (prepared.onlyA > 0) lonely.push(`${countOf(prepared.onlyA, noun)} only in ${names.a}`);
  if (prepared.onlyB > 0) lonely.push(`${countOf(prepared.onlyB, noun)} only in ${names.b}`);
  if (lonely.length > 0) {
    lines.push(`Left out because only one run has them: ${lonely.join(', ')}.`);
  }
  const repeated = (name: string, count: number): string =>
    `${name} has ${plural(count, 'row')} that ${count === 1 ? 'repeats' : 'repeat'} an earlier row id; only the first row for each id is used.`;
  if (prepared.duplicatesA > 0) lines.push(repeated(names.a, prepared.duplicatesA));
  if (prepared.duplicatesB > 0) lines.push(repeated(names.b, prepared.duplicatesB));
  return lines;
}

function leftOutNotes(unusable: number, clashes: number, noun: Noun): string[] {
  const notes: string[] = [];
  if (unusable > 0) {
    const [verb, they, have] =
      unusable === 1 ? ['is', 'it', 'it has'] : ['are', 'them', 'they have'];
    notes.push(
      `${countOf(unusable, noun)} ${verb} left out: at least one run did not answer ${they}, or ${have} no usable label or score.`,
    );
  }
  if (clashes > 0) {
    notes.push(
      `${countOf(clashes, noun)} ${clashes === 1 ? 'is' : 'are'} left out because the two runs hold different labels for ${clashes === 1 ? 'it' : 'them'}.`,
    );
  }
  return notes;
}

const gapOf = (a: number | null, b: number | null): number | null =>
  a === null || b === null ? null : b - a;

const percentRow = (
  key: string,
  label: string,
  valueA: number | null,
  valueB: number | null,
): TableRow => ({
  key,
  cells: [
    label,
    formatPercent(valueA, 1),
    formatPercent(valueB, 1),
    formatSignedPoints(gapOf(valueA, valueB)),
  ],
});

function columnsFor(names: RunNames): TableView['columns'] {
  return [
    { header: 'Measure' },
    { header: names.a, numeric: true },
    { header: names.b, numeric: true },
    { header: 'Change', numeric: true },
  ];
}

function mcnemarFact(test: McNemarResult, names: RunNames): Fact {
  const note =
    test.onlyA + test.onlyB === 0
      ? 'The two runs were right and wrong on exactly the same rows (McNemar exact test).'
      : test.pValue >= 0.05
        ? `That split is within what chance produces at this sample size (McNemar exact test, ${formatPValue(test.pValue)}).`
        : `That split is unlikely to be chance alone (McNemar exact test, ${formatPValue(test.pValue)}).`;
  return {
    term: 'Rows only one run got right',
    value: `${formatInteger(test.onlyA)} for ${names.a}, ${formatInteger(test.onlyB)} for ${names.b}`,
    note,
  };
}

function differenceFact(
  measure: string,
  difference: PairedDifference,
  names: RunNames,
  n: number,
  noun: Noun,
): Fact {
  return {
    term: `${measure}, ${names.b} minus ${names.a}`,
    value: formatSignedPoints(difference.difference),
    note: `${formatPercent(difference.level, 0)} interval ${formatPointsInterval(difference.low, difference.high)}, from ${plural(difference.valid, 'resample')} of ${countOf(n, noun)}`,
  };
}

/** The gap in the direction of whichever run is ahead, so the interval reads the same way as the sentence. */
function readingFor(
  measure: 'average precision' | 'accuracy',
  difference: PairedDifference,
  names: RunNames,
  n: number,
  noun: Noun,
): string {
  const flip = difference.difference < 0;
  const leader = flip ? names.a : names.b;
  const gap = Math.abs(difference.difference);
  const low = flip ? -difference.high : difference.low;
  const high = flip ? -difference.low : difference.high;
  const interval = `${formatPercent(difference.level, 0)} interval of the gap (${formatPointsInterval(low, high)})`;
  if (difference.excludesZero) {
    const ahead =
      measure === 'accuracy'
        ? `is more accurate: its accuracy is ${formatPoints(gap)} higher`
        : `is better at putting the positives first: its average precision is ${formatPoints(gap)} higher`;
    return `${leader} ${ahead}, and the ${interval} does not include zero.`;
  }
  const size = `No clear difference at this sample size (${countOf(n, noun)})`;
  const level =
    gap * 100 < 0.005
      ? `${measure} is the same for both runs`
      : `${measure} is ${formatPoints(gap)} higher for ${leader}`;
  return `${size}: ${level}, and the ${interval} includes zero.`;
}

interface Context {
  names: RunNames;
  noun: Noun;
}

function describeBinary(
  target: PreparedBinary,
  { names, noun }: Context,
  threshold: number,
  thresholdText: string,
): ComparisonTargetView {
  const n = target.pairs.length;
  const positives = target.pairs.filter((pair) => pair.positive).length;
  const negatives = n - positives;
  const notes = leftOutNotes(target.unusable, target.clashes, noun);
  const head = {
    key: target.key,
    heading: target.heading,
    kind: 'binary' as const,
    sample:
      n === 0
        ? `No ${noun.one} was scored by both runs.`
        : `Compared on ${countOf(n, noun)} that both runs scored: ${formatInteger(positives)} positive, ${formatInteger(negatives)} negative.`,
  };
  const none = { reading: null, table: null, tableNote: null, tests: [] };

  if (n < MIN_OVERLAP) {
    return {
      ...head,
      ...none,
      unavailable: tooFewToCompare(n, noun),
      notes,
    };
  }
  if (positives === 0 || negatives === 0) {
    return {
      ...head,
      ...none,
      unavailable: `Every compared ${noun.one} is ${positives === 0 ? 'negative' : 'positive'}, so there is no ranking to compare and no test to run.`,
      notes,
    };
  }

  const pointsA: BinaryPoint[] = target.pairs.map((pair) => ({
    score: pair.scoreA,
    positive: pair.positive,
  }));
  const pointsB: BinaryPoint[] = target.pairs.map((pair) => ({
    score: pair.scoreB,
    positive: pair.positive,
  }));
  const confusionA = confusionAt(pointsA, threshold);
  const confusionB = confusionAt(pointsB, threshold);
  const ratesA = rates(confusionA);
  const ratesB = rates(confusionB);
  const flaggedA = confusionA.tp + confusionA.fp;
  const flaggedB = confusionB.tp + confusionB.fp;
  const at = `at a ${thresholdText} threshold`;
  const table: TableView = {
    caption: `${target.heading}: ${names.a} and ${names.b} compared on ${countOf(n, noun)}`,
    columns: columnsFor(names),
    rows: [
      percentRow('ap', 'Average precision', averagePrecision(pointsA), averagePrecision(pointsB)),
      percentRow('recall', `Recall ${at}`, ratesA.recall, ratesB.recall),
      percentRow('precision', `Precision ${at}`, ratesA.precision, ratesB.precision),
      percentRow('fpr', `False positive rate ${at}`, ratesA.fpr, ratesB.fpr),
      {
        key: 'flagged',
        cells: [
          `Flagged ${at}`,
          formatInteger(flaggedA),
          formatInteger(flaggedB),
          formatSignedNumber(flaggedB - flaggedA),
        ],
      },
    ],
  };

  const tests: Fact[] = [];
  const { difference } = target;
  if (difference === null) {
    notes.push('The interval of the difference could not be worked out for these rows.');
  } else {
    tests.push(differenceFact('Average precision', difference, names, n, noun));
  }
  const test = mcnemarExact(
    target.pairs.map((pair) => pair.scoreA >= threshold === pair.positive),
    target.pairs.map((pair) => pair.scoreB >= threshold === pair.positive),
  );
  if (test !== null) tests.push(mcnemarFact(test, names));
  notes.push(
    'Right means flagged when the row is positive and not flagged when it is negative, at the threshold above.',
  );

  return {
    ...head,
    reading:
      difference === null ? null : readingFor('average precision', difference, names, n, noun),
    unavailable: null,
    table,
    tableNote: `Change is ${names.b} minus ${names.a}. Rates use one flag threshold for both runs: flag when the probability is at least ${thresholdText}.`,
    tests,
    notes,
  };
}

function describeMulticlass(
  target: PreparedMulticlass,
  { names, noun }: Context,
): ComparisonTargetView {
  const n = target.pairs.length;
  const notes = leftOutNotes(target.unusable, target.clashes, noun);
  const head = {
    key: target.key,
    heading: target.heading,
    kind: 'multiclass' as const,
    sample:
      n === 0
        ? `No ${noun.one} was scored by both runs.`
        : `Compared on ${countOf(n, noun)} that both runs scored.`,
  };
  if (n < MIN_OVERLAP) {
    return {
      ...head,
      reading: null,
      unavailable: tooFewToCompare(n, noun),
      table: null,
      tableNote: null,
      tests: [],
      notes,
    };
  }

  const report = (side: 'a' | 'b') => {
    const abstain = side === 'a' ? target.abstainA : target.abstainB;
    return multiclassReport(
      target.pairs.map((pair) => ({
        actual: pair.actual,
        predicted: side === 'a' ? pair.predictedA : pair.predictedB,
      })),
      { labels: target.labels, ...(abstain === undefined ? {} : { abstain }) },
    );
  };
  const reportA = report('a');
  const reportB = report('b');
  const rows: TableRow[] = [
    percentRow('accuracy', 'Accuracy', reportA?.accuracy ?? null, reportB?.accuracy ?? null),
    percentRow('macro-f1', 'Macro-F1', reportA?.macroF1 ?? null, reportB?.macroF1 ?? null),
  ];
  const undecidedA = reportA?.abstained ?? 0;
  const undecidedB = reportB?.abstained ?? 0;
  const hasAbstention = target.abstainA !== undefined || target.abstainB !== undefined;
  if (undecidedA + undecidedB > 0) {
    rows.push({
      key: 'undecided',
      cells: [
        'Rows left undecided',
        formatInteger(undecidedA),
        formatInteger(undecidedB),
        formatSignedNumber(undecidedB - undecidedA),
      ],
    });
  }

  const tests: Fact[] = [];
  const { difference } = target;
  if (difference === null) {
    notes.push('The interval of the difference could not be worked out for these rows.');
  } else {
    tests.push(differenceFact('Accuracy', difference, names, n, noun));
  }
  const test = mcnemarExact(
    target.pairs.map((pair) => pair.correctA),
    target.pairs.map((pair) => pair.correctB),
  );
  if (test !== null) tests.push(mcnemarFact(test, names));

  return {
    ...head,
    reading: difference === null ? null : readingFor('accuracy', difference, names, n, noun),
    unavailable: null,
    table: {
      caption: `${target.heading}: ${names.a} and ${names.b} compared on ${countOf(n, noun)}`,
      columns: columnsFor(names),
      rows,
    },
    tableNote: `Change is ${names.b} minus ${names.a}.${hasAbstention ? ' A row the model left undecided counts as a miss.' : ''}`,
    tests,
    notes,
  };
}

/**
 * Everything the comparison component draws, for one flag threshold and the price of each run. Cheap to call
 * again when the threshold moves, because the bootstrap work is already in `prepared`.
 */
export function describeComparison(
  prepared: PreparedComparison,
  options: DescribeOptions = {},
): ComparisonView {
  const threshold = clampThreshold(options.threshold ?? DEFAULT_THRESHOLD);
  const thresholdText = formatThreshold(threshold);
  const { a, b, names } = prepared;
  const runs = runsTable(a, b, names);
  if (prepared.block !== null) {
    return {
      state: 'blocked',
      blocked: prepared.block,
      runs,
      pairing: [],
      notes: [],
      threshold,
      thresholdText,
      usesThreshold: false,
      targets: [],
      operations: null,
    };
  }
  const context: Context = { names, noun: prepared.noun };
  const targets = prepared.targets.map((target) =>
    target.kind === 'binary'
      ? describeBinary(target, context, threshold, thresholdText)
      : describeMulticlass(target, context),
  );
  return {
    state: 'ready',
    blocked: null,
    runs,
    pairing: pairingLines(prepared),
    notes: prepared.notes,
    threshold,
    thresholdText,
    usesThreshold: targets.some((target) => target.kind === 'binary' && target.table !== null),
    targets,
    operations: buildComparisonOperations({
      a,
      b,
      names,
      prices: options.prices,
      pricesA: options.pricesA,
      pricesB: options.pricesB,
    }),
  };
}

/**
 * One sentence for a screen reader after the flag threshold moves, naming the recall of each run. Null when no
 * number on screen depends on the threshold.
 */
export function comparisonAnnouncement(view: ComparisonView): string | null {
  if (!view.usesThreshold) return null;
  const table = view.targets.find(
    (target) => target.kind === 'binary' && target.table !== null,
  )?.table;
  const recall = table?.rows.find((row) => row.key === 'recall');
  const nameA = table?.columns[1]?.header;
  const nameB = table?.columns[2]?.header;
  const valueA = recall?.cells[1];
  const valueB = recall?.cells[2];
  const head = `Flag threshold ${view.thresholdText}.`;
  if (nameA === undefined || nameB === undefined || valueA === undefined || valueB === undefined) {
    return `${head} The rates in the comparison now use it.`;
  }
  return `${head} Recall is ${valueA} for ${nameA} and ${valueB} for ${nameB}.`;
}

/** Prepares and describes in one call. */
export function compareRuns(
  a: SavedRun,
  b: SavedRun,
  options: PrepareOptions & DescribeOptions = {},
): ComparisonView {
  return describeComparison(prepareComparison(a, b, options), options);
}
