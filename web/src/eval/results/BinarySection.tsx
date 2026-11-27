import { useState } from 'react';
import type { ReactElement } from 'react';
import { PrecisionRecallChart, ReliabilityChart, RocChart } from '../../ui/viz/charts';
import { ConfusionMatrix } from '../../ui/viz/ConfusionMatrix';
import { Block, DataTable, Facts, Note, Prose, Section, ThresholdControl } from './parts';
import { useResultStyles } from './styles';
import type { BinaryView } from './types';

export interface BinarySectionProps {
  view: BinaryView;
  /** What the slider shows. It can run ahead of the numbers while they are being recomputed. */
  threshold: number;
  onThresholdChange: (threshold: number) => void;
}

/**
 * A yes/no target. Positives are rare in a fraud problem, so the section leads with precision and recall, and
 * accuracy comes last and quiet.
 */
export function BinarySection({
  view,
  threshold,
  onThresholdChange,
}: BinarySectionProps): ReactElement {
  const styles = useResultStyles();
  const [rocOpen, setRocOpen] = useState(false);
  const { pr, matrix, review, baseline, calibration, roc } = view;

  return (
    <Section title={view.heading}>
      {view.intro !== '' && <Prose>{view.intro}</Prose>}
      {view.unavailable !== null && <Prose>{view.unavailable}</Prose>}
      {matrix !== null && (
        <>
          <ThresholdControl value={threshold} onChange={onThresholdChange} />
          <div className={styles.twoUp}>
            {pr !== null && (
              <Block title="Precision and recall">
                <PrecisionRecallChart
                  title={pr.title}
                  series={pr.series}
                  prevalence={pr.prevalence ?? undefined}
                  operating={pr.operating ?? undefined}
                />
                <Facts items={view.ranking} />
              </Block>
            )}
            <Block title="At this threshold">
              <Facts items={view.atThreshold} />
              <ConfusionMatrix
                title={matrix.title}
                labels={matrix.labels}
                counts={matrix.counts}
                positiveIndex={matrix.positiveIndex}
              />
            </Block>
            {review !== null && (
              <Block title={review.heading}>
                <DataTable table={review.table} />
                <Note>{review.note}</Note>
              </Block>
            )}
            {baseline !== null && (
              <Block title="Compared with the baseline">
                <Prose>{baseline.sentence}</Prose>
                {baseline.unavailable !== null && <Note>{baseline.unavailable}</Note>}
                <Facts items={baseline.facts} />
                {baseline.table !== null && <DataTable table={baseline.table} showCaption />}
              </Block>
            )}
            {calibration !== null && (
              <Block title="Calibration">
                {calibration.chart !== null && (
                  <ReliabilityChart
                    title={calibration.chart.title}
                    series={calibration.chart.series}
                    bins={calibration.chart.bins}
                  />
                )}
                <Prose>{calibration.text}</Prose>
              </Block>
            )}
            {roc !== null && (
              <details
                className={styles.disclosure}
                onToggle={(event) => setRocOpen(event.currentTarget.open)}
              >
                <summary className={styles.summary}>ROC curve</summary>
                <div className={styles.disclosureBody}>
                  {rocOpen && (
                    <RocChart
                      title={roc.chart.title}
                      series={roc.chart.series}
                      operating={roc.chart.operating ?? undefined}
                    />
                  )}
                  <Facts items={roc.facts} />
                  <Note>{roc.note}</Note>
                </div>
              </details>
            )}
          </div>
        </>
      )}
    </Section>
  );
}
