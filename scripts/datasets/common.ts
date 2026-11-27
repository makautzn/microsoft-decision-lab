import {
  DatasetManifestSchema,
  checkDatasetRecords,
  hashSeed,
  type DatasetCard,
  type DatasetField,
  type DatasetManifest,
  type DatasetRecord,
  type DatasetTrack,
  type DatasetValue,
  type Rng,
} from '@shared/index';

export const GENERATED_BY = 'scripts/generate-datasets.ts';

export type Lang = 'en' | 'de';
export type Difficulty = 'easy' | 'medium' | 'hard';

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];
export const REGIONS = ['emea', 'amer', 'apac'] as const;
export type Region = (typeof REGIONS)[number];

export interface DatasetBuild {
  manifest: DatasetManifest;
  records: DatasetRecord[];
}

export type RawRecord = Record<string, DatasetValue>;

export function seedFor(id: string): number {
  return hashSeed(`microsoft-decision-lab/${id}`);
}

export const field = (
  name: string,
  role: DatasetField['role'],
  type: DatasetField['type'],
  description: string,
): DatasetField => ({ name, role, type, description });

export function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

export const roundTo = (value: number, step: number): number => Math.round(value / step) * step;

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

/** Irwin-Hall approximation of a normal draw: plain arithmetic only, so it is identical everywhere. */
export function gauss(rng: Rng, mean = 0, sd = 1): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += rng.next();
  return mean + sd * (sum - 6);
}

/** A rounded log-normal amount, clamped to [min, max]. */
export function amount(
  rng: Rng,
  median: number,
  sigma: number,
  min: number,
  max: number,
  step = 10,
): number {
  return roundTo(clamp(median * Math.exp(sigma * gauss(rng)), min, max), step);
}

export const between = (rng: Rng, min: number, max: number): number => rng.int(min, max);

export function formatId(prefix: string, index: number, width = 6): string {
  return `${prefix}-${String(index).padStart(width, '0')}`;
}

export const REGION_WEIGHTS: readonly (readonly [Region, number])[] = [
  ['emea', 40],
  ['amer', 35],
  ['apac', 25],
];

/** Largest-remainder allocation: counts add up to `total` exactly and follow the shares. */
export function allocate<K extends string>(
  total: number,
  shares: readonly (readonly [K, number])[],
): [K, number][] {
  const sum = shares.reduce((acc, [, weight]) => acc + weight, 0);
  if (!(sum > 0)) throw new Error('Shares must add up to a positive number');
  const parts = shares.map(([key, weight], index) => {
    const exact = (total * weight) / sum;
    const count = Math.floor(exact + 1e-9);
    return { key, index, count, fraction: exact - count };
  });
  let left = total - parts.reduce((acc, part) => acc + part.count, 0);
  const order = [...parts].sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const part of order) {
    if (left <= 0) break;
    part.count += 1;
    left -= 1;
  }
  return parts.map((part) => [part.key, part.count]);
}

/** A shuffled list that holds each key exactly as often as its share says. */
export function assignShares<K extends string>(
  rng: Rng,
  total: number,
  shares: readonly (readonly [K, number])[],
): K[] {
  const list: K[] = [];
  for (const [key, count] of allocate(total, shares)) {
    for (let i = 0; i < count; i++) list.push(key);
  }
  return rng.shuffle(list);
}

/** archetype, then exact counts of easy, medium and hard records. */
export type Quota<A extends string> = readonly [
  archetype: A,
  easy: number,
  medium: number,
  hard: number,
];

export interface PlanEntry<A extends string> {
  archetype: A;
  difficulty: Difficulty;
}

export function planRecords<A extends string>(
  rng: Rng,
  quotas: readonly Quota<A>[],
): PlanEntry<A>[] {
  const plan: PlanEntry<A>[] = [];
  for (const [archetype, easy, medium, hard] of quotas) {
    const counts: [Difficulty, number][] = [
      ['easy', easy],
      ['medium', medium],
      ['hard', hard],
    ];
    for (const [difficulty, count] of counts) {
      for (let i = 0; i < count; i++) plan.push({ archetype, difficulty });
    }
  }
  return rng.shuffle(plan);
}

export const quotaTotal = (quotas: readonly Quota<string>[]): number =>
  quotas.reduce((sum, [, easy, medium, hard]) => sum + easy + medium + hard, 0);

export type CueRoll<C extends string> = readonly [cue: C, probability: number];

/** Rolls every cue once and returns the ones that fired, in the order of the table. */
export function rollCues<C extends string>(rng: Rng, rolls: readonly CueRoll<C>[]): C[] {
  const fired: C[] = [];
  for (const [cue, probability] of rolls) {
    if (rng.chance(probability) && !fired.includes(cue)) fired.push(cue);
  }
  return fired;
}

