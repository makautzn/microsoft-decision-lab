import { useCallback, useEffect, type ReactElement } from 'react';
import { tabById } from '../../nav';
import { useSession } from '../../shell/SessionContext';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { PageHeader } from '../../ui/PageHeader';
import { loadScenarioCatalog, usePlayground } from '../playground/playgroundStore';
import { Gallery } from './Gallery';
import { LoadingScenarios } from './Notices';

export default function ScenariosTab(): ReactElement {
  const { client } = useSession();
  // The Playground reads the same catalog, so the files are fetched once for both tabs.
  const { scenarios: catalog } = usePlayground();
  const reload = useCallback(() => {
    void loadScenarioCatalog(client);
  }, [client]);
  useEffect(() => {
    reload();
  }, [reload]);

  return (
    <>
      <PageHeader
        title={tabById('scenarios').label}
        description="Pick a scenario, read what it asks and why it matters, then load it into the Playground or run it against its labelled dataset."
      />
      {catalog.status === 'failed' ? (
        <ErrorNotice error={catalog.error} title="Scenarios could not be loaded" onRetry={reload} />
      ) : catalog.status === 'ready' ? (
        <Gallery scenarios={catalog.scenarios} warnings={catalog.warnings} />
      ) : (
        <LoadingScenarios />
      )}
    </>
  );
}
