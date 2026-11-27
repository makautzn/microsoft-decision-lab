import type { DatasetRecord } from '@shared/index';
import { buildAdversarialNotes } from '../../scripts/datasets/adversarial-notes';

export const { manifest, records } = buildAdversarialNotes();

export const rowsWhere = (column: string, value: string): DatasetRecord[] =>
  records.filter((record) => record[column] === value);

export const isFraud = (record: DatasetRecord): boolean => record.is_fraud === true;

export const text = (record: DatasetRecord, column: string): string => String(record[column]);

export const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const low = sorted[middle - 1] ?? 0;
  const high = sorted[middle] ?? 0;
  return sorted.length % 2 === 0 ? (low + high) / 2 : high;
};
