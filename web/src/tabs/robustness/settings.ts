/**
 * What the Robustness tab remembers in this browser: the chosen test, the budget as typed, and the settings a
 * person changed for each scenario. Never an answer, never a key, never a data row. Whatever is in storage is
 * read defensively (clamped or dropped), so an old or edited value cannot break the tab. No React, no DOM.
 */
import { parsePrice } from '@shared/index';
import type { KeyValueStorage } from '../../prefs';
import { formatUsd } from '../../format';
import { SETTING_LIMITS, TEMPLATE_PRESET_LABELS, isRobustnessTest } from './variants';
import type { RobustnessTestId, SettingsByTest, TemplateChoice, TemplatePreset } from './variants';

export const ROBUSTNESS_KEY = 'decision-lab.robustness.v1';
const STORED_VERSION = 1;

/** Guard rails on what is read back, so a full or tampered store stays small. */
const MAX_SCENARIOS = 40;
const MAX_NAME_LENGTH = 200;
const MAX_ID_LENGTH = 100;
const MAX_TEMPLATE_LENGTH = 20_000;
const MAX_WORDING_LENGTH = 4_000;
const MAX_KINDS = 30;
const MAX_BUDGET_TEXT = 32;

/** The settings a person changed. The seed is not a choice the tab offers, so it is never stored. */
export type SettingOverrides<T extends RobustnessTestId> = Partial<Omit<SettingsByTest[T], 'seed'>>;
export type ScenarioOverrides = { [T in RobustnessTestId]?: SettingOverrides<T> };

export interface StoredSettings {
  /** The scenario last worked on. */
  scenarioId: string | null;
  testId: RobustnessTestId | null;
  /** The budget field as typed; blank means no budget. */
  budget: string;
  /** By scenario id. */
  scenarios: Record<string, ScenarioOverrides>;
}

export const EMPTY_SETTINGS: StoredSettings = {
  scenarioId: null,
  testId: null,
  budget: '',
  scenarios: {},
};

// ---------------------------------------------------------------------------------------------------
// Budget

export interface BudgetReading {
  /** Null for a blank field and for text that is not an amount. */
  budgetUsd: number | null;
  issue: string | null;
  note: string | null;
}

/** Reads the budget field. The budget is spent across every variant of a test. */
export function readBudget(text: string): BudgetReading {
  const trimmed = text.trim();
  if (trimmed === '') return { budgetUsd: null, issue: null, note: null };
  const value = parsePrice(trimmed);
  if (value === null || value <= 0) {
    return {
      budgetUsd: null,
      issue: 'Enter an amount above zero in US dollars, or leave it blank for no budget.',
      note: null,
    };
  }
  return {
    budgetUsd: value,
    issue: null,
    note: `The run stops starting requests once the spend reaches ${formatUsd(value)}. Requests already running finish, so the total can be slightly higher.`,
  };
}

// ---------------------------------------------------------------------------------------------------
// Reading what was stored

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function whole(value: unknown, limits: { min: number; max: number }): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(limits.max, Math.max(limits.min, Math.round(value)));
}

function decimal(value: unknown, limits: { min: number; max: number }): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(limits.max, Math.max(limits.min, value));
}

function text(value: unknown, max: number): string | undefined {
  return typeof value === 'string' ? value.slice(0, max) : undefined;
}

/** A name, or null when it was stored as null. Anything else is dropped. */
function nameOrNull(value: unknown): string | null | undefined {
  if (value === null) return null;
  return text(value, MAX_NAME_LENGTH);
}

function stringList(value: unknown, maxItems: number, maxLength: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .flatMap((item): string[] => (typeof item === 'string' ? [item.slice(0, maxLength)] : []))
    .slice(0, maxItems);
}

const PRESETS = Object.keys(TEMPLATE_PRESET_LABELS) as TemplatePreset[];

function templateChoice(value: unknown): TemplateChoice | undefined {
  if (!isRecord(value)) return undefined;
  const preset = PRESETS.find((candidate) => candidate === value.preset);
  if (preset === undefined) return undefined;
  return { preset, template: text(value.template, MAX_TEMPLATE_LENGTH) ?? '' };
}

/** Drops the keys whose value could not be read, so the stored JSON holds only what is known. */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

