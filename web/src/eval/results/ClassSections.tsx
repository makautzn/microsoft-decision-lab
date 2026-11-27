import type { ReactElement } from 'react';
import { ConfusionMatrix } from '../../ui/viz/ConfusionMatrix';
import { Block, DataTable, Facts, Note, Notes, Prose, Section } from './parts';
import type { MatrixView, MulticlassView, MultilabelView, OrdinalView } from './types';

function Matrix({ matrix }: { matrix: MatrixView }): ReactElement {
  return (
    <ConfusionMatrix
      title={matrix.title}
      labels={matrix.labels}
      counts={matrix.counts}
      positiveIndex={matrix.positiveIndex}
    />
  );
}

/** A category target: where each class goes wrong, and how each class does on its own. Abstentions count as misses. */
export function MulticlassSection({ view }: { view: MulticlassView }): ReactElement {
  return (
    <Section title={view.heading}>
      {view.intro !== '' && <Prose>{view.intro}</Prose>}
      {view.unavailable !== null && <Prose>{view.unavailable}</Prose>}
      <Facts items={view.facts} />
      {view.matrix !== null && (
        <Block title="Confusion matrix">
          <Matrix matrix={view.matrix} />
          {view.matrixNote !== null && <Note>{view.matrixNote}</Note>}
        </Block>
      )}
      {view.classes !== null && (
        <Block title="Each class">
          <DataTable table={view.classes} />
        </Block>
      )}
      <Notes items={view.notes} />
    </Section>
  );
}

/** A scale target: how far the answers are from the labels, and where they land. */
export function OrdinalSection({ view }: { view: OrdinalView }): ReactElement {
  return (
    <Section title={view.heading}>
      {view.intro !== '' && <Prose>{view.intro}</Prose>}
      {view.unavailable !== null && <Prose>{view.unavailable}</Prose>}
      <Facts items={view.facts} />
      {view.matrix !== null && (
        <Block title="Confusion matrix">
          <Matrix matrix={view.matrix} />
        </Block>
      )}
      <Notes items={view.notes} />
    </Section>
  );
}

/** A target with several yes/no labels: each label on its own, with the pooled and the averaged scores. */
export function MultilabelSection({ view }: { view: MultilabelView }): ReactElement {
  return (
    <Section title={view.heading}>
      {view.intro !== '' && <Prose>{view.intro}</Prose>}
      {view.unavailable !== null && <Prose>{view.unavailable}</Prose>}
      <Facts items={view.facts} />
      {view.labels !== null && (
        <Block title="Each label">
          <DataTable table={view.labels} />
        </Block>
      )}
      <Notes items={view.notes} />
    </Section>
  );
}
