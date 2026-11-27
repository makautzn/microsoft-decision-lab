import type {
  LabelMetrics,
  MulticlassTargetSummary,
  MultilabelTargetSummary,
  OrdinalTargetSummary,
} from '@shared/index';
import { formatInteger, formatNumber, formatPercent, plural } from '../../format';
import {
  countOf,
  formatPoints,
  formatSignedNumber,
  formatThreshold,
  outOf,
  upperFirst,
  type Noun,
} from './text';
import type { Fact, MulticlassView, MultilabelView, OrdinalView, TableView } from './types';

const fact = (term: string, value: string, note?: string): Fact =>
  note === undefined ? { term, value } : { term, value, note };

const pct = (value: number | null | undefined): string => formatPercent(value, 1);

const levelWord = (count: number): string => (count === 1 ? 'level' : 'levels');

function nothingToScore(labelColumn: string, question: string, kind: string): string {
  return `No answered row has both a value in the "${labelColumn}" column and ${kind} to "${question}", so there is nothing to score here.`;
}

export function buildMulticlassView(
  summary: MulticlassTargetSummary,
  index: number,
  noun: Noun,
): MulticlassView {
  const head = { kind: 'multiclass' as const, key: `target-${index}`, heading: summary.label };
  const report = summary.report;
  if (report === null) {
    return {
      ...head,
      intro: '',
      unavailable: nothingToScore(summary.labelColumn, summary.question, 'a choice answer'),
      facts: [],
      matrix: null,
      matrixNote: null,
      classes: null,
      notes: [],
    };
  }
  const { confusion } = report;
  const abstained = report.abstained > 0;
  const facts: Fact[] = [
    fact('Accuracy', pct(report.accuracy), abstained ? 'Abstentions count as misses' : undefined),
    fact('Macro F1', pct(report.macroF1), 'The average F1 of the classes, each counted equally'),
  ];
  if (abstained) {
    facts.push(
      fact(
        'Abstained',
        outOf(report.abstained, report.total),
        summary.abstain === null ? undefined : `The model answered "${summary.abstain}"`,
      ),
      fact(
        'Accuracy when it answered',
        pct(report.accuracyAnswered),
        `${outOf(report.correct, report.answered)} answered rows were right`,
      ),
    );
  }
  if (report.top2Accuracy !== null) {
    facts.push(
      fact(
        'Top-2 accuracy',
        pct(report.top2Accuracy),
        'The right class was one of the two the model rated most likely',
      ),
    );
  }
  if (summary.ece !== null) {
    facts.push(
      fact(
        'Expected calibration error',
        formatPoints(summary.ece),
        'How far its confidence is from how often it was right',
      ),
    );
  }

  const columns = [
    { header: 'Class' },
    { header: 'Support', numeric: true },
    { header: 'Predicted', numeric: true },
    { header: 'Precision', numeric: true },
    { header: 'Recall', numeric: true },
    { header: 'F1', numeric: true },
    ...(abstained ? [{ header: 'Abstained', numeric: true }] : []),
  ];
  const classes: TableView = {
    caption: `Precision, recall and F1 for each class of ${summary.label}`,
    columns,
    rows: report.classes.map((entry, i) => ({
      key: `class-${i}`,
      cells: [
        entry.label,
        formatInteger(entry.support),
        formatInteger(entry.predicted),
        pct(entry.precision),
        pct(entry.recall),
        pct(entry.f1),
        ...(abstained ? [formatInteger(confusion.abstained[i] ?? 0)] : []),
      ],
    })),
  };

  const notes: string[] = [];
  if (report.classes.filter((entry) => entry.support > 0).length <= 1) {
    notes.push(
      'Only one class occurs in the labels, so accuracy cannot tell a model that works from one that always gives the same answer.',
    );
  }
  return {
    ...head,
    intro: `${countOf(report.total, noun)} scored across ${plural(report.classes.length, 'class', 'classes')}.`,
    unavailable: null,
    facts,
    matrix: {
      title: `${upperFirst(noun.many)} by actual and predicted class`,
      labels: confusion.labels,
      counts: confusion.matrix,
    },
    matrixNote: abstained
      ? `The matrix shows answered rows only. Abstentions (${formatInteger(report.abstained)}) are left out of it and count as misses everywhere else.`
      : null,
    classes,
    notes,
  };
}

