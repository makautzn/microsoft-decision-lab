import type { ReactElement } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';
import { selectedRunOf, useRunStore } from '../../eval/runStore';
import { tabById } from '../../nav';
import { useAnnouncer } from '../../ui/Announcer';
import { PageHeader } from '../../ui/PageHeader';
import { AnnounceContext } from './announce';
import { EmptyState } from './EmptyState';
import { RunPage } from './RunPage';

const useStyles = makeStyles({
  page: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXL,
    minWidth: 0,
  },
});

const DESCRIPTION =
  'Choose what to do with each score: approve it, send it to a person, or hold the shipment until a person verifies it. The threshold is a business decision. It depends on what a miss, a review and a wrongly held order cost you, how many reviews your team can handle, and how common fraud really is.';

export default function PolicyTab(): ReactElement {
  const styles = useStyles();
  const { region, announce } = useAnnouncer();
  const store = useRunStore();
  const run = selectedRunOf(store);
  return (
    <AnnounceContext.Provider value={announce}>
      <PageHeader title={tabById('policy').label} description={DESCRIPTION} />
      <div className={styles.page}>
        {run ? <RunPage run={run} runs={store.runs} /> : <EmptyState />}
      </div>
      {region}
    </AnnounceContext.Provider>
  );
}
