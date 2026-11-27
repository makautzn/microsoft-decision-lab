import { z } from 'zod';
import type { ValidationIssue } from './decision/issues';

const nonEmpty = z.string().min(1);

export type DatasetScalar = string | number | boolean | null;
export type DatasetValue = DatasetScalar | readonly (string | number | boolean)[];
/** One labelled example. Flat on purpose: a record maps 1:1 to a CSV row. */
export type DatasetRecord = Record<string, DatasetValue>;

export const DATASET_TRACKS = ['fraud', 'warmup'] as const;
export type DatasetTrack = (typeof DATASET_TRACKS)[number];

export const DATASET_FIELD_ROLES = [
  'id',
  'state',
  'label',
  'slice',
  'baseline',
  'meta',
  'note',
] as const;
export type DatasetFieldRole = (typeof DATASET_FIELD_ROLES)[number];

export const DatasetFieldSchema = z.strictObject({
  name: nonEmpty,
  role: z.enum(DATASET_FIELD_ROLES),
  type: z.enum(['string', 'number', 'boolean', 'string[]']),
  description: nonEmpty,
});

export const DatasetCardSchema = z.strictObject({
  purpose: nonEmpty,
  composition: nonEmpty,
  limitations: nonEmpty,
  intendedUse: nonEmpty,
  notIntendedFor: nonEmpty,
  labelling: nonEmpty,
  privacy: nonEmpty,
});

export const DATASET_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const DatasetManifestSchema = z.strictObject({
  id: z.string().regex(DATASET_ID_PATTERN, 'Use lowercase letters, digits and hyphens.'),
  title: nonEmpty,
  description: nonEmpty,
  track: z.enum(DATASET_TRACKS),
  /** `uploaded` datasets live only in the browser and never reach the server's disk. */
  kind: z.enum(['synthetic', 'uploaded']),
  recordCount: z.number().int().nonnegative(),
  seed: z.number().int().optional(),
  generatedBy: nonEmpty,
  prevalenceNote: nonEmpty.optional(),
  /** Positive rate to use as the realistic base rate in the policy simulator (0 to 1, exclusive). */
  suggestedBaseRate: z.number().gt(0).lt(1).optional(),
  fields: z.array(DatasetFieldSchema).min(1),
  idColumn: nonEmpty,
  labelColumns: z.array(nonEmpty).min(1),
  sliceColumns: z.array(nonEmpty).default([]),
  baselineColumn: nonEmpty.optional(),
  card: DatasetCardSchema,
});

export type DatasetField = z.infer<typeof DatasetFieldSchema>;
export type DatasetCard = z.infer<typeof DatasetCardSchema>;
export type DatasetManifest = z.infer<typeof DatasetManifestSchema>;

const MAX_REPORTED = 40;

/** Consistency checks between a manifest and its records (generator tests, uploads, content loading). */
export function checkDatasetRecords(
  manifest: DatasetManifest,
  records: readonly DatasetRecord[],
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (
    severity: ValidationIssue['severity'],
    code: string,
    path: string,
    message: string,
  ): void => {
    if (issues.length < MAX_REPORTED) issues.push({ severity, code, path, message });
  };

  const declared = new Set(manifest.fields.map((field) => field.name));
  const required = [
    manifest.idColumn,
    ...manifest.labelColumns,
    ...manifest.sliceColumns,
    ...(manifest.baselineColumn ? [manifest.baselineColumn] : []),
  ];
  for (const column of required) {
    if (!declared.has(column)) {
      add(
        'error',
        'dataset.column.undeclared',
        column,
        `"${column}" is used by the manifest but is not listed in fields.`,
      );
    }
  }

  if (records.length === 0)
    add('error', 'dataset.empty', manifest.id, 'The dataset has no records.');
  if (records.length !== manifest.recordCount) {
    add(
      'warning',
      'dataset.count',
      manifest.id,
      `The manifest says ${manifest.recordCount} records but ${records.length} were found.`,
    );
  }

  const seen = new Set<string>();
  records.forEach((record, index) => {
    const id = record[manifest.idColumn];
    if (id === undefined || id === null || id === '') {
      add(
        'error',
        'dataset.id.missing',
        `records[${index}]`,
        `Record ${index + 1} has no "${manifest.idColumn}".`,
      );
    } else if (seen.has(String(id))) {
      add(
        'error',
        'dataset.id.duplicate',
        `records[${index}]`,
        `The id "${String(id)}" appears more than once.`,
      );
    } else {
      seen.add(String(id));
    }
    for (const column of declared) {
      if (!(column in record))
        add(
          'warning',
          'dataset.field.missing',
          `records[${index}].${column}`,
          `Record ${index + 1} has no "${column}".`,
        );
    }
    for (const column of Object.keys(record)) {
      if (!declared.has(column))
        add(
          'warning',
          'dataset.field.undeclared',
          `records[${index}].${column}`,
          `"${column}" is not listed in fields.`,
        );
    }
  });
  return issues;
}

/** Splits a JSONL string; blank lines are skipped and failures name their line. */
export function parseJsonLines(text: string): {
  records: DatasetRecord[];
  issues: ValidationIssue[];
} {
  const records: DatasetRecord[] = [];
  const issues: ValidationIssue[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (line.trim() === '') return;
    try {
      const value: unknown = JSON.parse(line);
      if (typeof value === 'object' && value !== null && !Array.isArray(value))
        records.push(value as DatasetRecord);
      else
        issues.push({
          severity: 'error',
          code: 'jsonl.not_object',
          path: `line ${index + 1}`,
          message: `Line ${index + 1} is not a JSON object.`,
        });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'invalid JSON';
      issues.push({
        severity: 'error',
        code: 'jsonl.syntax',
        path: `line ${index + 1}`,
        message: `Line ${index + 1}: ${reason}`,
      });
    }
  });
  return { records, issues };
}
