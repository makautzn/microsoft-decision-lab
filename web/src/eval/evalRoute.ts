import type { LabError } from '@shared/index';
import type { LabClient } from '../api/client';
import type { Route } from '../nav';
import { getEvalState, openDataset, openScenario, type OpenResult } from './evalStore';

/** The route whose link was last acted on. It lives outside React so that the second effect pass of StrictMode finds it. */
let appliedRoute: Route | null = null;

/** Forgets which route was acted on, so a test can open the same link again. */
export function resetEvalRoute(): void {
  appliedRoute = null;
}

export interface EvalRouteHost {
  client: Pick<LabClient, 'scenarios' | 'dataset'>;
  announce(message: string): void;
  /** Shows a problem above the page until it is dismissed. */
  setNotice(error: LabError): void;
}

/**
 * Opens what `#/evaluate?scenario=<id>` or `#/evaluate?dataset=<id>` names. A scenario fills the whole form from
 * its evaluation task. A dataset opens with the questions left empty, to be written by the person.
 *
 * A link is acted on once per route. What is already open is left alone, so coming back through the same link
 * keeps the edits and the runs of the form. There is deliberately no "cancelled" flag: StrictMode runs the
 * effect, cleans up and runs it again, and a flag set by the first cleanup would drop the only load started.
 *
 * Resolves when the form has changed or the problem has been shown.
 */
export async function applyEvalRoute(route: Route, host: EvalRouteHost): Promise<void> {
  if (route.tab !== 'evaluate' || appliedRoute === route) return;
  appliedRoute = route;
  const scenarioId = route.params.get('scenario');
  const datasetId = route.params.get('dataset');
  const open = getEvalState();
  let opening: Promise<OpenResult>;
  if (scenarioId) {
    if (open.loadedScenario?.id === scenarioId) return;
    opening = openScenario(host.client, scenarioId);
  } else if (datasetId) {
    const alreadyOpen =
      open.loadedScenario === null &&
      open.dataset?.source === 'builtin' &&
      open.dataset.manifest.id === datasetId;
    if (alreadyOpen) return;
    opening = openDataset(host.client, datasetId, { fresh: true });
  } else {
    return;
  }

  const result = await opening;
  if (!result.ok) {
    // A load that a later choice replaced says nothing worth showing.
    if (result.error.code !== 'cancelled') host.setNotice(result.error);
    return;
  }
  const loaded = getEvalState();
  if (loaded.loadedScenario) host.announce(`Loaded the example “${loaded.loadedScenario.title}”.`);
  else if (loaded.dataset) host.announce(`Loaded the dataset “${loaded.dataset.manifest.title}”.`);
}
