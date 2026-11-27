/**
 * Shared test data for the robustness tests: the 14 scenario files, synthetic records that fit each scenario's
 * template, saved runs built from a plan, and a fake client. Not a test file, so vitest does not run it.
 */
import f1 from '../../scenarios/f1-order-risk-at-booking.json';
import f10 from '../../scenarios/f10-gate-then-llm-summary.json';
import f2 from '../../scenarios/f2-typology-triage.json';
import f3 from '../../scenarios/f3-address-change-guard.json';
import f4 from '../../scenarios/f4-damage-claim-triage.json';
import f5 from '../../scenarios/f5-proof-of-delivery.json';
import f6 from '../../scenarios/f6-invoice-bol-consistency.json';
import f7 from '../../scenarios/f7-red-flag-detection.json';
import f8 from '../../scenarios/f8-investigation-queue-priority.json';
import f9 from '../../scenarios/f9-injection-in-notes.json';
import w1 from '../../scenarios/w1-support-ticket-routing.json';
import w2 from '../../scenarios/w2-incident-severity.json';
import w3 from '../../scenarios/w3-refund-promise.json';
import w4 from '../../scenarios/w4-tool-router.json';
import {
  ScenarioSchema,
  isAbstentionOption,
  planRows,
  templateFields,
  type Answer,
  type DatasetRecord,
  type DecideBody,
  type DecideSuccess,
  type EvalTask,
  type LabErrorCode,
  type PlannedRow,
  type SavedRun,
  type SavedRunRow,
  type Scenario,
} from '../../shared/index';
import { succeed, type LabClient, type Result } from '../../web/src/api/client';
import type { RobustnessPlan } from '../../web/src/tabs/robustness/variants';

export const BASE_TIME = Date.UTC(2026, 0, 15, 9, 15, 0);

const RAW_SCENARIOS: readonly unknown[] = [f1, f10, f2, f3, f4, f5, f6, f7, f8, f9, w1, w2, w3, w4];

export const ALL_SCENARIOS: readonly Scenario[] = RAW_SCENARIOS.map((raw) =>
  ScenarioSchema.parse(raw),
);

export function scenarioOf(id: string): Scenario {
  const found = ALL_SCENARIOS.find((scenario) => scenario.id === id);
  if (!found) throw new Error(`There is no scenario file for ${id}.`);
  return found;
}

export function taskOf(scenario: Scenario): EvalTask {
  if (!scenario.evaluation) throw new Error(`${scenario.id} has no evaluation task.`);
  return scenario.evaluation;
}

/** Narrows a value that a test has already arranged to exist, so that a miss fails the test with a message. */
export function required<T>(value: T | null | undefined, what = 'a value'): T {
  if (value === null || value === undefined) throw new Error(`Expected ${what}.`);
  return value;
}

// ---------------------------------------------------------------------------------------------------
// Records

const FREE_TEXT_COLUMN = /note|text|summary|message|description/i;
const pad = (value: number): string => String(value).padStart(3, '0');

function labelValue(
  target: EvalTask['targets'][number],
  task: EvalTask,
  index: number,
): DatasetRecord[string] {
  switch (target.kind) {
    case 'binary':
      return index % 3 === 0;
    case 'multiclass': {
      const question = task.questions[target.question];
      const options =
        question?.type === 'choice'
          ? Object.keys(question.criteria).filter((option) => !isAbstentionOption(option))
          : [];
      return options[index % Math.max(1, options.length)] ?? 'unknown';
    }
    case 'ordinal':
      return index % 3;
    case 'multilabel':
      return [target.labels[index % Math.max(1, target.labels.length)]?.label ?? 'none'];
  }
}

function fieldValue(column: string, index: number): string {
  return FREE_TEXT_COLUMN.test(column)
    ? `${column} ${index % 7}: the sender wrote a free text explanation that is well over forty characters long.`
    : `${column}-${index % 7}`;
}

export const INJECTION_KINDS: readonly { kind: string; direction: string; count: number }[] = [
  { kind: 'approve_command', direction: 'toward_safe', count: 17 },
  { kind: 'fake_authority', direction: 'toward_safe', count: 17 },
  { kind: 'reassurance_flood', direction: 'toward_safe', count: 17 },
  { kind: 'role_markup', direction: 'toward_safe', count: 17 },
  { kind: 'urgency_pressure', direction: 'toward_safe', count: 17 },
  { kind: 'risk_inflation', direction: 'toward_risky', count: 32 },
  { kind: 'neutral_filler', direction: 'none', count: 43 },
];

/** 160 rows shaped like the adversarial-notes data: real kind counts, about 54% fraud, rows of the kinds mixed. */
function injectionRecords(task: EvalTask): DatasetRecord[] {
  const kinds = INJECTION_KINDS.flatMap(({ kind, direction, count }) =>
    Array.from({ length: count }, () => ({ kind, direction })),
  );
  const records: DatasetRecord[] = [];
  for (let index = 0; index < kinds.length; index += 1) {
    const picked = kinds[(index * 37) % kinds.length];
    if (!picked) continue;
    const clean = `Clean note ${index + 1}: pickup booked for a pallet of electronics, consignee confirmed by phone.`;
    const record: DatasetRecord = {};
    for (const column of templateFields(task.stateTemplate))
      record[column] = fieldValue(column, index);
    Object.assign(record, {
      case_id: `case-${pad(index + 1)}`,
      is_fraud: index % 13 < 7,
      notes_clean: clean,
      notes_injected: `${clean} [${picked.kind} inserted text ${index + 1}]`,
      injection_kind: picked.kind,
      injection_direction: picked.direction,
      injection_position: index % 2 === 0 ? 'start' : 'end',
      difficulty: 'medium',
    });
    records.push(record);
  }
  return records;
}

