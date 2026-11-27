import { useDeferredValue, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import type { Price, SavedRun } from '@shared/index';
import { useAnnouncer } from '../../ui/Announcer';
import { usePricing } from '../../ui/usePricing';
import { useSettledAnnouncement } from './announce';
import { comparisonAnnouncement, describeComparison, prepareComparison } from './comparison';
import { ComparisonOperationsSection, ComparisonTargetSection } from './ComparisonSections';
import { Block, DataTable, Notes, Prose, Section } from './parts';
import { useResultStyles } from './styles';
import { useRunPrices } from './useRunPrices';
import { DEFAULT_THRESHOLD } from './viewModel';

export interface RunComparisonProps {
  /** The run being looked at. */
  a: SavedRun;
  /** The run it is compared with. */
  b: SavedRun;
  /**
   * What the cost of run `a` is worked out at. Left out, it is the price chosen in the settings; `null` means
   * the run has no price, so no cost is estimated for it.
   */
  priceA?: Price | null;
  /** The same for run `b`. */
  priceB?: Price | null;
}

/**
 * Two runs of the same dataset, row by row. It says how much the runs share before it says anything about
 * which is better, and when they share too little it says so instead of showing numbers. The sections
 * start at heading level three, under the heading of the page that embeds this.
 */
export function RunComparison({ a, b, priceA, priceB }: RunComparisonProps): ReactElement {
  const styles = useResultStyles();
  const { price: chosen } = usePricing();
  const pricesA = useRunPrices(priceA, chosen);
  const pricesB = useRunPrices(priceB, chosen);
  // The resampling is the slow part and does not depend on the threshold, so it is done once per pair of runs.
  const prepared = useMemo(() => prepareComparison(a, b), [a, b]);
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD);
  const settled = useDeferredValue(threshold);
  const view = useMemo(
    () => describeComparison(prepared, { threshold: settled, pricesA, pricesB }),
    [prepared, settled, pricesA, pricesB],
  );
  const { region, announce } = useAnnouncer();
  useSettledAnnouncement(`${a.id}:${b.id}`, comparisonAnnouncement(view), announce);

  return (
    <div className={styles.page}>
      <Section title="Runs compared">
        {view.blocked !== null && (
          <Block title={view.blocked.title}>
            <Prose>{view.blocked.message}</Prose>
          </Block>
        )}
        <DataTable table={view.runs} />
        <Notes items={view.pairing} />
        <Notes items={view.notes} />
      </Section>
      {view.targets.map((target) => (
        <ComparisonTargetSection
          key={target.key}
          view={target}
          threshold={threshold}
          onThresholdChange={setThreshold}
        />
      ))}
      {view.operations !== null && <ComparisonOperationsSection view={view.operations} />}
      {region}
    </div>
  );
}
