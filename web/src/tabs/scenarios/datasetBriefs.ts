import type { DatasetManifest } from '@shared/index';
import type { Result } from '../../api/client';

export interface DatasetBrief {
  id: string;
  title: string;
  recordCount: number;
}

export type DatasetBriefs = ReadonlyMap<string, DatasetBrief>;

/** The part of the lab client this module needs, so a test can stand in for it. */
export interface DatasetSource {
  datasets(): Promise<
    Result<{ datasets: readonly Pick<DatasetManifest, 'id' | 'title' | 'recordCount'>[] }>
  >;
}

export function indexDatasets(
  manifests: readonly Pick<DatasetManifest, 'id' | 'title' | 'recordCount'>[],
): DatasetBriefs {
  return new Map(
    manifests.map((manifest): [string, DatasetBrief] => [
      manifest.id,
      { id: manifest.id, title: manifest.title, recordCount: manifest.recordCount },
    ]),
  );
}

// The titles only decorate a link, so they are fetched once per client and a failure just leaves the ids showing.
const resolved = new WeakMap<DatasetSource, DatasetBriefs>();
const pending = new WeakMap<DatasetSource, Promise<DatasetBriefs | null>>();

/** What an earlier load found, without waiting, so a revisit does not flicker. */
export function peekDatasetBriefs(source: DatasetSource): DatasetBriefs | null {
  return resolved.get(source) ?? null;
}

async function fetchBriefs(source: DatasetSource): Promise<DatasetBriefs | null> {
  try {
    const result = await source.datasets();
    if (!result.ok) return null;
    const briefs = indexDatasets(result.value.datasets);
    resolved.set(source, briefs);
    return briefs;
  } catch {
    return null;
  }
}

/** Resolves to null when the datasets cannot be listed; a later call tries again. Never rejects. */
export function loadDatasetBriefs(source: DatasetSource): Promise<DatasetBriefs | null> {
  const known = resolved.get(source);
  if (known) return Promise.resolve(known);
  const inFlight = pending.get(source);
  if (inFlight) return inFlight;
  const request = fetchBriefs(source).finally(() => pending.delete(source));
  pending.set(source, request);
  return request;
}
