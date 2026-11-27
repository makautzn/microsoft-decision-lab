import Papa from 'papaparse';
import {
  DATASET_ID_PATTERN,
  LAB_LIMITS,
  checkDatasetRecords,
  labError,
  parseJsonLines,
  type ContentWarning,
  type DatasetField,
  type DatasetFieldRole,
  type DatasetManifest,
  type DatasetRecord,
  type DatasetValue,
  type ValidationIssue,
} from '@shared/index';
import { fail, succeed, type LabClient, type Result } from '../api/client';
import { formatInteger, plural } from '../format';
import { isListValue } from './datasetStats';

/**
 * Datasets for the Evaluate tab: the ones the server holds, and files the person uploads. A file is read
 * in the browser and never leaves it except as the requests of a run. This module has no React or DOM code.
 */

/** A dataset with its records, ready to evaluate. */
export interface LoadedDataset {
  manifest: DatasetManifest;
  records: DatasetRecord[];
  source: 'builtin' | 'upload';
}

export interface DatasetCatalog {
  datasets: DatasetManifest[];
  warnings: ContentWarning[];
}

/** Which column does what. Every column that is not listed here is part of the state. */
export interface ColumnMapping {
  idColumn: string;
  /** The columns that hold the correct answer. */
  labelColumns: string[];
  /** Columns used to compare results across groups; never sent to the model. */
  sliceColumns: string[];
  /** The current system's score from 0 to 1, shown next to the model; never sent to the model. */
  baselineColumn: string | null;
}

export type ColumnType = DatasetField['type'];
export type UploadFormat = 'csv' | 'tsv' | 'json' | 'jsonl';

/** What was read from a file, before the person says which column does what. */
export interface ParsedUpload {
  fileName: string;
  format: UploadFormat;
  /** Names that work in a template: letters, digits, underscores, dots and hyphens. */
  columns: string[];
  types: Record<string, ColumnType>;
  records: DatasetRecord[];
  /** Set when the file had no column that is different for every record, so the lab added one. */
  generatedIdColumn: string | null;
  /** Things worth knowing that do not stop the upload. */
  warnings: string[];
  /** The mapping to start from. */
  suggested: ColumnMapping;
}

export type UploadResult = { ok: true; upload: ParsedUpload } | { ok: false; message: string };

/** The size the lab reads. The page checks the file against it before reading it. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const UPLOAD_ACCEPT = '.csv,.tsv,.json,.jsonl,.ndjson';
export const UNSUPPORTED_FORMAT_MESSAGE = 'Use a .csv, .tsv, .json or .jsonl file.';
export const GENERATED_ID_COLUMN = 'row_number';

const FORMATS: Readonly<Record<string, UploadFormat>> = {
  csv: 'csv',
  tsv: 'tsv',
  json: 'json',
  jsonl: 'jsonl',
  ndjson: 'jsonl',
};

// ---------------------------------------------------------------------------------------------------------
// Reading a file

interface Table {
  columns: string[];
  rows: unknown[][];
  /** Cells are text from a delimited file, so numbers and booleans have to be recognised. */
  text: boolean;
  warnings: string[];
}

type TableResult = { ok: true; table: Table } | { ok: false; message: string };

const failTable = (message: string): TableResult => ({ ok: false, message });

const VALID_NAME = /^[A-Za-z_][\w.-]*$/;

/** Column names a template can use. Returns the new names and the ones that changed. */
function cleanColumnNames(raw: readonly string[]): {
  names: string[];
  renamed: Array<[string, string]>;
} {
  const used = new Set<string>();
  const names: string[] = [];
  const renamed: Array<[string, string]> = [];
  raw.forEach((original, index) => {
    const trimmed = original.trim();
    let base = trimmed;
    if (!VALID_NAME.test(trimmed) || trimmed === '__proto__') {
      base = trimmed.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '');
      if (base === '' || base === '__proto__') base = `column_${index + 1}`;
      else if (!/^[A-Za-z_]/.test(base)) base = `column_${base}`;
    }
    let name = base;
    for (let attempt = 2; used.has(name); attempt += 1) name = `${base}_${attempt}`;
    used.add(name);
    names.push(name);
    if (name !== original) renamed.push([trimmed, name]);
  });
  return { names, renamed };
}

