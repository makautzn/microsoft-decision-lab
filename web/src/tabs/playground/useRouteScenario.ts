import { useEffect } from 'react';
import { labError } from '@shared/index';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { getPlayground, loadScenario, loadScenarioCatalog } from './playgroundStore';

/**
 * Loads the example named by `#/playground?scenario=<id>`.
 *
 * The link is only an entry point: loading from the Examples menu does not rewrite it. An example that is
 * already loaded and unedited is left alone, so a second visit through the same link keeps the answer and
 * the run history, and the second effect pass of StrictMode does not load it twice. An edited example is
 * loaded again, and the usual undo offer covers the edits.
 *
 * There is deliberately no "cancelled" flag: StrictMode runs the effect, cleans up and runs it again, and a
 * flag set by the first cleanup would drop the only load that was started.
 */
export function useRouteScenario(announce: (message: string) => void): void {
  const { client } = useSession();
  const { route, setNotice } = useShell();
  const scenarioId = route.tab === 'playground' ? route.params.get('scenario') : null;

  useEffect(() => {
    if (!scenarioId) return;
    void loadScenarioCatalog(client).then((catalog) => {
      if (catalog.status === 'failed') {
        setNotice(catalog.error);
        return;
      }
      if (catalog.status !== 'ready') return;
      const found = catalog.scenarios.find((scenario) => scenario.id === scenarioId);
      if (!found) {
        setNotice(
          labError('not_found', `There is no example called "${scenarioId}".`, {
            hint: 'Pick one from the Examples menu, or browse them in Scenarios.',
          }),
        );
        return;
      }
      const current = getPlayground();
      if (current.loaded?.id === found.id && !current.dirty) return;
      announce(loadScenario(found));
    });
  }, [client, scenarioId, setNotice, announce]);
}
