import { useDeferredValue, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import type { Price, SavedRun } from '@shared/index';
import { useAnnouncer } from '../../ui/Announcer';
import { usePricing } from '../../ui/usePricing';
import { useSettledAnnouncement } from './announce';
import { BinarySection } from './BinarySection';
import { MulticlassSection, MultilabelSection, OrdinalSection } from './ClassSections';
import { OperationsSection } from './OperationsSection';
import { RunSummarySection } from './RunSummarySection';
import { SlicesSection } from './SlicesSection';
import { useResultStyles } from './styles';
import type { TargetView } from './types';
import { useRunPrices } from './useRunPrices';
import { buildResultsView, DEFAULT_THRESHOLD } from './viewModel';

export interface RunResultsProps {
  /** A finished run. Nothing here changes it, saves it or calls the server. */
  run: SavedRun;
  /**
   * What the run's cost is worked out at. Left out, it is the price chosen in the settings. Give the price of
   * another model when the run was not made with that one, or `null` when the run has no price, so no cost is
   * estimated for it.
   */
  price?: Price | null;
}

interface TargetSectionProps {
  view: TargetView;
  threshold: number;
  onThresholdChange: (threshold: number) => void;
}

function TargetSection({ view, threshold, onThresholdChange }: TargetSectionProps): ReactElement {
  switch (view.kind) {
    case 'binary':
      return (
        <BinarySection view={view} threshold={threshold} onThresholdChange={onThresholdChange} />
      );
    case 'multiclass':
      return <MulticlassSection view={view} />;
    case 'ordinal':
      return <OrdinalSection view={view} />;
    case 'multilabel':
      return <MultilabelSection view={view} />;
  }
}

/**
 * What a finished run tells you: how the run went, how each target did, how the answers differ between
 * slices of the data, and what it costs. Everything is worked out from the rows of the run, and the sections
 * start at heading level three, under the heading of the page that embeds this.
 */
export function RunResults({ run, price }: RunResultsProps): ReactElement {
  const styles = useResultStyles();
  const { price: chosen } = usePricing();
  const prices = useRunPrices(price, chosen);
  // The slider follows the pointer at once, and the numbers catch up when the browser has time.
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD);
  const settled = useDeferredValue(threshold);
  const view = useMemo(
    () => buildResultsView(run, { threshold: settled, prices }),
    [run, settled, prices],
  );
  const { region, announce } = useAnnouncer();
  useSettledAnnouncement(run.id, view.announcement, announce);

  return (
    <div className={styles.page}>
      <RunSummarySection view={view.summary} />
      {view.targets.map((target) => (
        <TargetSection
          key={target.key}
          view={target}
          threshold={threshold}
          onThresholdChange={setThreshold}
        />
      ))}
      {view.slices !== null && <SlicesSection view={view.slices} />}
      {view.operations !== null && <OperationsSection view={view.operations} />}
      {region}
    </div>
  );
}