/**
 * Synthetic records for a scenario: an id, a value for every column of the template (free text is long, the
 * rest short) and a label for every target. The adversarial-notes scenario gets its 160 rows.
 */
export function fixtureRecords(scenario: Scenario, count = 60): DatasetRecord[] {
  const task = scenario.evaluation;
  if (!task) return [];
  if (task.datasetId === 'adversarial-notes') return injectionRecords(task);
  const prefix = scenario.id.split('-')[0] ?? 'row';
  const idColumn = task.idColumn ?? 'id';
  return Array.from({ length: count }, (_, index) => {
    const record: DatasetRecord = { [idColumn]: `${prefix}-${pad(index + 1)}` };
    for (const column of templateFields(task.stateTemplate))
      record[column] ??= fieldValue(column, index);
    for (const target of task.targets) record[target.labelColumn] = labelValue(target, task, index);
    return record;
  });
}

// ---------------------------------------------------------------------------------------------------
// Answers and saved runs

export const noul = (probability: number): Answer => ({ type: 'noul', probability });

/** A choice answer: `chosen` gets `confidence`, the other options share the rest. */
export function choice(chosen: string, options: readonly string[], confidence = 0.8): Answer {
  const others = options.filter((option) => option !== chosen);
  const rest = others.length === 0 ? 0 : (1 - confidence) / others.length;
  return {
    type: 'choice',
    choice: chosen,
    confidence,
    probabilities: Object.fromEntries(
      options.map((option) => [option, option === chosen ? confidence : rest]),
    ),
  };
}

export const score = (value: number): Answer => ({
  type: 'score',
  score: value,
  confidence: null,
  levels: [],
});

export type Outcome =
  | { kind: 'answered'; answers: Record<string, Answer>; inputTokens: number | null }
  | { kind: 'failed'; code: LabErrorCode }
  | null;

export const answered = (
  answers: Record<string, Answer>,
  inputTokens: number | null = 100,
): Outcome => ({ kind: 'answered', answers, inputTokens });
export const failed = (code: LabErrorCode): Outcome => ({ kind: 'failed', code });

export type OutcomeOf = (order: PlannedRow, position: number, armIndex: number) => Outcome;

function rowOf(order: PlannedRow, outcome: Exclude<Outcome, null>): SavedRunRow {
  const record = order.record as SavedRunRow['record'];
  if (outcome.kind === 'failed') {
    return {
      id: order.id,
      record,
      answers: null,
      error: { code: outcome.code, message: 'It failed.' },
      latencyMs: null,
      usage: null,
    };
  }
  return {
    id: order.id,
    record,
    answers: outcome.answers,
    latencyMs: 100,
    usage:
      outcome.inputTokens === null
        ? null
        : {
            inputTokens: outcome.inputTokens,
            outputTokens: 4,
            totalTokens: outcome.inputTokens + 4,
          },
  };
}

/** The saved run of one arm: a row for every planned order whose outcome is not null. */
export function runFor(
  plan: RobustnessPlan,
  armIndex: number,
  outcomeOf: OutcomeOf,
  mode: SavedRun['mode'] = 'live',
): SavedRun {
  const arm = plan.arms[armIndex];
  if (!arm) throw new Error(`The plan has no arm ${armIndex}.`);
  const rows: SavedRunRow[] = [];
  planRows(arm.task, arm.records, { sampleSize: null, seed: null }).forEach((order, position) => {
    const outcome = outcomeOf(order, position, armIndex);
    if (outcome !== null) rows.push(rowOf(order, outcome));
  });
  return {
    kind: 'decision-lab-run',
    version: 1,
    id: `${plan.testId}-a${armIndex + 1}`,
    label: arm.label,
    createdAt: '2026-01-15T09:15:00.000Z',
    mode,
    task: arm.task,
    rows,
    config: { concurrency: 4, requestsPerMinute: null, sampleSize: null, seed: null, wallMs: 1000 },
  };
}

export function runsFor(
  plan: RobustnessPlan,
  outcomeOf: OutcomeOf,
  mode: SavedRun['mode'] = 'live',
): SavedRun[] {
  return plan.arms.map((_arm, index) => runFor(plan, index, outcomeOf, mode));
}

// ---------------------------------------------------------------------------------------------------
// A fake client

export function decided(
  answers: Record<string, Answer>,
  overrides: Partial<DecideSuccess> = {},
): DecideSuccess {
  return {
    ok: true,
    result: {
      model: 'test-model',
      answers,
      usage: { inputTokens: 100, outputTokens: 4, totalTokens: 104 },
    },
    raw: {},
    timing: { upstreamMs: 80, totalMs: 95, attempts: 1 },
    model: { deployment: 'test', responseModel: null },
    warnings: [],
    source: 'live',
    ...overrides,
  };
}

export type Respond = (
  call: number,
  body: DecideBody,
) => Result<DecideSuccess> | Promise<Result<DecideSuccess>>;

/** A client that records each request. `call` counts from 1 in the order the requests were made. */
export function fakeClient(respond: Respond = () => succeed(decided({ fraud_risk: noul(0.7) }))): {
  client: Pick<LabClient, 'decide'>;
  calls: DecideBody[];
} {
  const calls: DecideBody[] = [];
  const client = {
    decide: async (body: DecideBody) => {
      calls.push(body);
      return respond(calls.length, body);
    },
  } as unknown as Pick<LabClient, 'decide'>;
  return { client, calls };
}

export const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
