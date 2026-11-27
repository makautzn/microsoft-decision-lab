import type { ReactElement } from 'react';
import { Block, Facts, Note, Notes, Prose, Section } from './parts';
import { useResultStyles } from './styles';
import type { OperationsView } from './types';

/** Latency, token use and estimated cost, all derived from what the run recorded. */
export function OperationsSection({ view }: { view: OperationsView }): ReactElement {
  const styles = useResultStyles();
  const hasBlocks = view.latency !== null || view.tokens !== null || view.cost !== null;

  return (
    <Section title="Speed and cost">
      {view.empty !== null && <Prose>{view.empty}</Prose>}
      {hasBlocks && (
        <div className={styles.threeUp}>
          {view.latency !== null && (
            <Block title="Latency">
              <Note>{view.latency.basis}</Note>
              <Facts items={view.latency.facts} />
            </Block>
          )}
          {view.tokens !== null && (
            <Block title="Tokens">
              <Facts items={view.tokens} />
            </Block>
          )}
          {view.cost !== null && (
            <Block title="Estimated cost">
              <Facts items={view.cost.facts} />
              <Note>{view.cost.note}</Note>
            </Block>
          )}
        </div>
      )}
      <Notes items={view.notes} />
    </Section>
  );
}