export function buildOrdinalView(
  summary: OrdinalTargetSummary,
  index: number,
  noun: Noun,
): OrdinalView {
  const head = { kind: 'ordinal' as const, key: `target-${index}`, heading: summary.label };
  const report = summary.report;
  if (report === null) {
    return {
      ...head,
      intro: '',
      unavailable: nothingToScore(summary.labelColumn, summary.question, 'a score answer'),
      facts: [],
      matrix: null,
      notes: [],
    };
  }
  const facts: Fact[] = [
    fact(
      'Average miss',
      `${formatNumber(report.mae)} ${levelWord(report.mae)}`,
      'How many levels the answer is from the label, on average',
    ),
    fact(
      'Within one level',
      pct(report.within1Accuracy),
      'Answers at most one level from the label',
    ),
    fact('Exact level', pct(report.exactAccuracy), 'The answer rounded to the nearest level'),
    fact(
      'Average lean',
      `${formatSignedNumber(report.bias)} ${levelWord(Math.abs(report.bias))}`,
      'Above zero means answers run higher than the labels, below zero lower',
    ),
  ];
  if (report.spearman !== null) {
    facts.push(
      fact(
        'Rank correlation',
        formatNumber(report.spearman),
        '1 means the order of the answers matches the order of the labels',
      ),
    );
  }
  const notes: string[] = [];
  let matrix: OrdinalView['matrix'] = null;
  if (report.confusion === null) {
    notes.push(
      'The matrix is left out because the labels span more than 50 levels, which usually means the label column is not a scale.',
    );
  } else {
    matrix = {
      title: `${upperFirst(noun.many)} by actual and predicted level`,
      labels: report.confusion.levels.map((level) => summary.levels[level] ?? String(level)),
      counts: report.confusion.matrix,
    };
  }
  const scale =
    summary.levels.length > 0 ? ` on a scale of ${plural(summary.levels.length, 'level')}` : '';
  return {
    ...head,
    intro: `${countOf(report.n, noun)} scored${scale}.`,
    unavailable: null,
    facts,
    matrix,
    notes,
  };
}

/** Mean of the values that exist; null when none does. */
function meanOf(values: readonly (number | null)[]): number | null {
  const defined = values.filter((value): value is number => value !== null);
  return defined.length === 0
    ? null
    : defined.reduce((total, value) => total + value, 0) / defined.length;
}

function labelRow(entry: LabelMetrics, position: number): TableView['rows'][number] {
  return {
    key: `label-${position}`,
    cells: [
      entry.label,
      formatInteger(entry.support),
      pct(entry.precision),
      pct(entry.recall),
      pct(entry.f1),
      pct(entry.averagePrecision),
    ],
  };
}

export function buildMultilabelView(
  summary: MultilabelTargetSummary,
  index: number,
  noun: Noun,
): MultilabelView {
  const head = { kind: 'multilabel' as const, key: `target-${index}`, heading: summary.label };
  const report = summary.report;
  if (report === null) {
    return {
      ...head,
      intro: '',
      unavailable: `No answered row has both a value in the "${summary.labelColumn}" column and answers to the label questions, so there is nothing to score here.`,
      facts: [],
      labels: null,
      notes: [],
    };
  }
  const labels: TableView = {
    caption: `Precision, recall and F1 for each label of ${summary.label}, with micro and macro averages`,
    columns: [
      { header: 'Label' },
      { header: 'Support', numeric: true },
      { header: 'Precision', numeric: true },
      { header: 'Recall', numeric: true },
      { header: 'F1', numeric: true },
      { header: 'Average precision', numeric: true },
    ],
    rows: [
      ...report.labels.map(labelRow),
      {
        key: 'micro',
        cells: [
          'Micro average',
          formatInteger(report.labels.reduce((total, entry) => total + entry.support, 0)),
          pct(report.microPrecision),
          pct(report.microRecall),
          pct(report.microF1),
          '–',
        ],
      },
      {
        key: 'macro',
        cells: [
          'Macro average',
          '–',
          pct(meanOf(report.labels.map((entry) => entry.precision))),
          pct(meanOf(report.labels.map((entry) => entry.recall))),
          pct(report.macroF1),
          pct(report.macroAveragePrecision),
        ],
      },
    ],
  };
  const notes = [
    'The micro average pools every yes/no decision, so common labels weigh more. The macro average counts each label equally.',
  ];
  const incomplete = report.rows - report.completeRows;
  if (incomplete > 0) {
    notes.push(
      `${plural(incomplete, 'row')} ${incomplete === 1 ? 'lacks' : 'lack'} an answer for at least one label and ${incomplete === 1 ? 'is' : 'are'} left out of the exact set match and the wrong label decisions.`,
    );
  }
  return {
    ...head,
    intro: `${countOf(report.rows, noun)} scored across ${plural(report.labels.length, 'label')}. A label counts as given when its probability is at least ${formatThreshold(report.threshold)}.`,
    unavailable: null,
    facts: [
      fact(
        'Exact set match',
        pct(report.subsetAccuracy),
        `Rows where every label was right, among the ${countOf(report.completeRows, noun)} with an answer for each`,
      ),
      fact(
        'Wrong label decisions',
        pct(report.hammingLoss),
        'Hamming loss: the share of single yes/no decisions that were wrong',
      ),
    ],
    labels,
    notes,
  };
}
