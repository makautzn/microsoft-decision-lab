import { describe, expect, it } from 'vitest';
import type { KeyValueStorage } from '../../web/src/prefs';
import {
  PROGRESS_KEY,
  loadProgress,
  progressLabel,
  resetProgress,
  saveProgress,
  toggleDone,
} from '../../web/src/tabs/guide/progress';

const IDS = ['connect', 'score-one-order', 'change-criteria', 'ship-it'] as const;

const memoryStorage = (): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
};

const storageHolding = (raw: string): KeyValueStorage => ({
  getItem: () => raw,
  setItem: () => undefined,
});

/** Stands in for a browser that blocks storage: private mode, a policy or a full quota. */
const blockedStorage: KeyValueStorage = {
  getItem: () => {
    throw new Error('storage is blocked');
  },
  setItem: () => {
    throw new Error('quota exceeded');
  },
};

describe('progress key', () => {
  it('is versioned, so a later layout can start from a clean slate', () => {
    expect(PROGRESS_KEY).toBe('decision-lab.guide.v1');
  });
});

describe('loadProgress', () => {
  it('returns nothing when storage is unavailable', () => {
    expect(loadProgress(undefined, IDS)).toEqual([]);
    expect(loadProgress(blockedStorage, IDS)).toEqual([]);
  });

  it('returns nothing when nothing was saved', () => {
    expect(loadProgress(memoryStorage(), IDS)).toEqual([]);
  });

  it('returns nothing for corrupt JSON', () => {
    for (const raw of ['{not json', '', '{"done":["connect"', 'undefined']) {
      expect(loadProgress(storageHolding(raw), IDS)).toEqual([]);
    }
  });

  it('returns nothing when the stored value has the wrong shape', () => {
    for (const raw of [
      'null',
      '42',
      '"connect"',
      '[]',
      '["connect"]',
      '{}',
      '{"done":"connect"}',
      '{"done":{"connect":true}}',
    ]) {
      expect(loadProgress(storageHolding(raw), IDS)).toEqual([]);
    }
  });

  it('drops ids it does not know, including values that are not ids', () => {
    const raw = JSON.stringify({
      done: ['removed-exercise', 7, null, { id: 'connect' }, 'connect'],
    });
    expect(loadProgress(storageHolding(raw), IDS)).toEqual(['connect']);
  });

  it('returns each known id once, in the order of the lab', () => {
    const raw = JSON.stringify({ done: ['ship-it', 'connect', 'ship-it', 'change-criteria'] });
    expect(loadProgress(storageHolding(raw), IDS)).toEqual([
      'connect',
      'change-criteria',
      'ship-it',
    ]);
  });

  it('reads back what saveProgress stored', () => {
    const storage = memoryStorage();
    saveProgress(storage, ['score-one-order', 'connect']);
    expect(loadProgress(storage, IDS)).toEqual(['connect', 'score-one-order']);
  });
});

describe('saveProgress', () => {
  it('stores the done ids under the versioned key and nothing else', () => {
    const storage = memoryStorage();
    expect(saveProgress(storage, ['connect'])).toBe(true);
    expect([...storage.data.keys()]).toEqual(['decision-lab.guide.v1']);
    expect(JSON.parse(storage.data.get(PROGRESS_KEY) ?? 'null')).toEqual({ done: ['connect'] });
  });

  it('says so when the value could not be stored, and does not throw', () => {
    expect(saveProgress(undefined, ['connect'])).toBe(false);
    expect(saveProgress(blockedStorage, ['connect'])).toBe(false);
  });
});

describe('resetProgress', () => {
  it('clears what was saved', () => {
    const storage = memoryStorage();
    saveProgress(storage, ['connect', 'ship-it']);
    expect(resetProgress(storage)).toBe(true);
    expect(loadProgress(storage, IDS)).toEqual([]);
  });

  it('does not throw when storage is unavailable', () => {
    expect(resetProgress(undefined)).toBe(false);
    expect(resetProgress(blockedStorage)).toBe(false);
  });
});

describe('toggleDone', () => {
  it('adds an id and keeps the order of the lab', () => {
    expect(toggleDone(['ship-it'], 'connect', true, IDS)).toEqual(['connect', 'ship-it']);
  });

  it('removes an id', () => {
    expect(toggleDone(['connect', 'ship-it'], 'connect', false, IDS)).toEqual(['ship-it']);
  });

  it('does not count an exercise twice', () => {
    expect(toggleDone(['connect'], 'connect', true, IDS)).toEqual(['connect']);
  });

  it('ignores an id the lab does not have', () => {
    expect(toggleDone(['connect'], 'removed-exercise', true, IDS)).toEqual(['connect']);
    expect(toggleDone(['removed-exercise'], 'connect', true, IDS)).toEqual(['connect']);
  });

  it('does not change the list it was given', () => {
    const done = ['connect'];
    toggleDone(done, 'ship-it', true, IDS);
    expect(done).toEqual(['connect']);
  });
});

describe('progressLabel', () => {
  it('writes the count in words', () => {
    expect(progressLabel(3, 11)).toBe('3 of 11 done');
    expect(progressLabel(0, 12)).toBe('0 of 12 done');
    expect(progressLabel(12, 12)).toBe('12 of 12 done');
  });
});