export function countBy<T>(items: readonly T[], key: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const name = key(item);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

export const percent = (count: number, total: number): string =>
  `${round((100 * count) / total, 1).toFixed(1)}%`;

/** "easy 120 (50.0%), medium 80 (33.3%)" in the order of `keys`. */
export function describeCounts(
  counts: Map<string, number>,
  keys: readonly string[],
  total: number,
): string {
  return keys
    .filter((key) => (counts.get(key) ?? 0) > 0)
    .map((key) => `${key} ${counts.get(key)} (${percent(counts.get(key) ?? 0, total)})`)
    .join(', ');
}

export interface DatasetDefinition {
  id: string;
  title: string;
  description: string;
  track: DatasetTrack;
  prevalenceNote?: string;
  suggestedBaseRate?: number;
  fields: DatasetField[];
  card: DatasetCard;
  records: RawRecord[];
  /** Fields that may hold null; their descriptions must say what null means. */
  nullable?: readonly string[];
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f]/;

function assertValue(
  id: string,
  row: number,
  spec: DatasetField,
  value: DatasetValue,
  nullable: boolean,
): void {
  const where = `${id} record ${row + 1}, field ${spec.name}`;
  if (value === null) {
    if (!nullable) throw new Error(`${where}: null is not allowed`);
    return;
  }
  switch (spec.type) {
    case 'string':
      if (typeof value !== 'string' || value === '' || CONTROL_CHARACTERS.test(value)) {
        throw new Error(`${where}: expected a non-empty single-line string`);
      }
      return;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`${where}: expected a finite number`);
      }
      if (Math.abs(value * 1000 - Math.round(value * 1000)) > 1e-6) {
        throw new Error(`${where}: ${value} has more than 3 decimals`);
      }
      return;
    case 'boolean':
      if (typeof value !== 'boolean') throw new Error(`${where}: expected a boolean`);
      return;
    case 'string[]':
      if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || item === '')) {
        throw new Error(`${where}: expected a list of strings`);
      }
      return;
  }
}

/** Builds the manifest from the field roles, validates it and the records, and fixes every record's key order. */
export function finalizeDataset(definition: DatasetDefinition): DatasetBuild {
  const { id, fields } = definition;
  const names = fields.map((spec) => spec.name);
  if (new Set(names).size !== names.length) throw new Error(`${id}: duplicate field names`);
  const withRole = (role: DatasetField['role']): DatasetField[] =>
    fields.filter((spec) => spec.role === role);
  const [idField, ...extraIds] = withRole('id');
  if (!idField || extraIds.length > 0)
    throw new Error(`${id}: exactly one field needs the id role`);
  const baselines = withRole('baseline');
  if (baselines.length > 1) throw new Error(`${id}: at most one baseline field`);
  const nullable = new Set(definition.nullable ?? []);

  const records = definition.records.map((raw, row) => {
    const unknown = Object.keys(raw).filter((key) => !names.includes(key));
    if (unknown.length > 0) {
      throw new Error(`${id} record ${row + 1}: unexpected keys ${unknown.join(', ')}`);
    }
    const record: DatasetRecord = {};
    for (const spec of fields) {
      const value = raw[spec.name];
      if (value === undefined) throw new Error(`${id} record ${row + 1}: missing ${spec.name}`);
      assertValue(id, row, spec, value, nullable.has(spec.name));
      record[spec.name] = value;
    }
    return record;
  });

  const manifest = DatasetManifestSchema.parse({
    id,
    title: definition.title,
    description: definition.description,
    track: definition.track,
    kind: 'synthetic',
    recordCount: records.length,
    seed: seedFor(id),
    generatedBy: GENERATED_BY,
    ...(definition.prevalenceNote ? { prevalenceNote: definition.prevalenceNote } : {}),
    ...(definition.suggestedBaseRate !== undefined
      ? { suggestedBaseRate: definition.suggestedBaseRate }
      : {}),
    fields,
    idColumn: idField.name,
    labelColumns: withRole('label').map((spec) => spec.name),
    sliceColumns: withRole('slice').map((spec) => spec.name),
    ...(baselines[0] ? { baselineColumn: baselines[0].name } : {}),
    card: definition.card,
  });

  const issues = checkDatasetRecords(manifest, records);
  if (issues.length > 0) {
    throw new Error(`${id}: ${issues.map((issue) => `${issue.code} ${issue.path}`).join('; ')}`);
  }
  return { manifest, records };
}
