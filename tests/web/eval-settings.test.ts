import { describe, expect, it } from 'vitest';
import { DEFAULT_EVAL_SEED, defaultRunConfig, type DatasetRecord } from '../../shared/index';
import {
  defaultSettings,
  plannedRowCount,
  resolveSettings,
  type SettingsText,
} from '../../web/src/eval/runSettings';
import { cellText, isListValue, valueCounts } from '../../web/src/eval/datasetStats';

const text = (overrides: Partial<SettingsText> = {}): SettingsText => ({
  ...defaultSettings(240),
  ...overrides,
});

describe('the default run settings', () => {
  it.each([1, 50, 100, 101, 240, 20_000])(
    'read back as defaultRunConfig for %i records',
    (rowCount) => {
      const resolved = resolveSettings(defaultSettings(rowCount), rowCount, 8);
      expect(resolved.config).toEqual(defaultRunConfig(rowCount));
      expect(resolved.issues).toEqual({});
      expect(resolved.notes).toEqual({});
      expect(resolved.budgetUsd).toBeNull();
    },
  );

  it('start with a sample of 100 only when there are more than 100 records', () => {
    expect(defaultSettings(100)).toEqual({
      sampleSize: '',
      seed: String(DEFAULT_EVAL_SEED),
      concurrency: '4',
      requestsPerMinute: '',
      budgetUsd: '',
    });
    expect(defaultSettings(101).sampleSize).toBe('100');
  });

  it('are lowered, not changed, by a server that allows fewer requests at once', () => {
    const resolved = resolveSettings(defaultSettings(240), 240, 2);
    expect(resolved.config.concurrency).toBe(2);
    expect(resolved.issues).toEqual({});
  });
});

describe('the sample size', () => {
  it('runs every record when blank', () => {
    const resolved = resolveSettings(text({ sampleSize: '  ' }), 240, 8);
    expect(resolved.config.sampleSize).toBeNull();
    expect(resolved.notes.sampleSize).toBeUndefined();
  });

  it('reads a number, with commas that group thousands', () => {
    expect(resolveSettings(text({ sampleSize: '25' }), 240, 8).config.sampleSize).toBe(25);
    expect(resolveSettings(text({ sampleSize: '1,000' }), 5000, 8).config.sampleSize).toBe(1000);
  });

  it('means every record when it is not smaller than the dataset, and says so', () => {
    for (const typed of ['240', '500']) {
      const resolved = resolveSettings(text({ sampleSize: typed }), 240, 8);
      expect(resolved.config.sampleSize).toBeNull();
      expect(resolved.notes.sampleSize).toBe('The dataset has 240 records, so every record runs.');
    }
    expect(resolveSettings(text({ sampleSize: '2' }), 1, 8).notes.sampleSize).toBe(
      'The dataset has 1 record, so every record runs.',
    );
  });

  it.each(['0', '-5', '1.5', 'many', '1e3'])('is a problem when it is "%s"', (typed) => {
    const resolved = resolveSettings(text({ sampleSize: typed }), 240, 8);
    expect(resolved.issues.sampleSize).toMatch(/whole number of records/);
    expect(resolved.config.sampleSize).toBe(100);
  });
});

describe('the seed', () => {
  it('is 1 when blank, and any whole number from 0 up otherwise', () => {
    expect(resolveSettings(text({ seed: '' }), 240, 8).config.seed).toBe(1);
    expect(resolveSettings(text({ seed: '0' }), 240, 8).config.seed).toBe(0);
    expect(resolveSettings(text({ seed: '42' }), 240, 8).config.seed).toBe(42);
  });

  it.each(['-1', '1.5', 'abc'])('is a problem when it is "%s"', (typed) => {
    const resolved = resolveSettings(text({ seed: typed }), 240, 8);
    expect(resolved.issues.seed).toMatch(/whole number/);
    expect(resolved.config.seed).toBe(1);
  });
});

