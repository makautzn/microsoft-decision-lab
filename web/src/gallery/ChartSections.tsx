import { makeStyles, tokens } from '@fluentui/react-components';
import type { ReactElement } from 'react';
import { formatInteger, formatPercent, formatUsd } from '../format';
import type { XYPoint } from '../ui/viz/chartMath';
import {
  ExpectedCostChart,
  GainsChart,
  PrecisionRecallChart,
  ReliabilityChart,
  RocChart,
} from '../ui/viz/charts';
import type { ChartSeriesInput } from '../ui/viz/charts';
import { ConfusionMatrix } from '../ui/viz/ConfusionMatrix';
import { Timeline } from '../ui/viz/Timeline';
import type { TimelineSegment } from '../ui/viz/Timeline';
import { XYChart } from '../ui/viz/XYChart';
import type { XYMarker, XYSeries } from '../ui/viz/XYChart';

/*
 * Deterministic synthetic data, no randomness. Two scorers are described by the share of fraud (tpr)
 * and of legitimate orders (fpr) they flag at each threshold, on 10,000 orders of which 5% are fraud.
 */
interface Scorer {
  tpr: (threshold: number) => number;
  fpr: (threshold: number) => number;
}

const ORDERS_TOTAL = 10_000;
const PREVALENCE = 0.05;
const MISSED_FRAUD_COST = 40;
const FALSE_ALARM_COST = 4;
const COST_BASIS = 1000;
const STEPS = 100;
const OPERATING_THRESHOLD = 0.4;
const REVIEW_CAPACITY = 0.1;

const DECISION_MODEL: Scorer = {
  tpr: (t) => 1 - (4 * t ** 3 - 3 * t ** 4),
  fpr: (t) => (1 - t) ** 6,
};

const BASELINE_SCORE: Scorer = {
  tpr: (t) => 1 - (3 * t ** 2 - 2 * t ** 3),
  fpr: (t) => (1 - t) ** 4,
};

/** 1 down to 0, so recall, false positive rate and share flagged all rise along a curve. */
const FALLING: readonly number[] = Array.from({ length: STEPS + 1 }, (_, i) => 1 - i / STEPS);
const RISING: readonly number[] = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);

const percent0 = (value: number): string => formatPercent(value, 0);

function flagged(scorer: Scorer, t: number): number {
  return PREVALENCE * scorer.tpr(t) + (1 - PREVALENCE) * scorer.fpr(t);
}

function precisionAt(scorer: Scorer, t: number): number {
  return (PREVALENCE * scorer.tpr(t)) / flagged(scorer, t);
}

function precisionRecall(scorer: Scorer): XYPoint[] {
  return FALLING.filter((t) => flagged(scorer, t) > 0).map((t) => ({
    x: scorer.tpr(t),
    y: precisionAt(scorer, t),
  }));
}

function roc(scorer: Scorer): XYPoint[] {
  return FALLING.map((t) => ({ x: scorer.fpr(t), y: scorer.tpr(t) }));
}

function gains(scorer: Scorer): XYPoint[] {
  return FALLING.map((t) => ({ x: flagged(scorer, t), y: scorer.tpr(t) }));
}

function shareFlagged(scorer: Scorer): XYPoint[] {
  return RISING.map((t) => ({ x: t, y: flagged(scorer, t) }));
}

function shareCaught(scorer: Scorer): XYPoint[] {
  return RISING.map((t) => ({ x: t, y: scorer.tpr(t) }));
}

function expectedCost(scorer: Scorer): XYPoint[] {
  return RISING.map((t) => ({
    x: t,
    y:
      COST_BASIS *
      (MISSED_FRAUD_COST * PREVALENCE * (1 - scorer.tpr(t)) +
        FALSE_ALARM_COST * (1 - PREVALENCE) * scorer.fpr(t)),
  }));
}

function pair(model: XYPoint[], baseline: XYPoint[]): ChartSeriesInput[] {
  return [
    { id: 'decision-model', label: 'Decision model', points: model },
    { id: 'baseline-score', label: 'Baseline score', points: baseline },
  ];
}

const OPERATING = {
  recall: DECISION_MODEL.tpr(OPERATING_THRESHOLD),
  precision: precisionAt(DECISION_MODEL, OPERATING_THRESHOLD),
  fpr: DECISION_MODEL.fpr(OPERATING_THRESHOLD),
  label: `Threshold ${percent0(OPERATING_THRESHOLD)}`,
};

const PR_SERIES = pair(precisionRecall(DECISION_MODEL), precisionRecall(BASELINE_SCORE));
const ROC_SERIES: ChartSeriesInput[] = [
  { id: 'decision-model', label: 'Decision model', points: roc(DECISION_MODEL) },
];
const GAINS_SERIES = pair(gains(DECISION_MODEL), gains(BASELINE_SCORE));

const BIN_CENTERS: readonly number[] = Array.from({ length: 10 }, (_, i) => (i + 0.5) / 10);