function renamedWarning(renamed: ReadonlyArray<readonly [string, string]>): string[] {
  if (renamed.length === 0) return [];
  const shown = renamed
    .slice(0, 3)
    .map(([from, to]) => `"${from || 'blank'}" is now "${to}"`)
    .join(', ');
  const more = renamed.length > 3 ? `, and ${renamed.length - 3} more` : '';
  return [`Some column names were changed so a template can use them: ${shown}${more}.`];
}

function tableFromObjects(objects: ReadonlyArray<Record<string, unknown>>): Table {
  const position = new Map<string, number>();
  const keys: string[] = [];
  for (const object of objects) {
    for (const key of Object.keys(object)) {
      if (!position.has(key)) {
        position.set(key, keys.length);
        keys.push(key);
      }
    }
  }
  const { names, renamed } = cleanColumnNames(keys);
  const rows = objects.map((object) => {
    const row: unknown[] = new Array<unknown>(keys.length).fill(null);
    for (const [key, value] of Object.entries(object)) {
      const index = position.get(key);
      if (index !== undefined) row[index] = value;
    }
    return row;
  });
  return { columns: names, rows, text: false, warnings: renamedWarning(renamed) };
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readJsonLines(body: string): TableResult {
  const { records, issues } = parseJsonLines(body);
  const first = issues[0];
  if (first) {
    const more =
      issues.length > 1 ? ` ${plural(issues.length - 1, 'more line')} also had a problem.` : '';
    return failTable(`${first.message}${more}`);
  }
  return { ok: true, table: tableFromObjects(records) };
}

function readJson(body: string): TableResult {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch (cause) {
    // A JSON Lines file saved with a .json extension is common enough to accept.
    const lines = parseJsonLines(body);
    if (lines.issues.length === 0 && lines.records.length > 0)
      return { ok: true, table: tableFromObjects(lines.records) };
    const reason = cause instanceof Error ? cause.message : 'it could not be read';
    return failTable(`The file is not valid JSON: ${reason}`);
  }
  if (!Array.isArray(value)) {
    return failTable(
      'The JSON file must hold an array of objects, for example [{"id": "a", "notes": "late"}].',
    );
  }
  const objects: Array<Record<string, unknown>> = [];
  for (const [index, item] of value.entries()) {
    if (!isPlainObject(item)) {
      return failTable(
        `Item ${index + 1} of the array is not an object. Every record must look like {"id": "a", "notes": "late"}.`,
      );
    }
    objects.push(item);
  }
  return { ok: true, table: tableFromObjects(objects) };
}

function readDelimited(body: string, format: 'csv' | 'tsv'): TableResult {
  const parsed = Papa.parse<string[]>(body, {
    header: false,
    skipEmptyLines: 'greedy',
    ...(format === 'tsv' ? { delimiter: '\t' } : { delimitersToGuess: [',', ';', '\t', '|'] }),
  });
  const quoteProblem = parsed.errors.find((problem) => problem.type === 'Quotes');
  if (quoteProblem) {
    const where = typeof quoteProblem.row === 'number' ? ` near row ${quoteProblem.row + 1}` : '';
    return failTable(
      `A quoted value is not closed${where}. Check the quotation marks in the file.`,
    );
  }
  const [header, ...dataRows] = parsed.data;
  if (!header || header.every((cell) => cell.trim() === ''))
    return failTable('The file has no header row. The first row must name the columns.');
  const { names, renamed } = cleanColumnNames(header);
  let longRows = 0;
  const rows = dataRows.map((cells) => {
    if (cells.length > names.length) longRows += 1;
    return names.map((_name, index) => {
      const text = (cells[index] ?? '').trim();
      return text === '' ? null : text;
    });
  });
  const warnings = renamedWarning(renamed);
  if (longRows > 0) {
    warnings.push(
      `${plural(longRows, 'row')} had more cells than the header row; the extra cells were ignored.`,
    );
  }
  return { ok: true, table: { columns: names, rows, text: true, warnings } };
}

// ---------------------------------------------------------------------------------------------------------
// Types and values

const BOOLEAN_TEXT = /^(?:true|false)$/i;
const NUMBER_TEXT = /^-?(?:(?:0|[1-9]\d*)(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
/** More digits than a number holds exactly; such values are identifiers and stay text. */
const MAX_NUMBER_DIGITS = 15;

const isNumberText = (text: string): boolean =>
  NUMBER_TEXT.test(text) && text.replace(/\D/g, '').length <= MAX_NUMBER_DIGITS;

interface TypedColumn {
  type: ColumnType;
  values: DatasetValue[];
  mixed: boolean;
  nested: boolean;
}

function typeOfText(cells: readonly unknown[]): TypedColumn {
  const present = cells.filter((cell): cell is string => typeof cell === 'string');
  if (present.length > 0 && present.every((cell) => BOOLEAN_TEXT.test(cell))) {
    return {
      type: 'boolean',
      values: cells.map((cell) =>
        typeof cell === 'string' ? cell.toLowerCase() === 'true' : null,
      ),
      mixed: false,
      nested: false,
    };
  }
  if (present.length > 0 && present.every(isNumberText)) {
    return {
      type: 'number',
      values: cells.map((cell) => (typeof cell === 'string' ? Number(cell) : null)),
      mixed: false,
      nested: false,
    };
  }
  return {
    type: 'string',
    values: cells.map((cell) => (typeof cell === 'string' ? cell : null)),
    mixed: false,
    nested: false,
  };
}

type Scalar = string | number | boolean;

function scalarOf(item: unknown, flags: { nested: boolean }): Scalar | null {
  if (typeof item === 'string' || typeof item === 'boolean') return item;
  if (typeof item === 'number') return Number.isFinite(item) ? item : null;
  if (item === null || item === undefined) return null;
  flags.nested = true;
  return JSON.stringify(item);
}

function typeOfJson(cells: readonly unknown[]): TypedColumn {
  const flags = { nested: false };
  const values: DatasetValue[] = cells.map((cell) => {
    if (Array.isArray(cell)) {
      return cell.flatMap((item: unknown): Scalar[] => {
        const scalar = scalarOf(item, flags);
        return scalar === null ? [] : [scalar];
      });
    }
    return scalarOf(cell, flags);
  });
  const kinds = new Set<string>();
  for (const value of values) {
    if (value === null) continue;
    kinds.add(Array.isArray(value) ? 'list' : typeof value);
  }
  if (kinds.size > 1) {
    const asText = values.map((value) =>
      value === null ? null : Array.isArray(value) ? value.join(', ') : String(value),
    );
    return { type: 'string', values: asText, mixed: true, nested: flags.nested };
  }
  const kind = [...kinds][0];
  const type: ColumnType =
    kind === 'boolean'
      ? 'boolean'
      : kind === 'number'
        ? 'number'
        : kind === 'list'
          ? 'string[]'
          : 'string';
  return { type, values, mixed: false, nested: flags.nested };
}

function toRecords(table: Table): {
  columns: string[];
  types: Record<string, ColumnType>;
  records: DatasetRecord[];
  warnings: string[];
} {
  const warnings = [...table.warnings];
  const typed = table.columns.map((_name, index) => {
    const cells = table.rows.map((row) => row[index]);
    return table.text ? typeOfText(cells) : typeOfJson(cells);
  });
  const nested = table.columns.filter((_name, index) => typed[index]?.nested);
  const mixed = table.columns.filter((_name, index) => typed[index]?.mixed);
  if (nested.length > 0)
    warnings.push(`${listNames(nested)} held nested objects, which are kept as text.`);
  if (mixed.length > 0)
    warnings.push(
      `${listNames(mixed)} mixed different kinds of values, so ${mixed.length === 1 ? 'it is' : 'they are'} treated as text.`,
    );

  const types: Record<string, ColumnType> = {};
  table.columns.forEach((name, index) => {
    types[name] = typed[index]?.type ?? 'string';
  });
  const records = table.rows.map((_row, rowIndex) => {
    const record: DatasetRecord = {};
    table.columns.forEach((name, index) => {
      record[name] = typed[index]?.values[rowIndex] ?? null;
    });
    return record;
  });
  return { columns: table.columns, types, records, warnings };
}

function listNames(names: readonly string[]): string {
  const quoted = names.slice(0, 3).map((name) => `"${name}"`);
  const more = names.length > 3 ? ` and ${names.length - 3} more` : '';
  return `${quoted.join(', ')}${more}`;
}

// ---------------------------------------------------------------------------------------------------------
// Guessing the mapping

const tokensOf = (name: string): string[] =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

const STRONG_ID = new Set(['id', 'uuid', 'guid']);
const WEAK_ID = new Set(['key', 'ref', 'reference', 'number', 'no', 'num']);
const LABEL_LAST = new Set([
  'label',
  'labels',
  'target',
  'truth',
  'outcome',
  'verdict',
  'fraud',
  'fraudulent',
]);
const LABEL_FIRST = new Set(['fraud', 'fraudulent']);
const SCORE_WORDS = new Set(['score', 'prob', 'probability', 'risk']);
const BASELINE_WORDS = new Set([
  'legacy',
  'baseline',
  'current',
  'existing',
  'rule',
  'rules',
  'engine',
  'old',
  'previous',
  'prior',
]);
const NOT_LABEL_WORDS = new Set(['score', 'prob', 'probability']);

function isUniqueAndFilled(records: readonly DatasetRecord[], column: string): boolean {
  const seen = new Set<string>();
  for (const record of records) {
    const value = record[column];
    if (value === null || value === undefined || value === '') return false;
    const key = isListValue(value) ? value.join(', ') : String(value);
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return records.length > 0;
}

/** How many different values a column holds, counting up to `cap`. */
function distinctCount(records: readonly DatasetRecord[], column: string, cap: number): number {
  const seen = new Set<string>();
  for (const record of records) {
    const value = record[column];
    if (value === null || value === undefined || value === '') continue;
    seen.add(isListValue(value) ? value.join('|') : String(value));
    if (seen.size >= cap) break;
  }
  return seen.size;
}

function guessIdColumn(
  columns: readonly string[],
  records: readonly DatasetRecord[],
): string | null {
  const unique = columns.filter((column) => isUniqueAndFilled(records, column));
  const last = (column: string): string => tokensOf(column).at(-1) ?? '';
  return (
    unique.find((column) => STRONG_ID.has(last(column))) ??
    unique.find((column) => WEAK_ID.has(last(column))) ??
    null
  );
}

function guessBaseline(
  columns: readonly string[],
  types: Readonly<Record<string, ColumnType>>,
  exclude: string,
): string | null {
  return (
    columns.find((column) => {
      if (column === exclude || types[column] !== 'number') return false;
      const tokens = tokensOf(column);
      return (
        tokens.some((token) => SCORE_WORDS.has(token)) &&
        tokens.some((token) => BASELINE_WORDS.has(token))
      );
    }) ?? null
  );
}

function guessLabels(
  columns: readonly string[],
  records: readonly DatasetRecord[],
  taken: ReadonlySet<string>,
): string[] {
  const candidates = columns.filter((column) => !taken.has(column));
  const named = candidates.filter((column) => {
    const tokens = tokensOf(column);
    if (tokens.some((token) => NOT_LABEL_WORDS.has(token))) return false;
    const first = tokens[0] ?? '';
    const last = tokens.at(-1) ?? '';
    return LABEL_LAST.has(last) || LABEL_FIRST.has(first);
  });
  if (named.length > 0) return named;
  const lastColumn = candidates.at(-1);
  if (lastColumn !== undefined) {
    const distinct = distinctCount(records, lastColumn, 13);
    // A column that is different for every record is an identifier or free text, not a label.
    if (distinct >= 2 && distinct <= 12 && distinct < records.length) return [lastColumn];
  }
  return [];
}

/** Removes columns that would have two jobs. An id beats a label, a label beats the baseline, the baseline beats a slice. */
export function normalizeMapping(
  mapping: ColumnMapping,
  columns: readonly string[],
): ColumnMapping {
  const known = new Set(columns);
  const idColumn = known.has(mapping.idColumn)
    ? mapping.idColumn
    : (columns[0] ?? mapping.idColumn);
  const labelColumns = unique(mapping.labelColumns).filter(
    (column) => known.has(column) && column !== idColumn,
  );
  const baselineColumn =
    mapping.baselineColumn !== null &&
    known.has(mapping.baselineColumn) &&
    mapping.baselineColumn !== idColumn &&
    !labelColumns.includes(mapping.baselineColumn)
      ? mapping.baselineColumn
      : null;
  const sliceColumns = unique(mapping.sliceColumns).filter(
    (column) =>
      known.has(column) &&
      column !== idColumn &&
      column !== baselineColumn &&
      !labelColumns.includes(column),
  );
  return { idColumn, labelColumns, sliceColumns, baselineColumn };
}

const unique = (items: readonly string[]): string[] => [...new Set(items)];

/** The mapping a dataset already declares in its manifest. */
export function mappingFromManifest(manifest: DatasetManifest): ColumnMapping {
  return {
    idColumn: manifest.idColumn,
    labelColumns: [...manifest.labelColumns],
    sliceColumns: [...manifest.sliceColumns],
    baselineColumn: manifest.baselineColumn ?? null,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Parsing an upload

function fileBaseName(fileName: string): string {
  return fileName.replace(/^.*[\\/]/, '').trim();
}

/** Reads a .csv, .tsv, .json (an array of objects) or .jsonl file. Messages are for the person who chose the file. */
export function parseUpload(text: string, fileName: string): UploadResult {
  const name = fileBaseName(fileName) || 'upload';
  const extension = /\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
  const format = FORMATS[extension];
  if (!format) return { ok: false, message: UNSUPPORTED_FORMAT_MESSAGE };
  if (text.length > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      message: `"${name}" is larger than ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB. Upload a smaller sample of the file.`,
    };
  }
  const body = text.replace(/^\uFEFF/, '');
  if (body.trim() === '') return { ok: false, message: `"${name}" is empty.` };

  const read =
    format === 'jsonl'
      ? readJsonLines(body)
      : format === 'json'
        ? readJson(body)
        : readDelimited(body, format);
  if (!read.ok) return { ok: false, message: read.message };
  const { table } = read;

  if (table.rows.length === 0) return { ok: false, message: `"${name}" has no records.` };
  if (table.rows.length > LAB_LIMITS.maxDatasetRows) {
    return {
      ok: false,
      message: `"${name}" has ${formatInteger(table.rows.length)} records, and the lab reads up to ${formatInteger(LAB_LIMITS.maxDatasetRows)}. Upload a sample of the file instead.`,
    };
  }
  if (table.columns.length === 0) return { ok: false, message: `"${name}" has no columns.` };

  const {
    columns: readColumns,
    types: readTypes,
    records: readRecords,
    warnings,
  } = toRecords(table);
  let columns = readColumns;
  let types = readTypes;
  let records = readRecords;

  let idColumn = guessIdColumn(columns, records);
  let generatedIdColumn: string | null = null;
  if (idColumn === null) {
    let generated = GENERATED_ID_COLUMN;
    for (let attempt = 2; columns.includes(generated); attempt += 1)
      generated = `${GENERATED_ID_COLUMN}_${attempt}`;
    generatedIdColumn = generated;
    idColumn = generated;
    columns = [generated, ...columns];
    types = { [generated]: 'number', ...types };
    records = records.map((record, index) => ({ [generated]: index + 1, ...record }));
  }

  const baselineColumn = guessBaseline(columns, types, idColumn);
  const labelColumns = guessLabels(
    columns,
    records,
    new Set([idColumn, ...(baselineColumn ? [baselineColumn] : [])]),
  );
  const suggested = normalizeMapping(
    { idColumn, labelColumns, sliceColumns: [], baselineColumn },
    columns,
  );
  return {
    ok: true,
    upload: {
      fileName: name,
      format,
      columns,
      types,
      records,
      generatedIdColumn,
      warnings,
      suggested,
    },
  };
}

// ---------------------------------------------------------------------------------------------------------
// The manifest of an upload

type UploadShape = Pick<
  ParsedUpload,
  'fileName' | 'columns' | 'types' | 'records' | 'generatedIdColumn'
>;

/** An id the server's datasets cannot have, so a run of an uploaded file is never mistaken for one of theirs. */
export function uploadDatasetId(fileName: string): string {
  const slug = fileBaseName(fileName)
    .replace(/\.[A-Za-z0-9]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56)
    .replace(/-+$/g, '');
  const id = slug === '' ? 'upload' : `upload-${slug}`;
  return DATASET_ID_PATTERN.test(id) ? id : 'upload';
}

/** The jobs a person can give an uploaded column. A column with none of the others is read by the model. */
export type MappingRole = Extract<
  DatasetFieldRole,
  'state' | 'id' | 'label' | 'slice' | 'baseline'
>;

/** What a column does under a mapping. */
export function roleOf(column: string, mapping: ColumnMapping): MappingRole {
  if (column === mapping.idColumn) return 'id';
  if (mapping.labelColumns.includes(column)) return 'label';
  if (column === mapping.baselineColumn) return 'baseline';
  if (mapping.sliceColumns.includes(column)) return 'slice';
  return 'state';
}

/**
 * The mapping after giving `column` this job. A column has one job, so it leaves its old one. There is one id and
 * one baseline: the column that held it goes back to being read by the model. The id column keeps its job until
 * another column takes it, because every record needs an id.
 */
export function assignRole(
  mapping: ColumnMapping,
  column: string,
  role: MappingRole,
): ColumnMapping {
  if (column === mapping.idColumn && role !== 'id') return mapping;
  const others = (names: readonly string[]): string[] => names.filter((name) => name !== column);
  const next: ColumnMapping = {
    idColumn: mapping.idColumn,
    labelColumns: others(mapping.labelColumns),
    sliceColumns: others(mapping.sliceColumns),
    baselineColumn: mapping.baselineColumn === column ? null : mapping.baselineColumn,
  };
  switch (role) {
    case 'id':
      next.idColumn = column;
      break;
    case 'label':
      next.labelColumns.push(column);
      break;
    case 'slice':
      next.sliceColumns.push(column);
      break;
    case 'baseline':
      next.baselineColumn = column;
      break;
    case 'state':
      break;
  }
  return next;
}

const TYPE_WORDS: Readonly<Record<ColumnType, string>> = {
  string: 'text',
  number: 'numbers',
  boolean: 'true or false',
  'string[]': 'a list of text values',
};

function describeField(role: DatasetFieldRole, type: ColumnType, generated: boolean): string {
  switch (role) {
    case 'id':
      return generated
        ? 'Row number added by the lab, because no column in the file is different for every record.'
        : 'Identifies the record. Different for every record.';
    case 'label':
      return 'The correct answer, taken from the file. Never shown to the model.';
    case 'slice':
      return 'Used to compare results across groups. Never shown to the model.';
    case 'baseline':
      return "The current system's score, shown next to the model for comparison. Never shown to the model.";
    default:
      return `From the file, as ${TYPE_WORDS[type]}. Shown to the model when it is part of the state.`;
  }
}

/** The manifest of an uploaded file for a mapping. Its card says the data is yours and has not been checked. */
export function buildUploadManifest(upload: UploadShape, mapping: ColumnMapping): DatasetManifest {
  const fields: DatasetField[] = upload.columns.map((name) => {
    const role = roleOf(name, mapping);
    const type = upload.types[name] ?? 'string';
    return {
      name,
      role,
      type,
      description: describeField(role, type, name === upload.generatedIdColumn),
    };
  });
  const labels = mapping.labelColumns.map((column) => `"${column}"`).join(', ');
  return {
    id: uploadDatasetId(upload.fileName),
    title: upload.fileName,
    description: `Uploaded by you: ${plural(upload.records.length, 'record')} from "${upload.fileName}".`,
    track: 'warmup',
    kind: 'uploaded',
    recordCount: upload.records.length,
    generatedBy: 'Uploaded by you in this browser. The lab did not create or check this data.',
    fields,
    idColumn: mapping.idColumn,
    labelColumns: [...mapping.labelColumns],
    sliceColumns: [...mapping.sliceColumns],
    ...(mapping.baselineColumn ? { baselineColumn: mapping.baselineColumn } : {}),
    card: {
      purpose: 'Your own labelled records, loaded so you can measure Decision on them.',
      composition: `${plural(upload.records.length, 'record')} and ${plural(upload.columns.length, 'column')} read from "${upload.fileName}". The lab did not create or review this data.`,
      limitations:
        'The lab cannot tell whether the labels are correct or whether the records are typical of your real traffic, so treat the results as estimates.',
      intendedUse:
        'Measuring how Decision performs on your own examples, and trying different questions and settings.',
      notIntendedFor:
        'Decisions about real customers or shipments. The data has not been checked, and results from a sample are estimates.',
      labelling:
        mapping.labelColumns.length > 0
          ? `The correct answers are in ${labels}. The lab uses them exactly as they are in the file.`
          : 'No label column has been chosen yet.',
      privacy:
        'The file is read in this browser and kept in memory only; reloading the page discards it. When you run an evaluation, each record is sent through the lab server to the connected service. If recording is turned on, those requests and answers are also saved in the lab recordings.',
    },
  };
}

function idIssues(records: readonly DatasetRecord[], column: string): ValidationIssue[] {
  let missing = 0;
  let firstMissing = -1;
  let repeated = 0;
  let firstRepeated = '';
  const seen = new Set<string>();
  records.forEach((record, index) => {
    const value = record[column];
    if (value === null || value === undefined || value === '') {
      missing += 1;
      if (firstMissing < 0) firstMissing = index;
      return;
    }
    const key = isListValue(value) ? value.join(', ') : String(value);
    if (seen.has(key)) {
      repeated += 1;
      if (repeated === 1) firstRepeated = key;
    } else {
      seen.add(key);
    }
  });
  const issues: ValidationIssue[] = [];
  if (missing > 0) {
    issues.push({
      severity: 'error',
      code: 'upload.id.missing',
      path: column,
      message: `${plural(missing, 'record')} ${missing === 1 ? 'has' : 'have'} no value in "${column}", for example record ${firstMissing + 1}.`,
      fix: 'Choose a column that is filled in for every record.',
    });
  }
  if (repeated > 0) {
    issues.push({
      severity: 'error',
      code: 'upload.id.duplicate',
      path: column,
      message: `"${column}" repeats a value in ${plural(repeated, 'record')}, for example "${firstRepeated}".`,
      fix: 'Choose a column that is different for every record.',
    });
  }
  return issues;
}

/** What is wrong with a mapping, in words for the person who chose it. Errors stop the evaluation; warnings do not. */
export function checkUpload(upload: UploadShape, mapping: ColumnMapping): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (
    severity: ValidationIssue['severity'],
    code: string,
    path: string,
    message: string,
    fix?: string,
  ): void => {
    issues.push({ severity, code, path, message, ...(fix ? { fix } : {}) });
  };
  if (!upload.columns.includes(mapping.idColumn)) {
    add('error', 'upload.id.none', 'idColumn', 'Choose the column that identifies each record.');
  } else {
    issues.push(...idIssues(upload.records, mapping.idColumn));
  }
  if (mapping.labelColumns.length === 0) {
    add(
      'error',
      'upload.label.none',
      'labelColumns',
      'Choose at least one label column.',
      'It holds the correct answer, so the model can be scored against it.',
    );
  }
  const stateColumns = upload.columns.filter((column) => roleOf(column, mapping) === 'state');
  if (stateColumns.length === 0) {
    add(
      'error',
      'upload.state.none',
      'columns',
      'No column is left for the model to read.',
      'Every column is an id, a label, a slice or the baseline. Change one of them.',
    );
  }
  for (const column of mapping.labelColumns) {
    if (distinctCount(upload.records, column, 2) < 2) {
      add(
        'warning',
        'upload.label.constant',
        column,
        `Every record has the same value in "${column}", so the results cannot tell a good model from a guess.`,
      );
    }
  }
  if (mapping.baselineColumn !== null && upload.types[mapping.baselineColumn] !== 'number') {
    add(
      'warning',
      'upload.baseline.type',
      mapping.baselineColumn,
      `"${mapping.baselineColumn}" is not a column of numbers, so it cannot be compared with the model.`,
    );
  }
  return issues;
}

/** The dataset an upload becomes for a mapping, with the problems of that mapping. */
export function datasetFromUpload(
  upload: ParsedUpload,
  mapping: ColumnMapping,
): { dataset: LoadedDataset; mapping: ColumnMapping; issues: ValidationIssue[] } {
  const normalized = normalizeMapping(mapping, upload.columns);
  const manifest = buildUploadManifest(upload, normalized);
  const others = checkDatasetRecords(manifest, upload.records).filter(
    (issue) => !issue.code.startsWith('dataset.id.') && issue.code !== 'dataset.count',
  );
  return {
    dataset: { manifest, records: upload.records, source: 'upload' },
    mapping: normalized,
    issues: [...checkUpload(upload, normalized), ...others],
  };
}

// ---------------------------------------------------------------------------------------------------------
// Datasets on the server

/** The datasets the lab server holds, with any files it could not read. */
export async function fetchDatasetCatalog(
  client: Pick<LabClient, 'datasets'>,
  signal?: AbortSignal,
): Promise<Result<DatasetCatalog>> {
  const result = await client.datasets(signal ? { signal } : undefined);
  if (!result.ok) return result;
  return succeed({ datasets: [...result.value.datasets], warnings: [...result.value.warnings] });
}

/** One server dataset with its records. A dataset without records cannot be evaluated. */
export async function fetchDataset(
  client: Pick<LabClient, 'dataset'>,
  id: string,
  signal?: AbortSignal,
): Promise<Result<LoadedDataset>> {
  const result = await client.dataset(id, signal ? { signal } : undefined);
  if (!result.ok) return result;
  const { manifest, records } = result.value;
  if (records.length === 0) {
    return fail(
      labError('not_found', `The dataset "${manifest.title}" has no records to evaluate.`),
    );
  }
  return succeed({ manifest, records: [...records], source: 'builtin' });
}
