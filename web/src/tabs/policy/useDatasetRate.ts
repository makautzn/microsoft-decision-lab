import { useEffect, useState } from 'react';
import { fetchDatasetCatalog } from '../../eval/ingest';
import { useSession } from '../../shell/SessionContext';
import { rememberDatasetRates, usePolicyStore } from './policyStore';

export type RateSource =
  { status: 'loading' } | { status: 'failed' } | { status: 'ready'; rate: number | null };

/**
 * The fraud share the dataset suggests for production. The catalog is fetched once, and the share of every
 * dataset in it is remembered. A dataset that is not in the catalog (an uploaded one) has no suggestion.
 */
export function useDatasetRate(datasetId: string): RateSource {
  const { client } = useSession();
  const { datasetRates } = usePolicyStore();
  const known = datasetRates.has(datasetId);
  const [failedFor, setFailedFor] = useState<string | null>(null);

  useEffect(() => {
    if (known) return undefined;
    const controller = new AbortController();
    void fetchDatasetCatalog(client, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (!result.ok) {
        setFailedFor(datasetId);
        return;
      }
      const entries: Array<readonly [string, number | null | undefined]> =
        result.value.datasets.map((manifest) => [manifest.id, manifest.suggestedBaseRate] as const);
      if (!result.value.datasets.some((manifest) => manifest.id === datasetId))
        entries.push([datasetId, null]);
      rememberDatasetRates(entries);
    });
    return () => controller.abort();
  }, [client, datasetId, known]);

  if (known) return { status: 'ready', rate: datasetRates.get(datasetId) ?? null };
  return failedFor === datasetId ? { status: 'failed' } : { status: 'loading' };
}
