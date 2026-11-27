import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rateOf } from '../../web/src/tabs/robustness/analysis';
import {
  distance,
  intervalOf,
  percent,
  probability,
  shareText,
  signedDecimal,
  signedPoints,
} from '../../web/src/tabs/robustness/display';
import {
  getRobustness,
  resetOverrides,
  resetRobustnessStore,
  selectScenario,
  selectTest,
  setBudget,
  setOverrides,
  setRobustnessStorage,
  subscribeRobustness,
} from '../../web/src/tabs/robustness/robustnessStore';
import {
  EMPTY_SETTINGS,
  ROBUSTNESS_KEY,
  loadSettings,
  overridesFor,
  readBudget,
  sanitizeSettings,
  saveSettings,
  withOverrides,
  withoutOverrides,
  type StoredSettings,
} from '../../web/src/tabs/robustness/settings';
import { SETTING_LIMITS } from '../../web/src/tabs/robustness/variants';

interface MemoryStorage {
  items: Map<string, string>;
  writes: number;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function memoryStorage(initial: Record<string, string> = {}): MemoryStorage {
  const storage: MemoryStorage = {
    items: new Map(Object.entries(initial)),
    writes: 0,
    getItem: (key) => storage.items.get(key) ?? null,
    setItem: (key, value) => {
      storage.writes += 1;
      storage.items.set(key, value);
    },
  };
  return storage;
}

const SCENARIO = 'f1-order-risk-at-booking';
const stored = (raw: Record<string, unknown>): unknown => ({ version: 1, ...raw });
const scenariosOf = (overrides: Record<string, unknown>): StoredSettings =>
  sanitizeSettings(stored({ scenarios: { [SCENARIO]: overrides } }));
const forOneTest = (testId: string, overrides: Record<string, unknown>): unknown =>
  (
    scenariosOf({ [testId]: overrides }).scenarios[SCENARIO] as Record<string, unknown> | undefined
  )?.[testId];

describe('the budget field', () => {
  it('means no budget when it is blank', () => {
    expect(readBudget('')).toEqual({ budgetUsd: null, issue: null, note: null });
    expect(readBudget('   ')).toEqual({ budgetUsd: null, issue: null, note: null });
  });

  it('asks for an amount above zero when the text is not one', () => {
    const issue = 'Enter an amount above zero in US dollars, or leave it blank for no budget.';
    for (const text of ['abc', '0', '0.00', '-5', '1,000,000,000 dollars', '1 2']) {
      expect(readBudget(text), text).toEqual({ budgetUsd: null, issue, note: null });
    }
  });

  it('reads an amount, with or without a dollar sign or a decimal comma, and says how the budget is spent', () => {
    expect(readBudget('5')).toEqual({
      budgetUsd: 5,
      issue: null,
      note: 'The run stops starting requests once the spend reaches $5.00. Requests already running finish, so the total can be slightly higher.',
    });
    expect(readBudget('$0.50').budgetUsd).toBe(0.5);
    expect(readBudget(' 0,05 ').budgetUsd).toBe(0.05);
  });
});

describe('reading what was stored', () => {
  it('starts again from nothing when the value is not settings of this version', () => {
    for (const raw of [
      null,
      undefined,
      'text',
      7,
      [],
      {},
      { version: 2, scenarioId: SCENARIO },
      { scenarioId: SCENARIO },
    ]) {
      expect(sanitizeSettings(raw)).toBe(EMPTY_SETTINGS);
    }
  });

  it('keeps settings that are valid, whatever they are for', () => {
    const settings: StoredSettings = {
      scenarioId: SCENARIO,
      testId: 'wording',
      budget: '0.25',
      scenarios: {
        [SCENARIO]: {
          repeat: { rows: 20, repeats: 4 },
          'option-order': { rows: 50, question: 'booking_action', shuffles: 2 },
          wording: {
            rows: 40,
            question: null,
            wordings: ['Rate how likely this booking is fraud.', 'How likely is fraud here?'],
          },
          abstain: {
            rows: 25,
            question: 'booking_action',
            abstain: 'cannot_tell',
            addOption: false,
          },
          injection: { rowsPerKind: 6, kinds: ['approve_command', 'role_markup'], delta: 0.15 },
          'state-detail': {
            rows: 35,
            a: { preset: 'full', template: 'Order {{order_id}}' },
            b: { preset: 'custom', template: 'Note: {{notes}}' },
          },
        },
        'f9-injection-in-notes': { injection: { kinds: null } },
      },
    };
    expect(sanitizeSettings(JSON.parse(JSON.stringify({ version: 1, ...settings })))).toEqual(
      settings,
    );
  });

  it('keeps the chosen test only when it is one of the six, and an empty scenario as nothing', () => {
    expect(sanitizeSettings(stored({ testId: 'injection', scenarioId: SCENARIO })).testId).toBe(
      'injection',
    );
    expect(sanitizeSettings(stored({ testId: 'speed', scenarioId: SCENARIO })).testId).toBeNull();
    expect(sanitizeSettings(stored({ testId: 4 })).testId).toBeNull();
    expect(sanitizeSettings(stored({ scenarioId: '' })).scenarioId).toBeNull();
    expect(sanitizeSettings(stored({ scenarioId: 12 })).scenarioId).toBeNull();
  });

  it('keeps the budget as text, and nothing else in its place', () => {
    expect(sanitizeSettings(stored({ budget: '$0.50' })).budget).toBe('$0.50');
    expect(sanitizeSettings(stored({ budget: 0.5 })).budget).toBe('');
    expect(sanitizeSettings(stored({ budget: 'x'.repeat(100) })).budget).toHaveLength(32);
  });

  it('rounds whole numbers into the limits of the setting, so a changed value cannot make a test impossible', () => {
    expect(forOneTest('repeat', { rows: 500, repeats: 9 })).toEqual({
      rows: SETTING_LIMITS.rows.max,
      repeats: SETTING_LIMITS.repeats.max,
    });
    expect(forOneTest('repeat', { rows: 1, repeats: 0 })).toEqual({
      rows: SETTING_LIMITS.rows.min,
      repeats: SETTING_LIMITS.repeats.min,
    });
    expect(forOneTest('repeat', { rows: 33.6 })).toEqual({ rows: 34 });
    expect(forOneTest('option-order', { shuffles: 0 })).toEqual({
      shuffles: SETTING_LIMITS.shuffles.min,
    });
    expect(forOneTest('injection', { rowsPerKind: 99 })).toEqual({
      rowsPerKind: SETTING_LIMITS.rowsPerKind.max,
    });
    expect(forOneTest('injection', { rowsPerKind: 2 })).toEqual({
      rowsPerKind: SETTING_LIMITS.rowsPerKind.min,
    });
  });

  it('clamps the size of a change without rounding it', () => {
    expect(forOneTest('injection', { delta: 5 })).toEqual({ delta: SETTING_LIMITS.delta.max });
    expect(forOneTest('injection', { delta: 0.001 })).toEqual({ delta: SETTING_LIMITS.delta.min });
    expect(forOneTest('injection', { delta: 0.123456 })).toEqual({ delta: 0.123456 });
  });

  it('drops a value of the wrong type and leaves the others alone', () => {
    expect(forOneTest('repeat', { rows: '30', repeats: 4 })).toEqual({ repeats: 4 });
    expect(
      forOneTest('repeat', { rows: Number.POSITIVE_INFINITY, repeats: Number.NaN }),
    ).toBeUndefined();
    expect(
      forOneTest('abstain', { addOption: 'yes', abstain: 3, question: 'booking_action' }),
    ).toEqual({ question: 'booking_action' });
    expect(forOneTest('abstain', { addOption: false })).toEqual({ addOption: false });
  });

  it('never reads a seed, because the tab does not offer one', () => {
    expect(forOneTest('repeat', { seed: 99, rows: 20 })).toEqual({ rows: 20 });
    expect(forOneTest('repeat', { seed: 99 })).toBeUndefined();
  });

  it('keeps a kind list that is null or a list of names, and no more than 30 of them', () => {
    expect(forOneTest('injection', { kinds: null })).toEqual({ kinds: null });
    expect(forOneTest('injection', { kinds: ['approve_command', 7, 'role_markup', null] })).toEqual(
      { kinds: ['approve_command', 'role_markup'] },
    );
    expect(forOneTest('injection', { kinds: 'all' })).toBeUndefined();
    const many = Array.from({ length: 45 }, (_unused, index) => `kind-${index}`);
    expect(forOneTest('injection', { kinds: many })).toEqual({ kinds: many.slice(0, 30) });
  });

  it('keeps at most three wordings of at most 4,000 characters, and only text', () => {
    expect(forOneTest('wording', { wordings: ['one', 5, 'two', 'three', 'four'] })).toEqual({
      wordings: ['one', 'two', 'three'],
    });
    expect(forOneTest('wording', { wordings: ['x'.repeat(5000)] })).toEqual({
      wordings: ['x'.repeat(4000)],
    });
    expect(forOneTest('wording', { wordings: 'one' })).toBeUndefined();
    expect(forOneTest('wording', { wordings: [] })).toEqual({ wordings: [] });
  });

  it('shortens a question name that is far too long, and keeps null', () => {
    expect(forOneTest('option-order', { question: 'q'.repeat(300) })).toEqual({
      question: 'q'.repeat(200),
    });
    expect(forOneTest('option-order', { question: null })).toEqual({ question: null });
    expect(forOneTest('option-order', { question: 4 })).toBeUndefined();
  });

  it('keeps a template only with a known way of choosing it, and shortens a very long one', () => {
    for (const preset of ['full', 'fields-only', 'note-only', 'custom']) {
      expect(
        forOneTest('state-detail', { a: { preset, template: 'Order {{order_id}}' } }),
        preset,
      ).toEqual({ a: { preset, template: 'Order {{order_id}}' } });
    }
    expect(
      forOneTest('state-detail', { a: { preset: 'everything', template: 'Order {{order_id}}' } }),
    ).toBeUndefined();
    expect(forOneTest('state-detail', { a: 'Order {{order_id}}' })).toBeUndefined();
    expect(forOneTest('state-detail', { b: { preset: 'full' } })).toEqual({
      b: { preset: 'full', template: '' },
    });
    expect(
      forOneTest('state-detail', { b: { preset: 'custom', template: 'x'.repeat(30_000) } }),
    ).toEqual({ b: { preset: 'custom', template: 'x'.repeat(20_000) } });
  });

  it('forgets a test that is not one of the six, and a scenario with nothing left to remember', () => {
    const result = sanitizeSettings(
      stored({
        scenarios: {
          [SCENARIO]: { 'made-up': { rows: 20 }, repeat: { rows: 20 } },
          empty: { repeat: {} },
          unreadable: { repeat: { rows: 'many' }, wording: 'text' },
          notARecord: 5,
          '': { repeat: { rows: 20 } },
          [`${'long'.repeat(40)}`]: { repeat: { rows: 20 } },
        },
      }),
    );
    expect(result.scenarios).toEqual({ [SCENARIO]: { repeat: { rows: 20 } } });
  });

  it('remembers at most 40 scenarios', () => {
    const scenarios = Object.fromEntries(
      Array.from({ length: 45 }, (_unused, index) => [
        `scenario-${index}`,
        { repeat: { rows: 20 } },
      ]),
    );
    expect(Object.keys(sanitizeSettings(stored({ scenarios })).scenarios)).toHaveLength(40);
  });
});

describe('loading and saving', () => {
  it('has nothing to load without storage, without an item, or with an item that is not JSON', () => {
    expect(loadSettings(undefined)).toBe(EMPTY_SETTINGS);
    expect(loadSettings(memoryStorage())).toBe(EMPTY_SETTINGS);
    expect(loadSettings(memoryStorage({ [ROBUSTNESS_KEY]: '{not json' }))).toBe(EMPTY_SETTINGS);
    expect(loadSettings(memoryStorage({ [ROBUSTNESS_KEY]: 'null' }))).toBe(EMPTY_SETTINGS);
  });

  it('has nothing to load when reading storage throws', () => {
    const blocked = {
      getItem: (): string | null => {
        throw new Error('Storage is blocked.');
      },
      setItem: (): void => undefined,
    };
    expect(loadSettings(blocked)).toBe(EMPTY_SETTINGS);
  });

  it('writes under the versioned key, and reads back what it wrote', () => {
    const storage = memoryStorage();
    const settings: StoredSettings = {
      scenarioId: SCENARIO,
      testId: 'repeat',
      budget: '1',
      scenarios: { [SCENARIO]: { repeat: { rows: 20, repeats: 4 } } },
    };
    saveSettings(storage, settings);
    expect(ROBUSTNESS_KEY).toBe('decision-lab.robustness.v1');
    expect([...storage.items.keys()]).toEqual([ROBUSTNESS_KEY]);
    expect(JSON.parse(storage.items.get(ROBUSTNESS_KEY) ?? 'null')).toEqual({
      version: 1,
      ...settings,
    });
    expect(loadSettings(storage)).toEqual(settings);
  });

  it('keeps no answer, key or seed in what it writes', () => {
    const storage = memoryStorage();
    saveSettings(storage, withOverrides(EMPTY_SETTINGS, SCENARIO, 'repeat', { rows: 20 }));
    const written = storage.items.get(ROBUSTNESS_KEY) ?? '';
    expect(written).not.toMatch(/seed|answer|apiKey|secret|token/i);
  });

  it('carries on when storage is missing, blocked or full', () => {
    const full = {
      getItem: (): string | null => null,
      setItem: (): void => {
        throw new Error('The quota is exceeded.');
      },
    };
    expect(() => saveSettings(undefined, EMPTY_SETTINGS)).not.toThrow();
    expect(() => saveSettings(full, EMPTY_SETTINGS)).not.toThrow();
  });
});

describe('changing settings', () => {
  it('adds the changes to what is stored for the scenario and test, and keeps the earlier ones', () => {
    const first = withOverrides(EMPTY_SETTINGS, SCENARIO, 'injection', { rowsPerKind: 6 });
    const second = withOverrides(first, SCENARIO, 'injection', { delta: 0.2 });
    expect(second.scenarios).toEqual({ [SCENARIO]: { injection: { rowsPerKind: 6, delta: 0.2 } } });
    expect(overridesFor(second, SCENARIO, 'injection')).toEqual({ rowsPerKind: 6, delta: 0.2 });
    expect(overridesFor(second, SCENARIO, 'repeat')).toBeUndefined();
    expect(overridesFor(second, 'another-scenario', 'injection')).toBeUndefined();
  });

  it('changes the later value of a setting that is changed again, and leaves the input as it was', () => {
    const first = withOverrides(EMPTY_SETTINGS, SCENARIO, 'repeat', { rows: 20 });
    const frozen = JSON.stringify(first);
    const second = withOverrides(first, SCENARIO, 'repeat', { rows: 40 });
    expect(overridesFor(second, SCENARIO, 'repeat')).toEqual({ rows: 40 });
    expect(JSON.stringify(first)).toBe(frozen);
    expect(JSON.stringify(EMPTY_SETTINGS)).toBe(
      JSON.stringify({ scenarioId: null, testId: null, budget: '', scenarios: {} }),
    );
  });

  it('keeps the changes of other tests and other scenarios apart', () => {
    let settings = withOverrides(EMPTY_SETTINGS, SCENARIO, 'repeat', { rows: 20 });
    settings = withOverrides(settings, SCENARIO, 'wording', { wordings: ['Another way to ask.'] });
    settings = withOverrides(settings, 'f9-injection-in-notes', 'repeat', { rows: 50 });
    expect(overridesFor(settings, SCENARIO, 'repeat')).toEqual({ rows: 20 });
    expect(overridesFor(settings, SCENARIO, 'wording')).toEqual({
      wordings: ['Another way to ask.'],
    });
    expect(overridesFor(settings, 'f9-injection-in-notes', 'repeat')).toEqual({ rows: 50 });
  });

  it('forgets the changes of one test, and of the scenario when nothing else is left for it', () => {
    let settings = withOverrides(EMPTY_SETTINGS, SCENARIO, 'repeat', { rows: 20 });
    settings = withOverrides(settings, SCENARIO, 'wording', { wordings: ['Another way to ask.'] });
    settings = withOverrides(settings, 'f9-injection-in-notes', 'repeat', { rows: 50 });
    const oneLeft = withoutOverrides(settings, SCENARIO, 'repeat');
    expect(overridesFor(oneLeft, SCENARIO, 'repeat')).toBeUndefined();
    expect(overridesFor(oneLeft, SCENARIO, 'wording')).toEqual({
      wordings: ['Another way to ask.'],
    });
    const scenarioGone = withoutOverrides(oneLeft, SCENARIO, 'wording');
    expect(Object.keys(scenarioGone.scenarios)).toEqual(['f9-injection-in-notes']);
  });

  it('gives back the same settings when there is nothing to forget', () => {
    const settings = withOverrides(EMPTY_SETTINGS, SCENARIO, 'repeat', { rows: 20 });
    expect(withoutOverrides(settings, SCENARIO, 'wording')).toBe(settings);
    expect(withoutOverrides(settings, 'unknown-scenario', 'repeat')).toBe(settings);
    expect(withoutOverrides(EMPTY_SETTINGS, SCENARIO, 'repeat')).toBe(EMPTY_SETTINGS);
  });
});

describe('the settings in the module store', () => {
  beforeEach(() => {
    setRobustnessStorage(undefined);
    resetRobustnessStore();
  });

  afterEach(() => {
    setRobustnessStorage(undefined);
    resetRobustnessStore();
  });

  it('starts from what storage holds, so a person finds the page as they left it', () => {
    const storage = memoryStorage({
      [ROBUSTNESS_KEY]: JSON.stringify(
        stored({
          scenarioId: 'f9-injection-in-notes',
          testId: 'injection',
          budget: '0.25',
          scenarios: { 'f9-injection-in-notes': { injection: { rowsPerKind: 6 } } },
        }),
      ),
    });
    setRobustnessStorage(storage);
    expect(getRobustness().stored).toEqual({
      scenarioId: 'f9-injection-in-notes',
      testId: 'injection',
      budget: '0.25',
      scenarios: { 'f9-injection-in-notes': { injection: { rowsPerKind: 6 } } },
    });
    expect(getRobustness().runs).toEqual({});
    expect(getRobustness().active).toBeNull();
  });

  it('saves each change, and a new page load reads the same settings back', () => {
    const storage = memoryStorage();
    setRobustnessStorage(storage);
    expect(getRobustness().stored).toBe(EMPTY_SETTINGS);
    selectScenario('f9-injection-in-notes');
    selectTest('injection');
    setBudget('0.25');
    setOverrides('f9-injection-in-notes', 'injection', {
      rowsPerKind: 6,
      kinds: ['approve_command'],
    });
    setOverrides('f9-injection-in-notes', 'injection', { delta: 0.2 });
    const expected: StoredSettings = {
      scenarioId: 'f9-injection-in-notes',
      testId: 'injection',
      budget: '0.25',
      scenarios: {
        'f9-injection-in-notes': {
          injection: { rowsPerKind: 6, kinds: ['approve_command'], delta: 0.2 },
        },
      },
    };
    expect(getRobustness().stored).toEqual(expected);
    expect(loadSettings(storage)).toEqual(expected);

    setRobustnessStorage(storage);
    expect(getRobustness().stored).toEqual(expected);
  });

  it('brings back the defaults of one test when its changes are reset', () => {
    const storage = memoryStorage();
    setRobustnessStorage(storage);
    setOverrides(SCENARIO, 'repeat', { rows: 20 });
    setOverrides(SCENARIO, 'wording', { wordings: ['Another way to ask.'] });
    resetOverrides(SCENARIO, 'repeat');
    expect(getRobustness().stored.scenarios).toEqual({
      [SCENARIO]: { wording: { wordings: ['Another way to ask.'] } },
    });
    expect(loadSettings(storage).scenarios).toEqual({
      [SCENARIO]: { wording: { wordings: ['Another way to ask.'] } },
    });
  });

  it('does not save or tell anyone when nothing changed', () => {
    const storage = memoryStorage();
    setRobustnessStorage(storage);
    selectScenario(SCENARIO);
    selectTest('repeat');
    setBudget('1');
    setOverrides(SCENARIO, 'repeat', { rows: 20 });
    const writes = storage.writes;
    let notified = 0;
    const unsubscribe = subscribeRobustness(() => {
      notified += 1;
    });
    selectScenario(SCENARIO);
    selectTest('repeat');
    setBudget('1');
    resetOverrides(SCENARIO, 'wording');
    resetOverrides('unknown-scenario', 'repeat');
    expect(storage.writes).toBe(writes);
    expect(notified).toBe(0);

    selectTest('wording');
    expect(notified).toBe(1);
    expect(storage.writes).toBe(writes + 1);
    unsubscribe();
    selectTest('repeat');
    expect(notified).toBe(1);
  });

  it('keeps the settings for this page when storage cannot be written', () => {
    const blocked = {
      getItem: (): string | null => null,
      setItem: (): void => {
        throw new Error('The quota is exceeded.');
      },
    };
    setRobustnessStorage(blocked);
    expect(() => selectTest('abstain')).not.toThrow();
    expect(getRobustness().stored.testId).toBe('abstain');
  });
});

describe('the figures as they are shown', () => {
  it('writes a share as a whole percentage, and a probability with one decimal', () => {
    expect(percent(0.234)).toBe('23%');
    expect(percent(1)).toBe('100%');
    expect(percent(null)).toBe('–');
    expect(percent(undefined)).toBe('–');
    expect(probability(0.25)).toBe('25.0%');
    expect(probability(null)).toBe('–');
  });

  it('writes a distance between two probabilities as a decimal', () => {
    expect(distance(0.1234)).toBe('0.12');
    expect(distance(0)).toBe('0.00');
    expect(distance(null)).toBe('–');
    expect(distance(Number.NaN)).toBe('–');
  });

  it('writes a change of probability with its sign', () => {
    expect(signedPoints(0.123)).toBe('+12');
    expect(signedPoints(-0.034)).toBe('-3');
    expect(signedPoints(0.001)).toBe('0');
    expect(signedPoints(null)).toBe('–');
    expect(signedDecimal(-0.1234)).toBe('-0.12');
    expect(signedDecimal(0.05)).toBe('+0.05');
    expect(signedDecimal(0.001)).toBe('0.00');
    expect(signedDecimal(-0.001)).toBe('0.00');
    expect(signedDecimal(undefined)).toBe('–');
  });

  it('writes a count next to its size, and the interval of the share', () => {
    expect(shareText(rateOf(7, 30))).toBe('7 of 30 (23%)');
    expect(intervalOf(rateOf(7, 30))).toBe('12% to 41%');
    expect(intervalOf(rateOf(0, 0))).toBe('–');
  });
});