describe('the number of requests at once', () => {
  it('is the typed number up to what the server allows', () => {
    expect(resolveSettings(text({ concurrency: '6' }), 240, 8).config.concurrency).toBe(6);
    expect(resolveSettings(text({ concurrency: '8' }), 240, 8).notes.concurrency).toBeUndefined();
  });

  it('is lowered to the limit of the server, and says so', () => {
    const resolved = resolveSettings(text({ concurrency: '32' }), 240, 8);
    expect(resolved.config.concurrency).toBe(8);
    expect(resolved.notes.concurrency).toBe('The server allows 8 at a time, so 8 will be used.');
    expect(resolved.issues.concurrency).toBeUndefined();
  });

  it('never goes beyond 64, whatever the server says', () => {
    expect(resolveSettings(text({ concurrency: '100' }), 240, 500).config.concurrency).toBe(64);
  });

  it('falls back to the default when blank', () => {
    expect(resolveSettings(text({ concurrency: '' }), 240, 8).config.concurrency).toBe(4);
    expect(resolveSettings(text({ concurrency: '' }), 240, 1).config.concurrency).toBe(1);
  });

  it.each(['0', '-2', '2.5', 'x'])('is a problem when it is "%s", and names the range', (typed) => {
    const resolved = resolveSettings(text({ concurrency: typed }), 240, 8);
    expect(resolved.issues.concurrency).toBe('Enter a whole number from 1 to 8.');
    expect(resolved.config.concurrency).toBe(4);
  });
});

describe('the requests-per-minute limit', () => {
  it('is none when blank, and a whole number otherwise', () => {
    expect(
      resolveSettings(text({ requestsPerMinute: '' }), 240, 8).config.requestsPerMinute,
    ).toBeNull();
    expect(
      resolveSettings(text({ requestsPerMinute: '30' }), 240, 8).config.requestsPerMinute,
    ).toBe(30);
    expect(
      resolveSettings(text({ requestsPerMinute: '1,200' }), 240, 8).config.requestsPerMinute,
    ).toBe(1200);
  });

  it.each(['0', '-1', '2.5', 'fast'])('is a problem when it is "%s"', (typed) => {
    const resolved = resolveSettings(text({ requestsPerMinute: typed }), 240, 8);
    expect(resolved.issues.requestsPerMinute).toMatch(/requests per minute/);
    expect(resolved.config.requestsPerMinute).toBeNull();
  });
});

describe('the budget', () => {
  it('is none when blank, with nothing to say', () => {
    const resolved = resolveSettings(text({ budgetUsd: '' }), 240, 8);
    expect(resolved.budgetUsd).toBeNull();
    expect(resolved.issues.budgetUsd).toBeUndefined();
    expect(resolved.notes.budgetUsd).toBeUndefined();
  });

  it('reads dollars, with or without the sign, and warns that a run can overshoot it', () => {
    const resolved = resolveSettings(text({ budgetUsd: '0.5' }), 240, 8);
    expect(resolved.budgetUsd).toBe(0.5);
    expect(resolved.notes.budgetUsd).toContain('$0.50');
    expect(resolved.notes.budgetUsd).toMatch(/slightly higher/);
    expect(resolveSettings(text({ budgetUsd: '$2' }), 240, 8).budgetUsd).toBe(2);
  });

  it.each(['0', '-1', 'cheap', '$'])('is a problem when it is "%s"', (typed) => {
    const resolved = resolveSettings(text({ budgetUsd: typed }), 240, 8);
    expect(resolved.budgetUsd).toBeNull();
    expect(resolved.issues.budgetUsd).toMatch(/above zero/);
  });
});

describe('several problems at once', () => {
  it('are all reported, and the config still holds usable values', () => {
    const resolved = resolveSettings(
      { sampleSize: '0', seed: 'x', concurrency: '0', requestsPerMinute: '0', budgetUsd: '0' },
      240,
      8,
    );
    expect(Object.keys(resolved.issues).sort()).toEqual([
      'budgetUsd',
      'concurrency',
      'requestsPerMinute',
      'sampleSize',
      'seed',
    ]);
    expect(resolved.config).toEqual(defaultRunConfig(240));
  });

  it('do not stop the other fields from being read', () => {
    const resolved = resolveSettings(
      text({ sampleSize: '0', concurrency: '3', seed: '9' }),
      240,
      8,
    );
    expect(Object.keys(resolved.issues)).toEqual(['sampleSize']);
    expect(resolved.config).toMatchObject({ concurrency: 3, seed: 9 });
  });
});

