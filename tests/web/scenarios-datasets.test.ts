import { describe, expect, it } from 'vitest';
import {
  indexDatasets,
  loadDatasetBriefs,
  peekDatasetBriefs,
  type DatasetSource,
} from '../../web/src/tabs/scenarios/datasetBriefs';

type Listing = Awaited<ReturnType<DatasetSource['datasets']>>;

const MANIFESTS = [
  { id: 'damage-claims', title: 'Damage claims', recordCount: 800 },
  { id: 'address-change-requests', title: 'Address change requests', recordCount: 640 },
];

const LISTED: Listing = { ok: true, value: { datasets: MANIFESTS } };
const UNREACHABLE: Listing = {
  ok: false,
  error: { code: 'network', message: 'The lab server is not reachable.' },
};

/** A source that answers with each reply in turn and repeats the last one; an Error is thrown instead of returned. */
function stubSource(...replies: Array<Listing | Error>): DatasetSource & { calls: number } {
  const source = {
    calls: 0,
    datasets(): Promise<Listing> {
      const reply = replies[Math.min(source.calls, replies.length - 1)] ?? UNREACHABLE;
      source.calls += 1;
      return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
    },
  };
  return source;
}

describe('indexDatasets', () => {
  it('finds a dataset by id and keeps its title and size', () => {
    const briefs = indexDatasets(MANIFESTS);
    expect(briefs.size).toBe(2);
    expect(briefs.get('damage-claims')).toEqual({
      id: 'damage-claims',
      title: 'Damage claims',
      recordCount: 800,
    });
    expect(briefs.get('missing')).toBeUndefined();
  });
});

describe('loadDatasetBriefs', () => {
  it('resolves the dataset briefs and remembers them for the next visit', async () => {
    const source = stubSource(LISTED);
    expect(peekDatasetBriefs(source)).toBeNull();
    const briefs = await loadDatasetBriefs(source);
    expect(briefs?.get('address-change-requests')?.recordCount).toBe(640);
    expect(peekDatasetBriefs(source)).toBe(briefs);
    expect(await loadDatasetBriefs(source)).toBe(briefs);
    expect(source.calls).toBe(1);
  });

  it('shares one request between callers that ask at the same time', async () => {
    const source = stubSource(LISTED);
    const [first, second] = await Promise.all([
      loadDatasetBriefs(source),
      loadDatasetBriefs(source),
    ]);
    expect(first).toBe(second);
    expect(source.calls).toBe(1);
  });

  it('resolves null when the lab cannot list its datasets, then tries again on the next call', async () => {
    const source = stubSource(UNREACHABLE, LISTED);
    expect(await loadDatasetBriefs(source)).toBeNull();
    expect(peekDatasetBriefs(source)).toBeNull();
    expect((await loadDatasetBriefs(source))?.size).toBe(2);
    expect(source.calls).toBe(2);
  });

  it('never rejects, even when the call throws', async () => {
    const source = stubSource(new Error('boom'));
    await expect(loadDatasetBriefs(source)).resolves.toBeNull();
  });

  it('keeps separate answers for separate sources', async () => {
    const first = stubSource(LISTED);
    const second = stubSource({ ok: true, value: { datasets: [] } });
    expect((await loadDatasetBriefs(first))?.size).toBe(2);
    expect((await loadDatasetBriefs(second))?.size).toBe(0);
  });
});
