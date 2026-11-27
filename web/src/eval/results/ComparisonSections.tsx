import type { ReactElement } from 'react';
import type { ComparisonOperationsView, ComparisonTargetView } from './comparisonTypes';
import { Block, DataTable, Facts, Note, Notes, Prose, Section, ThresholdControl } from './parts';

export interface ComparisonTargetSectionProps {
  view: ComparisonTargetView;
  threshold: number;
  onThresholdChange: (threshold: number) => void;
}

/**
 * One target, two runs. The sample and the reading come first, so the table is never read without them. The
 * reading is about average precision, which does not depend on the flag threshold; the rates in the table
 * and the paired test do.
 */
export function ComparisonTargetSection({
  view,
  threshold,
  onThresholdChange,
}: ComparisonTargetSectionProps): ReactElement {
  const { table } = view;
  return (
    <Section title={`Comparison: ${view.heading}`}>
      {view.reading !== null && <Prose strong>{view.reading}</Prose>}
      <Note>{view.sample}</Note>
      {view.unavailable !== null && <Prose>{view.unavailable}</Prose>}
      {table !== null && (
        <>
          {view.kind === 'binary' && (
            <ThresholdControl value={threshold} onChange={onThresholdChange} />
          )}
          <DataTable table={table} />
          {view.tableNote !== null && <Note>{view.tableNote}</Note>}
        </>
      )}
      {view.tests.length > 0 && (
        <Block title="Paired test and interval">
          <Facts items={view.tests} />
        </Block>
      )}
      <Notes items={view.notes} />
    </Section>
  );
}

/** Latency, tokens and cost per 1,000 rows for the two runs side by side. */
export function ComparisonOperationsSection({
  view,
}: {
  view: ComparisonOperationsView;
}): ReactElement {
  return (
    <Section title="Comparison: speed and cost">
      {view.empty !== null && <Prose>{view.empty}</Prose>}
      {view.basis !== null && <Note>{view.basis}</Note>}
      {view.table !== null && <DataTable table={view.table} />}
      {view.tableNote !== null && <Note>{view.tableNote}</Note>}
      <Notes items={view.notes} />
    </Section>
  );
}
