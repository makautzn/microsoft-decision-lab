import { z } from 'zod';
import { LAB_ERROR_CODES } from './errors';
import { EvalTaskSchema } from './eval';
import { LAB_LIMITS } from './decision/limits';

/**
 * The file a finished batch run is saved to and read back from. The Evaluate tab writes it; Policy,
 * Robustness and the A/B comparison read it. It holds the task as it was run and one row per record, so
 * every figure can be recomputed with `summarizeRun` from `shared/metrics`. Nothing in it is a secret:
 * it carries no endpoint, deployment name or credential.
 */

export const RUN_FILE_KIND = 'decision-lab-run';
export const RUN_FILE_VERSION = 1;

const ScalarSchema = z.union([z.string(), z.number(), z.boolean()]);
const DatasetValueSchema = z.union([ScalarSchema, z.null(), z.array(ScalarSchema)]);

const UsageSchema = z.strictObject({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
});

const AnswerSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('noul'), probability: z.number().min(0).max(1) }),
  z.strictObject({
    type: z.literal('choice'),
    choice: z.string(),
    confidence: z.number().nullable(),
    probabilities: z.record(z.string(), z.number()),
  }),
  z.strictObject({
    type: z.literal('score'),
    score: z.number(),
    confidence: z.number().nullable(),
    levels: z.array(
      z.strictObject({
        index: z.number().int().nonnegative(),
        label: z.string().nullable(),
        probability: z.number().nullable(),
      }),
    ),
  }),
]);

/** One dataset record and the model's answers to it. The same shape as `EvalRow` in `shared/metrics`. */
export const EvalRowSchema = z.strictObject({
  id: z.string().min(1).max(200),
  record: z.record(z.string(), DatasetValueSchema),
  /** Null when the call failed. */
  answers: z.record(z.string(), AnswerSchema).nullable(),
  error: z
    .strictObject({ code: z.enum(LAB_ERROR_CODES), message: z.string().max(2000) })
    .optional(),
  latencyMs: z.number().nonnegative().nullable().optional(),
  usage: UsageSchema.nullable().optional(),
});

export const RunConfigSchema = z.strictObject({
  concurrency: z.number().int().min(1).max(64),
  /** Null when the run was not rate limited. */
  requestsPerMinute: z.number().int().positive().nullable(),
  /** How many records were sampled from the dataset. Null when the whole dataset ran. */
  sampleSize: z.number().int().positive().nullable(),
  /** The seed that picked the sample. Null when the whole dataset ran. */
  seed: z.number().int().nullable(),
  /** Wall-clock duration of the run. Null when unknown. */
  wallMs: z.number().nonnegative().nullable(),
});

export const RUN_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export const SavedRunSchema = z.strictObject({
  kind: z.literal(RUN_FILE_KIND),
  version: z.literal(RUN_FILE_VERSION),
  id: z.string().regex(RUN_ID_PATTERN),
  /** What the user calls the run, for example "Baseline" or "Wording B". */
  label: z.string().min(1).max(200),
  createdAt: z.iso.datetime(),
  /** Whether the answers came from the live service or from recordings. A replayed run says nothing about today's model. */
  mode: z.enum(['live', 'recorded']),
  task: EvalTaskSchema,
  rows: z.array(EvalRowSchema).max(LAB_LIMITS.maxDatasetRows),
  config: RunConfigSchema,
  notes: z.string().max(2000).optional(),
});

export type SavedRunRow = z.infer<typeof EvalRowSchema>;
export type RunConfig = z.infer<typeof RunConfigSchema>;
export type SavedRun = z.infer<typeof SavedRunSchema>;

export type ParseRunResult = { ok: true; run: SavedRun } | { ok: false; message: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function describePath(path: readonly PropertyKey[]): string {
  return path.length === 0
    ? 'the top level'
    : path
        .map((part) => (typeof part === 'number' ? `[${part}]` : `.${String(part)}`))
        .join('')
        .replace(/^\./, '');
}

/** Reads a run file. The message is meant to be shown to the person who chose the file. */
export function parseSavedRun(text: string): ParseRunResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, message: 'That file is not valid JSON.' };
  }
  if (!isRecord(json) || json.kind !== RUN_FILE_KIND) {
    return {
      ok: false,
      message: 'That file is not a Decision Lab run. Use a file saved with "Save run".',
    };
  }
  if (json.version !== RUN_FILE_VERSION) {
    return {
      ok: false,
      message: `That run file has version ${String(json.version)}, and this lab reads version ${RUN_FILE_VERSION}.`,
    };
  }
  const parsed = SavedRunSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      message: issue
        ? `The run file is damaged at ${describePath(issue.path)}: ${issue.message}`
        : 'The run file is damaged.',
    };
  }
  return { ok: true, run: parsed.data };
}

export function serializeSavedRun(run: SavedRun): string {
  return JSON.stringify(run);
}

/** A file name that sorts by date and says what was run, for example `decision-lab-run-damage-claims-20260115-091500.json`. */
export function runFileName(run: Pick<SavedRun, 'createdAt' | 'task'>): string {
  const stamp = run.createdAt
    .replace(/\.\d+Z$/, 'Z')
    .replace(/[-:]/g, '')
    .replace('T', '-')
    .replace('Z', '');
  const dataset = run.task.datasetId.replace(/[^A-Za-z0-9-]/g, '-').slice(0, 64);
  return `decision-lab-run-${dataset}-${stamp}.json`;
}
