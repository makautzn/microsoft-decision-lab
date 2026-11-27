import type {
  BaselineSummary,
  BinaryTarget,
  BinaryTargetSummary,
  EvalRow,
  EvalTask,
  ThresholdMetrics,
} from '@shared/index';
import { formatNumber, formatPercent } from '../../format';
import {
  baselinePrSeries,
  prChartView,
  reliabilityChartView,
  rocChartView,
  thresholdMatrix,
} from './chartAdapters';
import {
  countOf,
  formatPoints,
  formatShare,
  formatThreshold,
  outOf,
  upperFirst,
  type Noun,
} from './text';
import type { BaselineView, BinaryView, Fact, TableView } from './types';

export interface BinaryViewInput {
  summary: BinaryTargetSummary;
  /** The task's own target, which the baseline curve is paired against. */
  target: BinaryTarget;
  /** Position in `task.targets`, used as the key. */
  index: number;
  task: EvalTask;
  rows: readonly EvalRow[];
  /** True for the first binary target: the baseline column belongs to it alone. */
  primary: boolean;
  /** The run summary's baseline block; null when no row has a baseline value. */
  baseline: BaselineSummary | null;
  noun: Noun;
  curvePoints: number;
}

/** Below this share of positives, accuracy mostly measures how many negatives there are. */
const RARE_SHARE = 0.1;

const fact = (term: string, value: string, note?: string): Fact =>
  note === undefined ? { term, value } : { term, value, note };

const pct = (value: number | null | undefined): string => formatPercent(value, 1);

/** What a screen reader hears for a rate that does not exist. */
const spoken = (value: number | null): string => (value === null ? 'not defined' : pct(value));

function positiveMeaning(summary: BinaryTargetSummary): string {
  return `${summary.labelColumn} is ${String(summary.positive)}`;
}

function intro(summary: BinaryTargetSummary, noun: Noun): string {
  const lines = [`${countOf(summary.n, noun)} scored.`];
  const positives = countOf(summary.positives, noun);
  const verb = summary.positives === 1 ? 'is' : 'are';
  const share = summary.prevalence === null ? '' : `, ${pct(summary.prevalence)} of the total`;
  lines.push(`Positive means ${positiveMeaning(summary)}: ${positives} ${verb} positive${share}.`);
  if (summary.source === 'choice' && summary.positiveOption) {
    lines.push(`The score is the probability of the option "${summary.positiveOption}".`);
  }
  if (summary.source === 'score') {
    lines.push(
      'This question gives a score on a scale, so the threshold applies to that score rescaled from 0% to 100%.',
    );
  }
  return lines.join(' ');
}

function thresholdFacts(at: ThresholdMetrics, prevalence: number | null): Fact[] {
  const positives = at.tp + at.fn;
  const negatives = at.fp + at.tn;
  const flagged = at.tp + at.fp;
  const rare = prevalence !== null && prevalence <= RARE_SHARE;
  return [
    fact(
      'Recall',
      pct(at.recall),
      positives > 0
        ? `${outOf(at.tp, positives)} positives flagged`
        : 'There are no positives to find',
    ),
    fact(
      'Precision',
      pct(at.precision),
      flagged > 0
        ? `${outOf(at.tp, flagged)} flagged are positive`
        : 'Nothing is flagged at this threshold',
    ),
    fact('F1', pct(at.f1), 'The balance of precision and recall'),
    fact(
      'False positive rate',
      pct(at.fpr),
      negatives > 0 ? `${outOf(at.fp, negatives)} negatives flagged` : 'There are no negatives',
    ),
    {
      ...fact(
        'Accuracy',
        pct(at.accuracy),
        rare
          ? `Flagging nothing would score ${pct(1 - prevalence)}, so this says little here`
          : undefined,
      ),
      quiet: true,
    },
  ];
}

function rankingFacts(summary: BinaryTargetSummary): Fact[] {
  if (summary.averagePrecision === null) return [];
  return [
    fact(
      'Average precision',
      pct(summary.averagePrecision),
      `A model that guessed would score about ${pct(summary.prevalence)}`,
    ),
  ];
}

function reviewSection(summary: BinaryTargetSummary, noun: Noun): BinaryView['review'] {
  if (summary.atReviewRate.length === 0) return null;
  const table: TableView = {
    caption: `What the highest-scoring ${noun.many} find, for each review capacity`,
    columns: [
      { header: 'If you can review' },
      { header: 'Positives found', numeric: true },
      { header: 'Precision', numeric: true },
      { header: 'Lift', numeric: true },
    ],
    rows: summary.atReviewRate.map((point) => ({
      key: `rate-${point.rate}`,
      cells: [
        `${formatShare(point.rate)} of ${noun.many}`,
        pct(point.recall),
        pct(point.precision),
        point.lift === null ? '–' : `${formatNumber(point.lift)}×`,
      ],
    })),
  };
  return {
    heading: 'Review capacity',
    table,
    note: `Reviewing starts from the highest probability. Lift is precision divided by the ${pct(summary.prevalence)} of ${noun.many} that are positive overall.`,
  };
}

