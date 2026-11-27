import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatasetManifest, DatasetRecord, DatasetValue } from '@shared/index';

export const DATASETS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'datasets',
);

export const valuesOf = (records: readonly DatasetRecord[], column: string): DatasetValue[] =>
  records.map((record) => record[column] ?? null);

/** Every string anywhere in a record, including list members. */
export function textOf(record: DatasetRecord, columns?: readonly string[]): string[] {
  const names = columns ?? Object.keys(record);
  return names.flatMap((name) => {
    const value = record[name];
    if (typeof value === 'string') return [value];
    if (Array.isArray(value))
      return value.filter((item): item is string => typeof item === 'string');
    return [];
  });
}

/** Area under the ROC curve (Mann-Whitney); ties share their average rank. */
export function auc(scores: readonly number[], positive: readonly boolean[]): number {
  const order = scores
    .map((score, index) => ({ score, positive: positive[index] === true }))
    .sort((a, b) => a.score - b.score);
  let rankSum = 0;
  let positives = 0;
  let start = 0;
  while (start < order.length) {
    let end = start;
    while (end + 1 < order.length && order[end + 1]?.score === order[start]?.score) end += 1;
    const rank = (start + end) / 2 + 1;
    for (let i = start; i <= end; i++) {
      if (order[i]?.positive) {
        rankSum += rank;
        positives += 1;
      }
    }
    start = end + 1;
  }
  const negatives = order.length - positives;
  return (rankSum - (positives * (positives + 1)) / 2) / (positives * negatives);
}

function categoryAccuracy(keys: readonly string[], positive: readonly boolean[]): number {
  const tally = new Map<string, [number, number]>();
  keys.forEach((key, index) => {
    const entry = tally.get(key) ?? [0, 0];
    entry[positive[index] ? 1 : 0] += 1;
    tally.set(key, entry);
  });
  let correct = 0;
  for (const [negatives, positives] of tally.values()) correct += Math.max(negatives, positives);
  return correct / keys.length;
}

/** Best accuracy of a single cut on a number, in either direction. */
function thresholdAccuracy(values: readonly number[], positive: readonly boolean[]): number {
  const order = values
    .map((value, index) => ({ value, positive: positive[index] === true }))
    .sort((a, b) => a.value - b.value);
  const total = order.length;
  const totalPositive = order.filter((item) => item.positive).length;
  let best = Math.max(totalPositive, total - totalPositive) / total;
  let positivesBelow = 0;
  order.forEach((item, index) => {
    if (item.positive) positivesBelow += 1;
    if (order[index + 1]?.value === item.value) return;
    const below = index + 1;
    const negativesBelow = below - positivesBelow;
    const positivesAbove = totalPositive - positivesBelow;
    const negativesAbove = total - below - positivesAbove;
    best = Math.max(
      best,
      (negativesBelow + positivesAbove) / total,
      (positivesBelow + negativesAbove) / total,
    );
  });
  return best;
}

export interface FeatureAccuracy {
  feature: string;
  accuracy: number;
}

/**
 * How well one visible column alone predicts the target: majority vote per category for booleans and
 * short strings, the best single cut for numbers, and each member as a flag for lists.
 */
export function featureAccuracies(
  records: readonly DatasetRecord[],
  columns: readonly string[],
  target: string,
  maxCategories = 24,
): FeatureAccuracy[] {
  const positive = records.map((record) => record[target] === true);
  const results: FeatureAccuracy[] = [];
  for (const column of columns) {
    const values = valuesOf(records, column);
    if (values.every((value) => typeof value === 'number')) {
      results.push({ feature: column, accuracy: thresholdAccuracy(values as number[], positive) });
    } else if (values.some((value) => Array.isArray(value))) {
      const members = new Set(values.flatMap((value) => (Array.isArray(value) ? value : [])));
      for (const member of members) {
        const keys = values.map((value) =>
          Array.isArray(value) && value.includes(member) ? 'yes' : 'no',
        );
        results.push({
          feature: `${column}=${member}`,
          accuracy: categoryAccuracy(keys, positive),
        });
      }
    } else {
      const keys = values.map((value) => String(value));
      if (new Set(keys).size <= maxCategories) {
        results.push({ feature: column, accuracy: categoryAccuracy(keys, positive) });
      }
    }
  }
  return results;
}

export const columnsWithRole = (manifest: DatasetManifest, role: string): string[] =>
  manifest.fields.filter((item) => item.role === role).map((item) => item.name);

const WORD = /[\p{L}][\p{L}'-]*/gu;

/**
 * Best accuracy of a rule that depends on one word only: "positive when the word is present" or
 * "positive when it is absent". Words must occur in at least `minDocuments` records.
 */
export function bestWordAccuracy(
  records: readonly DatasetRecord[],
  columns: readonly string[],
  target: string,
  minDocuments = 5,
): { word: string; accuracy: number } {
  const positive = records.map((record) => record[target] === true);
  const total = records.length;
  const totalPositive = positive.filter(Boolean).length;
  const counts = new Map<string, [negatives: number, positives: number]>();
  records.forEach((record, index) => {
    const words = new Set(textOf(record, columns).join(' ').toLowerCase().match(WORD) ?? []);
    for (const word of words) {
      const entry = counts.get(word) ?? [0, 0];
      entry[positive[index] ? 1 : 0] += 1;
      counts.set(word, entry);
    }
  });
  let best = { word: '', accuracy: Math.max(totalPositive, total - totalPositive) / total };
  for (const [word, [negatives, positives]] of counts) {
    if (negatives + positives < minDocuments) continue;
    const presentIsPositive = (positives + (total - totalPositive - negatives)) / total;
    const presentIsNegative = (negatives + (totalPositive - positives)) / total;
    const accuracy = Math.max(presentIsPositive, presentIsNegative);
    if (accuracy > best.accuracy) best = { word, accuracy };
  }
  return best;
}

export const positiveShare = (records: readonly DatasetRecord[], column = 'is_fraud'): number =>
  records.filter((record) => record[column] === true).length / records.length;
