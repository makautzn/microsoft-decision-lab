import {
  DEFAULT_EVAL_SEED,
  defaultRunConfig,
  parsePrice,
  parseVolume,
  type RunConfig,
} from '@shared/index';
import { formatUsd, plural } from '../format';

/**
 * The run settings as the person types them, and how they become a `RunConfig`. No React or DOM code.
 * The defaults are derived from `defaultRunConfig`, so a run left at its defaults sends the requests `npm run record` recorded.
 */

export interface SettingsText {
  /** Blank runs every record. */
  sampleSize: string;
  /** Blank uses the default seed. */
  seed: string;
  concurrency: string;
  /** Blank means no limit. */
  requestsPerMinute: string;
  /** In US dollars. Blank means no budget. */
  budgetUsd: string;
}

export type SettingsField = keyof SettingsText;

export interface ResolvedSettings {
  config: RunConfig;
  /** Null when the budget is blank or not usable. */
  budgetUsd: number | null;
  /** Why a field cannot be used. The run does not start while any is present. */
  issues: Partial<Record<SettingsField, string>>;
  /** Where a value was adjusted or has a consequence worth saying. */
  notes: Partial<Record<SettingsField, string>>;
}

/** The settings a dataset of this size starts with. */
export function defaultSettings(rowCount: number): SettingsText {
  const config = defaultRunConfig(rowCount);
  return {
    sampleSize: config.sampleSize === null ? '' : String(config.sampleSize),
    seed: String(config.seed ?? DEFAULT_EVAL_SEED),
    concurrency: String(config.concurrency),
    requestsPerMinute: config.requestsPerMinute === null ? '' : String(config.requestsPerMinute),
    budgetUsd: '',
  };
}

/** A whole number of 0 or more from typed text, or null. Commas that group thousands are allowed. */
function parseWhole(text: string): number | null {
  const value = parseVolume(text);
  return value !== null && Number.isSafeInteger(value) ? value : null;
}

const MAX_CONCURRENCY = 64;

/** The most requests at once a run can use: the server's limit, and never above the lab's own cap. */
export function concurrencyCeiling(maxConcurrency: number): number {
  return Math.max(1, Math.min(MAX_CONCURRENCY, Math.floor(maxConcurrency) || MAX_CONCURRENCY));
}

/**
 * Reads the typed settings. `maxConcurrency` is the server's limit. A sample size that is not smaller than the
 * dataset means every record runs, so it reads as blank. Fields that cannot be read fall back to their
 * defaults in `config` and are named in `issues`.
 */
export function resolveSettings(
  text: SettingsText,
  rowCount: number,
  maxConcurrency: number,
): ResolvedSettings {
  const defaults = defaultRunConfig(rowCount);
  const issues: ResolvedSettings['issues'] = {};
  const notes: ResolvedSettings['notes'] = {};
  const config: RunConfig = { ...defaults };

  const sample = text.sampleSize.trim();
  if (sample !== '') {
    const value = parseWhole(sample);
    if (value === null || value < 1) {
      issues.sampleSize =
        'Enter a whole number of records, 1 or more, or leave it blank to run every record.';
    } else if (value >= rowCount) {
      config.sampleSize = null;
      notes.sampleSize = `The dataset has ${plural(rowCount, 'record')}, so every record runs.`;
    } else {
      config.sampleSize = value;
    }
  } else {
    config.sampleSize = null;
  }

  const seed = text.seed.trim();
  if (seed === '') {
    config.seed = DEFAULT_EVAL_SEED;
  } else {
    const value = parseWhole(seed);
    if (value === null)
      issues.seed = 'Enter a whole number, 0 or more, or leave it blank to use 1.';
    else config.seed = value;
  }

  const ceiling = concurrencyCeiling(maxConcurrency);
  const concurrency = text.concurrency.trim();
  if (concurrency === '') {
    config.concurrency = Math.min(defaults.concurrency, ceiling);
  } else {
    const value = parseWhole(concurrency);
    if (value === null || value < 1) {
      issues.concurrency = `Enter a whole number from 1 to ${ceiling}.`;
    } else if (value > ceiling) {
      config.concurrency = ceiling;
      notes.concurrency = `The server allows ${ceiling} at a time, so ${ceiling} will be used.`;
    } else {
      config.concurrency = value;
    }
  }

  const rate = text.requestsPerMinute.trim();
  if (rate === '') {
    config.requestsPerMinute = null;
  } else {
    const value = parseWhole(rate);
    if (value === null || value < 1)
      issues.requestsPerMinute =
        'Enter a whole number of requests per minute, 1 or more, or leave it blank for no limit.';
    else config.requestsPerMinute = value;
  }

  let budgetUsd: number | null = null;
  const budget = text.budgetUsd.trim();
  if (budget !== '') {
    const value = parsePrice(budget);
    if (value === null || value <= 0) {
      issues.budgetUsd =
        'Enter an amount above zero in US dollars, or leave it blank for no budget.';
    } else {
      budgetUsd = value;
      notes.budgetUsd = `The run stops starting rows once the spend reaches ${formatUsd(value)}. Rows already running finish, so the total can be slightly higher.`;
    }
  }

  return { config, budgetUsd, issues, notes };
}

/** Records a run with these settings covers, out of `rowCount`. */
export function plannedRowCount(config: Pick<RunConfig, 'sampleSize'>, rowCount: number): number {
  return config.sampleSize === null ? rowCount : Math.min(rowCount, config.sampleSize);
}