function reliability(slope: number, wobble: number): XYPoint[] {
  return BIN_CENTERS.map((p) => ({ x: p, y: 0.5 + (p - 0.5) * slope + wobble * Math.sin(9 * p) }));
}

const RELIABILITY_SERIES = pair(reliability(0.92, 0.02), reliability(0.65, 0));
const ORDERS_PER_BIN = BIN_CENTERS.map((p) => ({
  predicted: p,
  count: Math.round(4000 * Math.exp(-5 * p)) + 30,
}));

const COST_POINTS = expectedCost(DECISION_MODEL);
const COST_SERIES: ChartSeriesInput[] = [
  { id: 'decision-model', label: 'Decision model', points: COST_POINTS },
];
const COST_LOWEST = COST_POINTS.reduce<XYPoint>(
  (best, point) => (point.y < best.y ? point : best),
  {
    x: 0,
    y: Number.POSITIVE_INFINITY,
  },
);
const COST_OPTIMUM = {
  threshold: COST_LOWEST.x,
  cost: COST_LOWEST.y,
  label: `Lowest cost ${formatUsd(COST_LOWEST.y)} at ${percent0(COST_LOWEST.x)}`,
};
const COST_CURRENT = { threshold: 0.5, label: `Current threshold ${percent0(0.5)}` };

const FLAGGED_SERIES: XYSeries[] = [
  {
    id: 'decision-model',
    label: 'Decision model',
    points: shareFlagged(DECISION_MODEL),
    line: 'solid',
  },
  {
    id: 'baseline-score',
    label: 'Baseline score',
    points: shareFlagged(BASELINE_SCORE),
    line: 'dashed',
  },
];
const FLAGGED_MARKERS: XYMarker[] = [
  {
    id: 'current',
    kind: 'vline',
    x: OPERATING_THRESHOLD,
    label: `Current threshold ${percent0(OPERATING_THRESHOLD)}`,
  },
  {
    id: 'flagged',
    kind: 'point',
    x: OPERATING_THRESHOLD,
    y: flagged(DECISION_MODEL, OPERATING_THRESHOLD),
    label: `Flags ${formatPercent(flagged(DECISION_MODEL, OPERATING_THRESHOLD), 1)} of orders`,
  },
];
const CAUGHT_SERIES: XYSeries[] = [
  {
    id: 'decision-model',
    label: 'Decision model',
    points: shareCaught(DECISION_MODEL),
    line: 'solid',
    area: true,
  },
];
const NO_POINTS_SERIES: XYSeries[] = [
  { id: 'decision-model', label: 'Decision model', points: [], line: 'solid' },
];

const POSITIVES = Math.round(ORDERS_TOTAL * PREVALENCE);
const NEGATIVES = ORDERS_TOTAL - POSITIVES;
const TRUE_POSITIVES = Math.round(POSITIVES * DECISION_MODEL.tpr(OPERATING_THRESHOLD));
const FALSE_POSITIVES = Math.round(NEGATIVES * DECISION_MODEL.fpr(OPERATING_THRESHOLD));

const FRAUD_LABELS = ['Fraud', 'Not fraud'] as const;
const FRAUD_COUNTS = [
  [TRUE_POSITIVES, POSITIVES - TRUE_POSITIVES],
  [FALSE_POSITIVES, NEGATIVES - FALSE_POSITIVES],
];

const TYPE_LABELS = [
  'Not fraud',
  'Address manipulation',
  'Account takeover',
  'Chargeback abuse',
  'Re-shipping',
] as const;
const TYPE_COUNTS = [
  [8420, 40, 25, 30, 15],
  [12, 118, 6, 3, 9],
  [9, 4, 96, 2, 1],
  [14, 2, 3, 71, 0],
  [7, 11, 1, 0, 54],
];

const MANY_LABELS = [
  ...TYPE_LABELS,
  'Return fraud',
  'Promo abuse',
  'Card testing',
  'Synthetic identity',
  'Courier collusion',
  'Empty-box claim',
  'Delivery-point redirect scheme',
] as const;
const MANY_COUNTS = MANY_LABELS.map((_label, actual) =>
  MANY_LABELS.map((_other, predicted) => {
    if (actual !== predicted) return (actual * 7 + predicted * 3) % 5;
    return actual === 0 ? 8000 : 40 + 7 * actual;
  }),
);

const TIMELINE_SEGMENTS: TimelineSegment[] = [
  { id: 'request', label: 'Whole request', startMs: 0, endMs: 1240, tone: 'neutral' },
  { id: 'gate-1', label: 'Gate 1: classify', startMs: 0, endMs: 312, tone: 'brand' },
  {
    id: 'gate-2',
    label: 'Gate 2: check history',
    startMs: 312,
    endMs: 540,
    tone: 'caution',
    note: 'Slower than usual',
  },
  {
    id: 'gate-3',
    label: 'Gate 3: ask for review',
    startMs: 540,
    endMs: 540,
    skipped: true,
    note: 'Only runs when the score is borderline',
  },
  { id: 'model', label: 'Decision model call', startMs: 540, endMs: 1130, tone: 'brand' },
  { id: 'calibrate', label: 'Calibrate', startMs: 1130, endMs: 1240, tone: 'neutral' },
];

