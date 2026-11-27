import { useMemo, type ReactElement } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';
import type { BandPolicy, BinaryPoint, PolicyCosts } from '@shared/index';
import type { Noun } from '../../eval/results/text';
import {
  ExpectedCostChart,
  GainsChart,
  PrecisionRecallChart,
  ReliabilityChart,
} from '../../ui/viz/charts';
import {
  calibrationShareNote,
  calibrationView,
  capacityMarker,
  costChartData,
  currentReviewMarker,
  gainsSeries,
  operatingPoint,
  prSeries,
} from './chartData';
import type { CapacityView } from './policyModel';
import { Section } from './Section';
import { usePolicyStyles } from './styles';
import { formatCost, percentWords } from './text';

const useStyles = makeStyles({
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))',
    columnGap: tokens.spacingHorizontalXXL,
    rowGap: tokens.spacingVerticalXXL,
    alignItems: 'start',
    minWidth: 0,
  },
  chart: {
    minWidth: 0,
  },
});

export interface PolicyChartsProps {
  /** The orders as scored in the run, for the calibration view. */
  points: readonly BinaryPoint[];
  /** The same orders re-weighted to the production fraud share, for every other chart. */
  weighted: readonly BinaryPoint[];
  costs: PolicyCosts;
  bands: BandPolicy;
  baseRate: number;
  /** Fraud share of the run itself. */
  runShare: number | null;
  capacity: CapacityView | null;
  noun: Noun;
}

/** The four curves behind the decision: cost, gains, calibration, and precision against recall. */
export function PolicyCharts({
  points,
  weighted,
  costs,
  bands,
  baseRate,
  runShare,
  capacity,
  noun,
}: PolicyChartsProps): ReactElement {
  const styles = usePolicyStyles();
  const local = useStyles();
  const { reviewFrom } = bands;
  const capacityShare = capacity ? capacity.share : null;

  const cost = useMemo(() => costChartData(weighted, costs), [weighted, costs]);
  const currentMarker = useMemo(() => currentReviewMarker(reviewFrom), [reviewFrom]);
  const gains = useMemo(() => gainsSeries(weighted), [weighted]);
  const capacityLine = useMemo(() => capacityMarker(capacityShare), [capacityShare]);
  const calibration = useMemo(() => calibrationView(points, noun), [points, noun]);
  const precisionRecall = useMemo(() => prSeries(weighted), [weighted]);
  const operating = useMemo(() => operatingPoint(weighted, bands), [weighted, bands]);

  const production = percentWords(baseRate, 2);
  return (
    <div className={local.grid}>
      <Section title="Expected cost by threshold">
        <p className={styles.prose}>
          What every 1,000 {noun.many} cost if everything from one threshold up goes to a person and
          nothing is held, at your costs and {production} fraud. The marker is the cheapest
          threshold; the line is your Review from. This curve prices one review threshold with no
          hold band.
        </p>
        <div className={local.chart}>
          {cost && (
            <ExpectedCostChart
              series={cost.series}
              optimum={cost.optimum}
              current={currentMarker}
              formatCost={formatCost}
            />
          )}
        </div>
      </Section>
      <Section title="How much fraud the first reviews catch">
        <p className={styles.prose}>
          If a person reviews the riskiest {noun.many} first, this is the share of fraud found after
          the first part of them, at {production} fraud.
          {capacityLine ? ' The line marks how many your team can review.' : ''}
        </p>
        <div className={local.chart}>
          {gains.length > 0 && <GainsChart series={gains} capacity={capacityLine} />}
        </div>
      </Section>
      <Section title="Calibration">
        <p className={styles.prose}>
          Calibration asks whether the probability the model states matches how often it is right.
          Points near the diagonal mean it does.
        </p>
        <div className={local.chart}>
          {calibration && <ReliabilityChart series={calibration.series} bins={calibration.bins} />}
        </div>
        {calibration?.example && <p className={styles.prose}>{calibration.example}</p>}
        {calibration?.error && <p className={styles.prose}>{calibration.error}</p>}
        <p className={styles.note}>{calibrationShareNote(runShare, baseRate)}</p>
      </Section>
      <Section title="Precision against recall">
        <p className={styles.prose}>
          Precision is the share of flagged {noun.many} that are fraud. Recall is the share of fraud
          that is flagged. The dashed line is a model with no skill, which would flag fraud at the
          production share of {production}. The marker is your bands, counting every {noun.one} sent
          to a person as flagged.
        </p>
        <div className={local.chart}>
          {precisionRecall.length > 0 && (
            <PrecisionRecallChart
              series={precisionRecall}
              prevalence={baseRate}
              operating={operating}
            />
          )}
        </div>
      </Section>
    </div>
  );
}
