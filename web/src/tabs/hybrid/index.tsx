import type { ReactElement } from 'react';
import { Link } from '@fluentui/react-components';
import { formatHash, tabById } from '../../nav';
import { PageHeader } from '../../ui/PageHeader';
import { useAnnouncer } from '../../ui/Announcer';
import { CompareSection } from './CompareSection';
import { ConnectionSection } from './ConnectionSection';
import { EscalationSection } from './EscalationSection';
import { PromptSection } from './PromptSection';
import { ResultsSection } from './ResultsSection';
import { RunSection } from './RunSection';
import { useHybridStyles } from './styles';
import { useHybridSource } from './useHybridSource';

const DESCRIPTION =
  'Put Decision and a chat model side by side on the same orders, then see what a cascade would cost and deliver. The lab shows the numbers and their limits, and does not pick a winner.';

const NO_ORDERS: readonly never[] = [];

export default function HybridTab(): ReactElement {
  const styles = useHybridStyles();
  const source = useHybridSource();
  const { region, announce } = useAnnouncer();

  return (
    <>
      <PageHeader title={tabById('hybrid').label} description={DESCRIPTION} />
      {region}
      <div className={styles.page}>
        <ConnectionSection
          task={source.scenario?.evaluation ?? null}
          chosen={source.chosen?.records ?? NO_ORDERS}
          announce={announce}
        />
        <CompareSection source={source} />
        <PromptSection source={source} />
        <RunSection source={source} announce={announce} />
        <ResultsSection source={source} announce={announce} />
        <EscalationSection source={source} announce={announce} />
        <p className={styles.note}>
          To have Decision gate the orders and the chat model write a summary for the ones it flags,
          see{' '}
          <Link href={formatHash('pipeline', { preset: 'fraud-gate-llm' })}>
            gate then summarise in the Pipeline tab
          </Link>
          .
        </p>
      </div>
    </>
  );
}