function baselineSection(input: BinaryViewInput): BaselineView | null {
  const column = input.task.baselineColumn;
  if (!input.primary || !column) return null;
  const sentence = `The baseline is a simulated engine: the dataset's "${column}" column, generated for this lab rather than produced by any real system.`;
  const baseline = input.baseline;
  if (!baseline) {
    return {
      sentence,
      facts: [],
      table: null,
      unavailable: `No answered row has a number in the "${column}" column, so there is no baseline to compare with.`,
    };
  }
  const { noun } = input;
  const bothScore = `On the ${countOf(baseline.n, noun)} that both score`;
  const baselineByRate = new Map(
    baseline.baseline.atReviewRate.map((point) => [point.rate, point] as const),
  );
  const table: TableView | null =
    baseline.model.atReviewRate.length === 0
      ? null
      : {
          caption:
            'Share of positives found at each review capacity, the model against the baseline',
          columns: [
            { header: 'If you can review' },
            { header: 'Model finds', numeric: true },
            { header: 'Baseline finds', numeric: true },
          ],
          rows: baseline.model.atReviewRate.map((point) => ({
            key: `rate-${point.rate}`,
            cells: [
              `${formatShare(point.rate)} of ${noun.many}`,
              pct(point.recall),
              pct(baselineByRate.get(point.rate)?.recall),
            ],
          })),
        };
  return {
    sentence,
    facts: [
      fact('Average precision, model', pct(baseline.model.averagePrecision), bothScore),
      fact(
        'Average precision, baseline',
        pct(baseline.baseline.averagePrecision),
        `Orders ranked by the "${baseline.column}" column`,
      ),
      fact(
        'Rank agreement',
        baseline.spearman === null ? '–' : formatNumber(baseline.spearman),
        '1 means both put the rows in the same order',
      ),
    ],
    table,
    unavailable: null,
  };
}

function calibrationSection(summary: BinaryTargetSummary): BinaryView['calibration'] {
  if (summary.source === 'score') {
    return {
      chart: null,
      text: 'Calibration is not shown. This question gives a score on a scale, not a probability, so there is nothing to compare with how often the positives occur.',
    };
  }
  const chart = reliabilityChartView(summary);
  if (chart === null || summary.ece === null) return null;
  return {
    chart,
    text: `Expected calibration error is ${formatPoints(summary.ece)}. Averaged over the bins, the probabilities differ from the share that turned out positive by this much.`,
  };
}

function rocSection(summary: BinaryTargetSummary): BinaryView['roc'] {
  const chart = rocChartView(summary);
  if (chart === null) return null;
  return {
    chart,
    facts: [
      fact(
        'Area under the ROC curve',
        summary.auc === null ? '–' : formatNumber(summary.auc),
        'A model that guessed would score 0.5',
      ),
    ],
    note: 'With rare positives this chart can look strong while most flagged rows are false alarms. Judge the model on the precision-recall chart.',
  };
}

function announce(summary: BinaryTargetSummary, at: ThresholdMetrics | null, noun: Noun): string {
  const threshold = formatThreshold(summary.threshold);
  if (at === null) return `Threshold ${threshold}. There are no scored ${noun.many}.`;
  const flagged = countOf(at.tp + at.fp, noun);
  return `Threshold ${threshold}. ${flagged} flagged. Recall ${spoken(at.recall)}, precision ${spoken(at.precision)}, false positive rate ${spoken(at.fpr)}.`;
}

export function buildBinaryView(input: BinaryViewInput): BinaryView {
  const { summary, target, index, task, rows, noun, curvePoints } = input;
  const at = summary.atThreshold;
  const head = {
    kind: 'binary' as const,
    key: `target-${index}`,
    heading: summary.label,
    threshold: summary.threshold,
    thresholdText: formatThreshold(summary.threshold),
    announcement: announce(summary, at, noun),
  };
  if (summary.n === 0 || at === null) {
    return {
      ...head,
      intro: '',
      unavailable: `No answered row has both a value in the "${summary.labelColumn}" column and a usable answer to "${summary.question}", so there is nothing to score here.`,
      pr: null,
      ranking: [],
      matrix: null,
      atThreshold: [],
      review: null,
      baseline: null,
      calibration: null,
      roc: null,
    };
  }
  const bothClasses = summary.positives > 0 && summary.negatives > 0;
  const overlay = input.primary ? baselinePrSeries(task, rows, target, curvePoints) : null;
  return {
    ...head,
    intro: intro(summary, noun),
    unavailable: bothClasses
      ? null
      : `Every scored ${noun.one} is ${summary.positives === 0 ? 'negative' : 'positive'}, so there is no precision-recall curve, ROC curve or average precision: they need both kinds. The counts at the threshold are below.`,
    pr: prChartView(summary, overlay),
    ranking: rankingFacts(summary),
    matrix: thresholdMatrix(
      at,
      `${upperFirst(noun.many)} at a ${formatThreshold(summary.threshold)} threshold`,
    ),
    atThreshold: thresholdFacts(at, summary.prevalence),
    review: bothClasses ? reviewSection(summary, noun) : null,
    baseline: baselineSection(input),
    calibration: calibrationSection(summary),
    roc: rocSection(summary),
  };
}
