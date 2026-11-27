import type { ReactElement } from 'react';
import { Block, DataTable, Facts, Notes, Prose, Section } from './parts';
import type { RunSummaryView } from './types';

/** What was run and how it went: the state of the run, the counts, why rows failed and what the targets could not use. */
export function RunSummarySection({ view }: { view: RunSummaryView }): ReactElement {
  return (
    <Section title="Run summary">
      {view.message !== null && <Prose>{view.message}</Prose>}
      <Facts items={view.facts} />
      {view.failures !== null && (
        <Block title="Why rows failed">
          <DataTable table={view.failures} />
        </Block>
      )}
      <Notes items={view.notes} />
    </Section>
  );
}
