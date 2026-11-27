import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PIPELINE_STORAGE_KEY,
  browserStorage,
  emptyStored,
  loadPipeline,
  parseStored,
  savePipeline,
  type PipelineStored,
  type StorageLike,
} from '../../web/src/tabs/pipeline/persistence';
import {
  defaultChain,
  moveStage,
  patchStageRule,
  setStageEnabled,
  setStageSettles,
} from '../../web/src/tabs/pipeline/chain';
import { presetById } from '../../web/src/tabs/pipeline/presets';

function memoryStorage(
  initial: Record<string, string> = {},
): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const gate = presetById('fraud-gate');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('pipeline storage', () => {
  it('uses the versioned key', () => {
    expect(PIPELINE_STORAGE_KEY).toBe('decision-lab.pipeline.v1');
  });

  it('gives the empty state for storage that has nothing, or none at all', () => {
    expect(loadPipeline(memoryStorage())).toEqual(emptyStored());
    expect(loadPipeline(null)).toEqual(emptyStored());
    expect(loadPipeline(undefined)).toEqual(emptyStored());
  });

  it('keeps the chain of each preset, the settings and the prices across a save and a load', () => {
    const edited = patchStageRule(
      setStageSettles(
        setStageEnabled(moveStage(defaultChain(gate), 'guard', -1), 'route', false),
        'prioritize',
        true,
      ),
      'guard',
      { threshold: 0.45, direction: 'atMost' },
    );
    const stored: PipelineStored = {
      version: 1,
      chains: {
        'fraud-gate': edited,
        'fraud-gate-llm': defaultChain(presetById('fraud-gate-llm')),
      },
      settings: { sampleSize: '50', seed: '7', budgetUsd: '' },
      prices: { input: '2.5', output: '10' },
    };
    const storage = memoryStorage();
    savePipeline(storage, stored);
    expect(storage.data.has(PIPELINE_STORAGE_KEY)).toBe(true);
    expect(loadPipeline(storage)).toEqual(stored);
  });

  it('keeps a setting the person cleared, which is not the same as one they never changed', () => {
    const storage = memoryStorage();
    savePipeline(storage, { ...emptyStored(), settings: { sampleSize: '' } });
    expect(loadPipeline(storage).settings).toEqual({ sampleSize: '' });
    expect(loadPipeline(storage).settings.seed).toBeUndefined();
  });

  it('survives text that is not JSON, or JSON that is not an object', () => {
    for (const raw of ['{not json', '', '[]', '42', 'null', '"text"', 'true']) {
      expect(parseStored(raw)).toEqual(emptyStored());
      expect(loadPipeline(memoryStorage({ [PIPELINE_STORAGE_KEY]: raw }))).toEqual(emptyStored());
    }
    expect(parseStored(null)).toEqual(emptyStored());
    expect(parseStored(undefined)).toEqual(emptyStored());
  });

  it('leaves alone data that a newer version of the tab wrote', () => {
    const raw = JSON.stringify({
      version: 2,
      chains: { 'fraud-gate': { stages: [], llmSummary: true } },
      settings: { seed: '3' },
    });
    expect(parseStored(raw)).toEqual(emptyStored());
  });

  it('repairs a chain written by an older version: unknown or repeated stages, missing stages and bad rules', () => {
    const raw = JSON.stringify({
      version: 1,
      chains: {
        'fraud-gate': {
          stages: [
            {
              kind: 'guard',
              enabled: false,
              rule: { direction: 'below', threshold: 7, outcome: '  Cleared   by   check  ' },
            },
            { kind: 'review', enabled: true, rule: null },
            { kind: 'guard', enabled: true, rule: null },
            {
              kind: 'route',
              enabled: 'yes',
              rule: { option: '', direction: 'sideways', threshold: 'high', outcome: 12 },
            },
            'junk',
            null,
          ],
          llmSummary: 'maybe',
        },
        'not-a-preset': { stages: [] },
      },
    });
    const stored = parseStored(raw);
    expect(Object.keys(stored.chains)).toEqual(['fraud-gate']);
    const chain = stored.chains['fraud-gate'];
    expect(chain?.stages.map((stage) => stage.kind)).toEqual(['guard', 'route', 'prioritize']);
    expect(chain?.llmSummary).toBe(false);
    expect(chain?.stages[0]).toEqual({
      kind: 'guard',
      enabled: false,
      rule: { direction: 'below', threshold: 1, outcome: 'Cleared by check' },
    });
    expect(chain?.stages[1]).toEqual({
      kind: 'route',
      enabled: true,
      rule: { option: 'approve', direction: 'atLeast', threshold: 0.7, outcome: 'Released' },
    });
    expect(chain?.stages[2]).toEqual({ kind: 'prioritize', enabled: true, rule: null });
  });

  it('keeps a Prioritize stage that settles, within the levels it can read', () => {
    const raw = JSON.stringify({
      version: 1,
      chains: {
        'fraud-gate': {
          stages: [
            {
              kind: 'prioritize',
              enabled: true,
              rule: { direction: 'atMost', threshold: 2.5, outcome: 'Routine' },
            },
          ],
          llmSummary: true,
        },
      },
    });
    const chain = parseStored(raw).chains['fraud-gate'];
    expect(chain?.stages[0]).toEqual({
      kind: 'prioritize',
      enabled: true,
      rule: { direction: 'atMost', threshold: 2.5, outcome: 'Routine' },
    });
    expect(chain?.llmSummary).toBe(true);
  });

  it('keeps only short text for the settings and the prices', () => {
    const raw = JSON.stringify({
      version: 1,
      settings: {
        sampleSize: 100,
        seed: '1',
        concurrency: 'x'.repeat(21),
        requestsPerMinute: '',
        budgetUsd: '0.5',
        extra: '1',
      },
      prices: { input: '1.5', output: 9 },
    });
    const stored = parseStored(raw);
    expect(stored.settings).toEqual({ seed: '1', requestsPerMinute: '', budgetUsd: '0.5' });
    expect(stored.prices).toEqual({ input: '1.5', output: '' });
  });

  it('does not throw when the storage does', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(loadPipeline(broken)).toEqual(emptyStored());
    expect(() => savePipeline(broken, emptyStored())).not.toThrow();
    expect(() => savePipeline(null, emptyStored())).not.toThrow();
  });

  it('finds the browser storage, and none where access is blocked', () => {
    const storage = memoryStorage();
    vi.stubGlobal('window', { localStorage: storage });
    expect(browserStorage()).toBe(storage);

    vi.stubGlobal('window', {
      get localStorage(): StorageLike {
        throw new Error('blocked');
      },
    });
    expect(browserStorage()).toBeNull();
  });
});