describe('plannedRowCount', () => {
  it('is the sample, or every record when there is no sample', () => {
    expect(plannedRowCount({ sampleSize: null }, 240)).toBe(240);
    expect(plannedRowCount({ sampleSize: 100 }, 240)).toBe(100);
    expect(plannedRowCount({ sampleSize: 500 }, 240)).toBe(240);
    expect(plannedRowCount({ sampleSize: 5 }, 0)).toBe(0);
  });
});

describe('valueCounts', () => {
  const records: DatasetRecord[] = [
    { id: 'a', is_fraud: true, kind: 'wire', flags: ['x', 'y', 'x'] },
    { id: 'b', is_fraud: false, kind: 'wire', flags: ['y'] },
    { id: 'c', is_fraud: false, kind: 'card', flags: [] },
    { id: 'd', is_fraud: false, kind: 'card', flags: ['z'] },
    { id: 'e', is_fraud: false, kind: '', flags: ['y'] },
    { id: 'f', is_fraud: false },
  ];

  it('counts each value with its share of every record', () => {
    expect(valueCounts(records, 'is_fraud')).toEqual({
      rows: [
        { value: 'false', count: 5, share: 5 / 6 },
        { value: 'true', count: 1, share: 1 / 6 },
      ],
      hidden: 0,
      empty: 0,
      total: 6,
    });
  });

  it('puts equal counts in alphabetical order, and blank or missing values apart', () => {
    const counts = valueCounts(records, 'kind');
    expect(counts.rows.map((row) => [row.value, row.count])).toEqual([
      ['card', 2],
      ['wire', 2],
    ]);
    expect(counts.empty).toBe(2);
    expect(counts.total).toBe(6);
  });

  it('counts a list column by its items, once per record', () => {
    const counts = valueCounts(records, 'flags');
    expect(counts.rows.map((row) => [row.value, row.count])).toEqual([
      ['y', 3],
      ['x', 1],
      ['z', 1],
    ]);
    expect(counts.empty).toBe(2);
  });

  it('lists only the most common values and says how many are left out', () => {
    const many = Array.from({ length: 12 }, (_, index) => ({
      id: String(index),
      kind: `k${String(index).padStart(2, '0')}`,
    }));
    const counts = valueCounts(many, 'kind', 5);
    expect(counts.rows).toHaveLength(5);
    expect(counts.hidden).toBe(7);
    expect(valueCounts(many, 'kind').rows).toHaveLength(8);
    expect(valueCounts(many, 'kind', 20).hidden).toBe(0);
  });

  it('copes with no records and with a column nobody has', () => {
    expect(valueCounts([], 'kind')).toEqual({ rows: [], hidden: 0, empty: 0, total: 0 });
    expect(valueCounts(records, 'nope')).toEqual({ rows: [], hidden: 0, empty: 6, total: 6 });
  });
});

describe('cellText', () => {
  it('reads a value the way the model reads it in a template', () => {
    expect(cellText(undefined)).toBe('n/a');
    expect(cellText(null)).toBe('n/a');
    expect(cellText(true)).toBe('true');
    expect(cellText(12.5)).toBe('12.5');
    expect(cellText([])).toBe('none');
    expect(cellText(['a', 'b'])).toBe('a, b');
  });

  it('shortens long text with an ellipsis, and keeps short text whole', () => {
    expect(cellText('short')).toBe('short');
    const long = 'x'.repeat(100);
    const shortened = cellText(long, 20);
    expect(shortened).toHaveLength(20);
    expect(shortened.endsWith('…')).toBe(true);
    expect(cellText('x'.repeat(60))).toHaveLength(60);
    expect(cellText('x'.repeat(61))).toHaveLength(60);
  });
});

describe('isListValue', () => {
  it('is true for lists only', () => {
    expect(isListValue(['a'])).toBe(true);
    expect(isListValue([])).toBe(true);
    expect(isListValue('a')).toBe(false);
    expect(isListValue(null)).toBe(false);
    expect(isListValue(undefined)).toBe(false);
    expect(isListValue(3)).toBe(false);
  });
});