const PR_OPERATING = {
  recall: OPERATING.recall,
  precision: OPERATING.precision,
  label: OPERATING.label,
};
const ROC_OPERATING = { fpr: OPERATING.fpr, tpr: OPERATING.recall, label: OPERATING.label };
const GAINS_CAPACITY = {
  share: REVIEW_CAPACITY,
  label: `Review capacity ${percent0(REVIEW_CAPACITY)} of orders`,
};

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXXXL,
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: '960px',
    minWidth: 0,
    color: tokens.colorNeutralForeground1,
  },
  intro: {
    margin: 0,
    maxWidth: '72ch',
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalL,
    minWidth: 0,
  },
  heading: {
    margin: 0,
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase500,
    lineHeight: tokens.lineHeightBase500,
    fontWeight: tokens.fontWeightSemibold,
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))',
    columnGap: tokens.spacingHorizontalXL,
    rowGap: tokens.spacingVerticalXL,
    minWidth: 0,
  },
  stack: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXL,
    minWidth: 0,
  },
});

/** Every chart, matrix and timeline once, on synthetic data, for checking them by eye. */
export default function ChartSections(): ReactElement {
  const styles = useStyles();
  return (
    <div className={styles.root}>
      <p className={styles.intro}>
        Synthetic sample data for checking the chart components. Nothing here comes from a model
        run.
      </p>

      <section className={styles.section}>
        <h2 className={styles.heading}>Line chart</h2>
        <XYChart
          title="Share of orders flagged at each threshold"
          description="Share of orders flagged at each decision threshold, for the decision model and a baseline score. Raising the threshold flags fewer orders. A vertical line marks the current threshold of 40%."
          xLabel="Decision threshold"
          yLabel="Orders flagged"
          xDomain={[0, 1]}
          yDomain={[0, 1]}
          formatX={percent0}
          formatY={percent0}
          series={FLAGGED_SERIES}
          markers={FLAGGED_MARKERS}
        />
        <div className={styles.grid}>
          <XYChart
            title="Share of fraud caught at each threshold"
            description="Share of fraud caught at each decision threshold for the decision model. Raising the threshold catches less fraud."
            xLabel="Decision threshold"
            yLabel="Fraud caught"
            xDomain={[0, 1]}
            yDomain={[0, 1]}
            formatX={percent0}
            formatY={percent0}
            series={CAUGHT_SERIES}
            height={220}
          />
          <XYChart
            title="Share of fraud caught at each threshold"
            description="Share of fraud caught at each decision threshold. No data yet."
            xLabel="Decision threshold"
            yLabel="Fraud caught"
            xDomain={[0, 1]}
            yDomain={[0, 1]}
            series={NO_POINTS_SERIES}
            height={220}
          />
        </div>
      </section>

      <section className={styles.section}>
        <h2 className={styles.heading}>Model quality curves</h2>
        <div className={styles.grid}>
          <PrecisionRecallChart
            series={PR_SERIES}
            prevalence={PREVALENCE}
            operating={PR_OPERATING}
          />
          <RocChart series={ROC_SERIES} operating={ROC_OPERATING} />
          <ReliabilityChart series={RELIABILITY_SERIES} bins={ORDERS_PER_BIN} />
          <GainsChart series={GAINS_SERIES} capacity={GAINS_CAPACITY} />
          <ExpectedCostChart
            title="Expected cost per 1,000 orders against decision threshold"
            series={COST_SERIES}
            optimum={COST_OPTIMUM}
            current={COST_CURRENT}
          />
        </div>
      </section>

      <section className={styles.section}>
        <h2 className={styles.heading}>Confusion matrices</h2>
        <div className={styles.stack}>
          <ConfusionMatrix
            title={`Fraud decisions at a ${percent0(OPERATING_THRESHOLD)} threshold, ${formatInteger(ORDERS_TOTAL)} orders`}
            labels={FRAUD_LABELS}
            counts={FRAUD_COUNTS}
            positiveIndex={0}
          />
          <ConfusionMatrix
            title="Fraud type, predicted against actual"
            labels={TYPE_LABELS}
            counts={TYPE_COUNTS}
          />
          <ConfusionMatrix
            title="Twelve fraud types, compact layout"
            labels={MANY_LABELS}
            counts={MANY_COUNTS}
          />
        </div>
      </section>

      <section className={styles.section}>
        <h2 className={styles.heading}>Latency timeline</h2>
        <Timeline
          title="Time spent in each step of one request"
          segments={TIMELINE_SEGMENTS}
          totalMs={1240}
        />
      </section>
    </div>
  );
}
