import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { EvalTask, LabError, Scenario } from '@shared/index';
import { fetchDataset, type LoadedDataset } from '../../eval/ingest';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { loadScenarioCatalog, usePlayground } from '../playground/playgroundStore';
import { resolveLinkedScenario } from './linked';
import { chooseRows, type ChosenRows } from './rows';
import { useHybridSettings } from './useHybridSettings';

/** The example the tab starts on: orders screened before they ship, then a chat model for the unclear ones. */
export const DEFAULT_SCENARIO_ID = 'f10-gate-then-llm-summary';

/** An example that has orders with known answers, so both models can be compared on it. */
export type EvaluableScenario = Scenario & { evaluation: EvalTask };

export type ScenarioList =
  | { status: 'loading' }
  | { status: 'ready'; scenarios: readonly EvaluableScenario[] }
  | { status: 'failed'; error: LabError };

export type OrdersState =
  | { status: 'waiting' }
  | { status: 'loading' }
  | { status: 'ready'; dataset: LoadedDataset }
  | { status: 'failed'; error: LabError };

export interface HybridSource {
  list: ScenarioList;
  scenario: EvaluableScenario | null;
  select(id: string): void;
  orders: OrdersState;
  /** Asks the server for the orders again after a failure. */
  retry(): void;
  /** The orders both models answer; null until the orders have loaded. */
  chosen: ChosenRows | null;
}

const hasEvaluation = (scenario: Scenario): scenario is EvaluableScenario =>
  scenario.evaluation !== undefined;

// The choice outlives the page, because the page is left and entered again as the tabs change.
let chosenId: string | null = null;
const chosenListeners = new Set<() => void>();

function setChosenId(id: string): void {
  if (id === chosenId) return;
  chosenId = id;
  for (const listener of [...chosenListeners]) listener();
}

function subscribeChosen(listener: () => void): () => void {
  chosenListeners.add(listener);
  return () => {
    chosenListeners.delete(listener);
  };
}

const getChosenId = (): string | null => chosenId;

/** Datasets of the server do not change while the page is open, so a second visit does not ask again. */
const loadedDatasets = new Map<string, LoadedDataset>();

type Fetched = {
  id: string;
  result: { ok: true; dataset: LoadedDataset } | { ok: false; error: LabError };
};

/**
 * Which example is compared, its orders, and the part of them both models answer. The example comes from
 * `#/hybrid?scenario=<id>` when the link names one, else from the picker, else it is the default example.
 * The link is only an entry point: changing the picker afterwards does not rewrite it.
 */
export function useHybridSource(): HybridSource {
  const { client } = useSession();
  const { route, setNotice } = useShell();
  const { settings } = useHybridSettings();
  const catalog = usePlayground().scenarios;
  const picked = useSyncExternalStore(subscribeChosen, getChosenId, getChosenId);
  const linked = route.tab === 'hybrid' ? route.params.get('scenario') : null;

  useEffect(() => {
    if (catalog.status === 'idle') void loadScenarioCatalog(client);
  }, [catalog.status, client]);

  useEffect(() => {
    if (!linked) return;
    void loadScenarioCatalog(client).then((loaded) => {
      if (loaded.status === 'failed') {
        setNotice(loaded.error);
        return;
      }
      if (loaded.status !== 'ready') return;
      const choice = resolveLinkedScenario(loaded.scenarios, linked);
      if (choice.kind === 'refuse') setNotice(choice.error);
      else setChosenId(choice.id);
    });
  }, [client, linked, setNotice]);

  const list = useMemo<ScenarioList>(() => {
    if (catalog.status === 'ready')
      return { status: 'ready', scenarios: catalog.scenarios.filter(hasEvaluation) };
    if (catalog.status === 'failed') return { status: 'failed', error: catalog.error };
    return { status: 'loading' };
  }, [catalog]);

  const scenario = useMemo<EvaluableScenario | null>(() => {
    if (list.status !== 'ready') return null;
    const byId = (id: string | null): EvaluableScenario | undefined =>
      id === null ? undefined : list.scenarios.find((candidate) => candidate.id === id);
    return byId(picked) ?? byId(DEFAULT_SCENARIO_ID) ?? list.scenarios[0] ?? null;
  }, [list, picked]);

  const datasetId = scenario?.evaluation.datasetId ?? null;
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (datasetId === null || loadedDatasets.has(datasetId)) return;
    const own = new AbortController();
    void fetchDataset(client, datasetId, own.signal).then((result) => {
      if (own.signal.aborted) return;
      if (result.ok) loadedDatasets.set(datasetId, result.value);
      setFetched({
        id: datasetId,
        result: result.ok
          ? { ok: true, dataset: result.value }
          : { ok: false, error: result.error },
      });
    });
    return () => own.abort();
  }, [client, datasetId, attempt]);

  const retry = useCallback(() => {
    setFetched(null);
    setAttempt((count) => count + 1);
  }, []);

  const known = datasetId === null ? undefined : loadedDatasets.get(datasetId);
  const orders = useMemo<OrdersState>(() => {
    if (datasetId === null) return { status: 'waiting' };
    if (known) return { status: 'ready', dataset: known };
    if (fetched?.id !== datasetId) return { status: 'loading' };
    return fetched.result.ok
      ? { status: 'ready', dataset: fetched.result.dataset }
      : { status: 'failed', error: fetched.result.error };
  }, [datasetId, known, fetched]);

  const dataset = orders.status === 'ready' ? orders.dataset : null;
  const chosen = useMemo(
    () =>
      scenario && dataset
        ? chooseRows(scenario.evaluation, dataset.records, settings.rowCount)
        : null,
    [scenario, dataset, settings.rowCount],
  );

  return { list, scenario, select: setChosenId, orders, retry, chosen };
}
