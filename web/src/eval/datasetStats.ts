import { formatValue, truncate, type DatasetRecord, type DatasetValue } from '@shared/index';

/** Counts over a dataset's columns, for the preview and the label prevalence. No React or DOM code. */

type Scalar = string | number | boolean;

/** True for a list value. `Array.isArray` does not narrow a readonly array. */
export const isListValue = (value: DatasetValue | undefined): value is readonly Scalar[] =>
  Array.isArray(value);

export interface ValueShare {
  /** The value as text, for example "true", "wire_fraud" or "3". */
  value: string;
  /** Records that have the value. A list value counts once per record for each distinct item in it. */
  count: number;
  /** `count` as a share of all records, from 0 to 1. */
  share: number;
}

export interface ValueCounts {
  /** The most common values first. Equal counts are in alphabetical order. */
  rows: ValueShare[];
  /** Distinct values beyond the rows listed. */
  hidden: number;
  /** Records with no value in the column. */
  empty: number;
  /** Records in the dataset. */
  total: number;
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** How often each value of a column occurs. Lists count each item separately, so a flag column shows how common each flag is. */
export function valueCounts(
  records: readonly DatasetRecord[],
  column: string,
  limit = 8,
): ValueCounts {
  const counts = new Map<string, number>();
  let empty = 0;
  for (const record of records) {
    const value = record[column];
    const items: readonly Scalar[] = isListValue(value)
      ? value
      : value === null || value === undefined || value === ''
        ? []
        : [value];
    if (items.length === 0) {
      empty += 1;
      continue;
    }
    for (const item of new Set(items.map(String))) counts.set(item, (counts.get(item) ?? 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || compareText(a[0], b[0]));
  const total = records.length;
  return {
    rows: sorted
      .slice(0, limit)
      .map(([value, count]) => ({ value, count, share: total === 0 ? 0 : count / total })),
    hidden: Math.max(0, sorted.length - limit),
    empty,
    total,
  };
}

/** A cell as the model reads it in a template (a missing value reads "n/a"), shortened to `max` characters. */
export function cellText(value: DatasetValue | undefined, max = 60): string {
  return truncate(formatValue(value), max);
}