const READERS: { [T in RobustnessTestId]: (raw: Record<string, unknown>) => SettingOverrides<T> } =
  {
    repeat: (raw) =>
      compact({
        rows: whole(raw.rows, SETTING_LIMITS.rows),
        repeats: whole(raw.repeats, SETTING_LIMITS.repeats),
      }),
    'option-order': (raw) =>
      compact({
        rows: whole(raw.rows, SETTING_LIMITS.rows),
        question: nameOrNull(raw.question),
        shuffles: whole(raw.shuffles, SETTING_LIMITS.shuffles),
      }),
    wording: (raw) =>
      compact({
        rows: whole(raw.rows, SETTING_LIMITS.rows),
        question: nameOrNull(raw.question),
        wordings: stringList(raw.wordings, SETTING_LIMITS.wordings.max, MAX_WORDING_LENGTH),
      }),
    abstain: (raw) =>
      compact({
        rows: whole(raw.rows, SETTING_LIMITS.rows),
        question: nameOrNull(raw.question),
        abstain: nameOrNull(raw.abstain),
        addOption: typeof raw.addOption === 'boolean' ? raw.addOption : undefined,
      }),
    injection: (raw) =>
      compact({
        rowsPerKind: whole(raw.rowsPerKind, SETTING_LIMITS.rowsPerKind),
        kinds: raw.kinds === null ? null : stringList(raw.kinds, MAX_KINDS, MAX_NAME_LENGTH),
        delta: decimal(raw.delta, SETTING_LIMITS.delta),
      }),
    'state-detail': (raw) =>
      compact({
        rows: whole(raw.rows, SETTING_LIMITS.rows),
        a: templateChoice(raw.a),
        b: templateChoice(raw.b),
      }),
  };

function readScenario(raw: unknown): ScenarioOverrides {
  const scenario: ScenarioOverrides = {};
  if (!isRecord(raw)) return scenario;
  const assign = <T extends RobustnessTestId>(testId: T): void => {
    const stored = raw[testId];
    if (!isRecord(stored)) return;
    const overrides = READERS[testId](stored);
    if (Object.keys(overrides).length > 0) scenario[testId] = overrides;
  };
  assign('repeat');
  assign('option-order');
  assign('wording');
  assign('abstain');
  assign('injection');
  assign('state-detail');
  return scenario;
}

/** Turns whatever was stored into settings the tab can use. Unknown or unreadable parts are dropped. */
export function sanitizeSettings(raw: unknown): StoredSettings {
  if (!isRecord(raw) || raw.version !== STORED_VERSION) return EMPTY_SETTINGS;
  const scenarios: Record<string, ScenarioOverrides> = {};
  if (isRecord(raw.scenarios)) {
    for (const [id, value] of Object.entries(raw.scenarios).slice(0, MAX_SCENARIOS)) {
      if (id === '' || id.length > MAX_ID_LENGTH) continue;
      const overrides = readScenario(value);
      if (Object.keys(overrides).length > 0) scenarios[id] = overrides;
    }
  }
  const scenarioId = text(raw.scenarioId, MAX_ID_LENGTH);
  return {
    scenarioId: scenarioId === undefined || scenarioId === '' ? null : scenarioId,
    testId: isRobustnessTest(raw.testId) ? raw.testId : null,
    budget: text(raw.budget, MAX_BUDGET_TEXT) ?? '',
    scenarios,
  };
}

export function loadSettings(storage: KeyValueStorage | undefined): StoredSettings {
  if (!storage) return EMPTY_SETTINGS;
  try {
    return sanitizeSettings(JSON.parse(storage.getItem(ROBUSTNESS_KEY) ?? 'null'));
  } catch {
    return EMPTY_SETTINGS;
  }
}

export function saveSettings(storage: KeyValueStorage | undefined, settings: StoredSettings): void {
  try {
    storage?.setItem(ROBUSTNESS_KEY, JSON.stringify({ version: STORED_VERSION, ...settings }));
  } catch {
    // Storage can be unavailable or full; the settings then last for this page only.
  }
}

// ---------------------------------------------------------------------------------------------------
// Changing settings (pure: each returns new settings)

export function overridesFor<T extends RobustnessTestId>(
  settings: StoredSettings,
  scenarioId: string,
  testId: T,
): SettingOverrides<T> | undefined {
  return settings.scenarios[scenarioId]?.[testId];
}

/** Adds the changes to what is stored for this scenario and test. */
export function withOverrides<T extends RobustnessTestId>(
  settings: StoredSettings,
  scenarioId: string,
  testId: T,
  patch: SettingOverrides<T>,
): StoredSettings {
  const current = settings.scenarios[scenarioId] ?? {};
  const merged: SettingOverrides<T> = { ...current[testId], ...patch };
  return {
    ...settings,
    scenarios: { ...settings.scenarios, [scenarioId]: { ...current, [testId]: merged } },
  };
}

/** Forgets the changes for one scenario and test, which brings back its defaults. */
export function withoutOverrides(
  settings: StoredSettings,
  scenarioId: string,
  testId: RobustnessTestId,
): StoredSettings {
  const current = settings.scenarios[scenarioId];
  if (!current || current[testId] === undefined) return settings;
  const { [testId]: _dropped, ...rest } = current;
  const scenarios = { ...settings.scenarios };
  if (Object.keys(rest).length === 0) delete scenarios[scenarioId];
  else scenarios[scenarioId] = rest;
  return { ...settings, scenarios };
}
