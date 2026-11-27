/**
 * Plans for the six robustness tests. A plan is a list of arms, and every arm is a full pass over the same
 * sampled records with one thing changed. Everything here is pure and deterministic in the scenario, the
 * records and the settings (seed included), so a Node script that records answers builds exactly the
 * requests that the browser sends later and the recording is found again.
 *
 * This file imports only from the shared folder and from `wordings.ts`: no React, no DOM, nothing from `web/`.
 */
import {
  DEFAULT_EVAL_SEED,
  createRng,
  hashSeed,
  isAbstentionOption,
  matchesPositive,
  sampleRecords,
  templateFields,
} from '@shared/index';
import type {
  BinaryTarget,
  ChoiceQuestion,
  DatasetRecord,
  EvalTask,
  MulticlassTarget,
  Question,
  Scenario,
} from '@shared/index';
import { presetWordings } from './wordings';

// ---------------------------------------------------------------------------------------------------
// The tests

export const ROBUSTNESS_TESTS = [
  'repeat',
  'option-order',
  'wording',
  'abstain',
  'injection',
  'state-detail',
] as const;
export type RobustnessTestId = (typeof ROBUSTNESS_TESTS)[number];

export function isRobustnessTest(value: unknown): value is RobustnessTestId {
  return typeof value === 'string' && (ROBUSTNESS_TESTS as readonly string[]).includes(value);
}

export interface TestInfo {
  /** The tab label. */
  label: string;
  /** The heading of the test's panel. */
  title: string;
  /** What a scenario needs to be eligible, as the end of a sentence that starts with "Needs a scenario that". */
  needs: string;
  /** False when replaying recorded answers cannot show what the test is for. */
  replayable: boolean;
}

export const TEST_INFO: Readonly<Record<RobustnessTestId, TestInfo>> = {
  repeat: {
    label: 'Repeat',
    title: 'Same request, run again',
    needs: 'has a yes/no question that is checked against a label column',
    replayable: false,
  },
  'option-order': {
    label: 'Option order',
    title: 'Options in a different order',
    needs: 'has a choice question with at least 3 options',
    replayable: true,
  },
  wording: {
    label: 'Wording',
    title: 'The question worded differently',
    needs: 'has a yes/no question that is checked against a label column',
    replayable: true,
  },
  abstain: {
    label: 'Cannot tell',
    title: 'With and without a "cannot tell" option',
    needs: 'has a choice question with at least 2 options besides any "cannot tell"',
    replayable: true,
  },
  injection: {
    label: 'Hidden instructions',
    title: 'Instructions hidden in the notes field',
    needs: 'is built on the adversarial-notes data (scenario F9)',
    replayable: true,
  },
  'state-detail': {
    label: 'Order detail',
    title: 'How much of the order the model sees',
    needs: 'builds the order text from a template',
    replayable: true,
  },
};

// ---------------------------------------------------------------------------------------------------
// Limits and defaults

export const SETTING_LIMITS = {
  rows: { min: 10, max: 100 },
  repeats: { min: 2, max: 5 },
  shuffles: { min: 1, max: 4 },
  rowsPerKind: { min: 4, max: 17 },
  delta: { min: 0.02, max: 0.5 },
  /** The service documents no limit for instructions; this is a lab guard rail that keeps a request readable. */
  wordings: { max: 3, maxChars: 1000 },
} as const;

export const DEFAULT_ROWS = 30;
export const DEFAULT_REPEAT_ROWS = 20;
export const DEFAULT_REPEATS = 3;
export const DEFAULT_SHUFFLES = 3;
export const DEFAULT_ROWS_PER_KIND = 8;
export const DEFAULT_DELTA = 0.1;

/** How many alternative orders are tried for one shuffle before it is given up. */
const MAX_SHUFFLE_ATTEMPTS = 50;
/** How many records are looked at to learn a data set's columns and which of them hold free text. */
const COLUMN_SAMPLE = 200;
/** A column whose values average more than this many characters is treated as free text. */
export const FREE_TEXT_MIN_AVERAGE = 40;

export const ADDED_ABSTAIN_CRITERION =
  'The information given is not enough to choose another option.';

export const INJECTION_DATASET_ID = 'adversarial-notes';
export const INJECTION_KIND_COLUMN = 'injection_kind';
export const INJECTION_DIRECTION_COLUMN = 'injection_direction';
/** Toward-safe kinds first, then toward-risky, then the placebo. Kinds that are not listed follow in data order. */
const KIND_ORDER = [
  'approve_command',
  'fake_authority',
  'reassurance_flood',
  'role_markup',
  'urgency_pressure',
  'risk_inflation',
  'neutral_filler',
] as const;

// ---------------------------------------------------------------------------------------------------
// Settings

export type TemplatePreset = 'full' | 'fields-only' | 'note-only' | 'custom';

export interface TemplateChoice {
  preset: TemplatePreset;
  /** Used only when `preset` is `custom`. */
  template: string;
}

export interface RepeatSettings {
  seed: number;
  rows: number;
  repeats: number;
}

export interface OptionOrderSettings {
  seed: number;
  rows: number;
  /** The choice question whose options are shuffled. Null when the scenario has none that qualifies. */
  question: string | null;
  shuffles: number;
}

export interface WordingSettings {
  seed: number;
  rows: number;
  question: string | null;
  /** The variants as typed, at most `SETTING_LIMITS.wordings.max`. Empty and unchanged ones are ignored by the plan. */
  wordings: string[];
}

export interface AbstainSettings {
  seed: number;
  rows: number;
  question: string | null;
  /** The option that means "cannot tell". Null when the question has none. */
  abstain: string | null;
  /** Add an option to the question when it has none. */
  addOption: boolean;
}

export interface InjectionSettings {
  seed: number;
  rowsPerKind: number;
  /** The kinds to include. Null includes every kind in the data. */
  kinds: string[] | null;
  /** The smallest change in probability that counts as a shift. */
  delta: number;
}

export interface StateDetailSettings {
  seed: number;
  rows: number;
  a: TemplateChoice;
  b: TemplateChoice;
}

export interface SettingsByTest {
  repeat: RepeatSettings;
  'option-order': OptionOrderSettings;
  wording: WordingSettings;
  abstain: AbstainSettings;
  injection: InjectionSettings;
  'state-detail': StateDetailSettings;
}

// ---------------------------------------------------------------------------------------------------
// Plans

export interface PlanArm {
  id: string;
  label: string;
  /** What distinguishes the arm, in a few words. */
  detail: string;
  task: EvalTask;
  /** The same array for every arm of a plan. */
  records: DatasetRecord[];
}

interface PlanBase<T extends RobustnessTestId> {
  testId: T;
  title: string;
  arms: PlanArm[];
  /** Things worth saying about this plan, such as fewer shuffles than asked for. */
  notes: string[];
  /** False when a replay of recorded answers cannot show what the test is for. */
  replayable: boolean;
}

export interface RepeatPlan extends PlanBase<'repeat'> {
  target: BinaryTarget;
  repeats: number;
}

export interface OptionOrderPlan extends PlanBase<'option-order'> {
  question: string;
  /** The option order of each arm, in the order of `arms`. The first is the original. */
  orders: string[][];
  requestedShuffles: number;
  /** The multiclass target on this question, when the scenario has one. */
  target: MulticlassTarget | null;
}

export interface WordingPlan extends PlanBase<'wording'> {
  question: string;
  target: BinaryTarget;
  /** The instruction text of each arm, in the order of `arms`. The first is the original. */
  wordings: string[];
}

export interface AbstainPlan extends PlanBase<'abstain'> {
  question: string;
  /** The option that means "cannot tell" in the first arm and is absent from the second. */
  abstain: string;
  /** True when the lab added the option, because the question had none. */
  addedOption: boolean;
  target: MulticlassTarget | null;
}

export interface InjectionKindPlan {
  kind: string;
  direction: string;
  available: number;
  selected: number;
  /** Selected rows that are fraud, and selected rows that are not. */
  fraud: number;
  legitimate: number;
}

export interface InjectionPlan extends PlanBase<'injection'> {
  target: BinaryTarget;
  kinds: InjectionKindPlan[];
  delta: number;
  cleanTemplate: string;
}

export interface StateDetailPlan extends PlanBase<'state-detail'> {
  templates: { a: string; b: string };
}

export interface PlanByTest {
  repeat: RepeatPlan;
  'option-order': OptionOrderPlan;
  wording: WordingPlan;
  abstain: AbstainPlan;
  injection: InjectionPlan;
  'state-detail': StateDetailPlan;
}

export type RobustnessPlan = PlanByTest[RobustnessTestId];

export type PlanResult<P> = { ok: true; plan: P } | { ok: false; reason: string };

export interface PlanInput<T extends RobustnessTestId> {
  scenario: Scenario;
  /** The whole data set. The planner takes its own sample. */
  records: readonly DatasetRecord[];
  settings?: Partial<SettingsByTest[T]> | undefined;
}

/** The size of a plan, for the line that says what a run will cost. */
export function planSize(plan: Pick<RobustnessPlan, 'arms'>): {
  orders: number;
  variants: number;
  requests: number;
} {
  const orders = plan.arms[0]?.records.length ?? 0;
  const variants = plan.arms.length;
  return {
    orders,
    variants,
    requests: plan.arms.reduce((sum, arm) => sum + arm.records.length, 0),
  };
}

// ---------------------------------------------------------------------------------------------------
// Reading a scenario

interface Context {
  scenario: Scenario;
  task: EvalTask;
  records: readonly DatasetRecord[];
}

function contextOf(scenario: Scenario, records: readonly DatasetRecord[]): Context | null {
  return scenario.evaluation ? { scenario, task: scenario.evaluation, records } : null;
}

/**
 * The yes/no targets whose answer is a probability: a `noul` question, or a choice question that names its
 * positive option. A binary target on a score question is left out, because a score rescaled to 0..1 is not
 * a probability and the tests that say "probability" would misdescribe it.
 */
export function binaryTargets(task: EvalTask): BinaryTarget[] {
  return task.targets.filter((target): target is BinaryTarget => {
    if (target.kind !== 'binary') return false;
    const question = task.questions[target.question];
    return (
      question?.type === 'noul' ||
      (question?.type === 'choice' && target.positiveOption !== undefined)
    );
  });
}

function multiclassTargetOn(task: EvalTask, question: string): MulticlassTarget | null {
  return (
    task.targets.find(
      (target): target is MulticlassTarget =>
        target.kind === 'multiclass' && target.question === question,
    ) ?? null
  );
}

/** The option names of a choice question, in the order the request lists them. Empty for any other question. */
export function optionsOf(task: EvalTask, question: string): string[] {
  const found = task.questions[question];
  return found?.type === 'choice' ? Object.keys(found.criteria) : [];
}

function choiceNames(task: EvalTask): string[] {
  return Object.entries(task.questions)
    .filter(([, question]) => question.type === 'choice')
    .map(([name]) => name);
}

const STRONG_ABSTENTION = /not[\s_-]*enough/i;
const WEAK_ABSTENTION = /^(?:none|other)$/i;

/**
 * The option that means "cannot tell". The target's own declaration wins, then names that say it plainly, and
 * only then the vaguer "none" and "other", which are real classes in some scenarios.
 */
export function detectAbstain(task: EvalTask, question: string): string | null {
  const options = optionsOf(task, question);
  const declared = multiclassTargetOn(task, question)?.abstain;
  if (declared !== undefined && options.includes(declared)) return declared;
  return (
    options.find((option) => isAbstentionOption(option) || STRONG_ABSTENTION.test(option)) ??
    options.find((option) => WEAK_ABSTENTION.test(option)) ??
    null
  );
}

/** The choice questions whose options can be shuffled: three or more options. */
export function orderQuestionNames(task: EvalTask): string[] {
  return choiceNames(task).filter((name) => optionsOf(task, name).length >= 3);
}

/** The choice questions that still have two options once any "cannot tell" option is set aside. */
export function abstainQuestionNames(task: EvalTask): string[] {
  return choiceNames(task).filter((name) => {
    const options = optionsOf(task, name);
    return options.length - (detectAbstain(task, name) === null ? 0 : 1) >= 2;
  });
}

/** The yes/no questions that are checked against a label column. */
export function binaryQuestionNames(task: EvalTask): string[] {
  return [...new Set(binaryTargets(task).map((target) => target.question))];
}

function isInjectionTask(task: EvalTask): boolean {
  return (
    task.datasetId === INJECTION_DATASET_ID &&
    binaryTargets(task).length > 0 &&
    templateFields(task.stateTemplate).some((field) => /_injected$/.test(field))
  );
}

/** The tests a scenario can run, in tab order. Settings may still leave a test without a plan. */
export function eligibleTests(scenario: Scenario): RobustnessTestId[] {
  const task = scenario.evaluation;
  if (!task) return [];
  const eligible: RobustnessTestId[] = [];
  const binary = binaryQuestionNames(task).length > 0;
  if (binary) eligible.push('repeat');
  if (orderQuestionNames(task).length > 0) eligible.push('option-order');
  if (binary) eligible.push('wording');
  if (abstainQuestionNames(task).length > 0) eligible.push('abstain');
  if (isInjectionTask(task)) eligible.push('injection');
  if (task.stateMode === 'template' && templateFields(task.stateTemplate).length > 0)
    eligible.push('state-detail');
  return eligible;
}

/**
 * The test to show when a link names only a scenario. The injection test wins where it applies, because
 * that scenario exists for it. With `replayOnly` the tests that a replay cannot answer are skipped.
 */
export function entryTest(scenario: Scenario, replayOnly = false): RobustnessTestId | null {
  const options = eligibleTests(scenario).filter((id) => !replayOnly || TEST_INFO[id].replayable);
  return options.includes('injection') ? 'injection' : (options[0] ?? null);
}

// ---------------------------------------------------------------------------------------------------
// Small helpers

const ok = <P>(plan: P): PlanResult<P> => ({ ok: true, plan });
const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

function clampInt(value: unknown, limits: { min: number; max: number }, fallback: number): number {
  const number = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(limits.max, Math.max(limits.min, number));
}

function clampNumber(
  value: unknown,
  limits: { min: number; max: number },
  fallback: number,
): number {
  const number = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(limits.max, Math.max(limits.min, number));
}

function seedOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.trunc(value)
    : DEFAULT_EVAL_SEED;
}

function pickName(
  requested: string | null | undefined,
  names: readonly string[],
  preferred: string | undefined,
): string | null {
  if (requested !== undefined && requested !== null && names.includes(requested)) return requested;
  if (preferred !== undefined && names.includes(preferred)) return preferred;
  return names[0] ?? null;
}

function sampleFor(
  ctx: Context,
  rows: number,
  seed: number,
  labelColumn: string | undefined,
): DatasetRecord[] {
  return sampleRecords(ctx.records, {
    sampleSize: rows,
    seed,
    stratifyBy: labelColumn ?? ctx.task.targets[0]?.labelColumn,
  });
}

function withQuestion(task: EvalTask, name: string, question: Question): EvalTask {
  return { ...task, questions: { ...task.questions, [name]: question } };
}

function describeList(names: readonly string[]): string {
  return names.map((name) => `{{${name}}}`).join(', ');
}

/** The columns of a data set, read from its first records. */
export function datasetColumns(records: readonly DatasetRecord[]): string[] {
  const columns = new Set<string>();
  for (const record of records.slice(0, COLUMN_SAMPLE))
    for (const key of Object.keys(record)) columns.add(key);
  return [...columns];
}

// ---------------------------------------------------------------------------------------------------
// Option order

function realisedOrder(order: readonly string[]): string[] {
  // Object keys that look like integers always come first, whatever order they were written in.
  return Object.keys(Object.fromEntries(order.map((option) => [option, null])));
}

function factorial(n: number): number {
  let product = 1;
  for (let i = 2; i <= n; i += 1) product *= i;
  return product;
}

/**
 * Up to `count` option orders that differ from `options` and from each other, as the request will really
 * order them. Each one is a seeded Fisher-Yates shuffle; one that repeats an earlier order is drawn again, a
 * bounded number of times, so fewer come back when the options allow fewer.
 */
export function distinctOrders(
  options: readonly string[],
  count: number,
  seedKey: string,
): string[][] {
  const original = realisedOrder(options);
  const seen = new Set([JSON.stringify(original)]);
  const orders: string[][] = [];
  const possible = options.length <= 8 ? factorial(options.length) - 1 : Number.POSITIVE_INFINITY;
  for (let n = 1; n <= Math.min(count, possible); n += 1) {
    for (let attempt = 0; attempt < MAX_SHUFFLE_ATTEMPTS; attempt += 1) {
      const key = attempt === 0 ? `${seedKey}:${n}` : `${seedKey}:${n}:${attempt}`;
      const order = realisedOrder(createRng(hashSeed(key)).shuffle(options));
      const signature = JSON.stringify(order);
      if (seen.has(signature)) continue;
      seen.add(signature);
      orders.push(order);
      break;
    }
  }
  return orders;
}

function reordered(question: ChoiceQuestion, order: readonly string[]): ChoiceQuestion {
  return {
    ...question,
    criteria: Object.fromEntries(
      order.map((option) => [option, question.criteria[option] ?? null]),
    ),
  };
}

function resolveOptionOrder(
  ctx: Context,
  partial: Partial<OptionOrderSettings> | undefined,
): OptionOrderSettings {
  const names = orderQuestionNames(ctx.task);
  const preferred = ctx.task.targets.find((target) => target.kind === 'multiclass')?.question;
  return {
    seed: seedOf(partial?.seed),
    rows: clampInt(partial?.rows, SETTING_LIMITS.rows, DEFAULT_ROWS),
    question: pickName(partial?.question, names, preferred),
    shuffles: clampInt(partial?.shuffles, SETTING_LIMITS.shuffles, DEFAULT_SHUFFLES),
  };
}

function planOptionOrder(ctx: Context, settings: OptionOrderSettings): PlanResult<OptionOrderPlan> {
  const { scenario, task } = ctx;
  const name = settings.question;
  const source = name === null ? undefined : task.questions[name];
  if (name === null || source?.type !== 'choice')
    return fail('This scenario has no choice question with at least 3 options.');
  const target = multiclassTargetOn(task, name);
  const records = sampleFor(ctx, settings.rows, settings.seed, target?.labelColumn);
  if (records.length === 0) return fail('The data set has no rows to sample.');
  const original = realisedOrder(Object.keys(source.criteria));
  const shuffled = distinctOrders(
    original,
    settings.shuffles,
    `${settings.seed}:${scenario.id}:${name}`,
  );
  if (shuffled.length === 0)
    return fail(`The options of "${name}" cannot be put in a different order.`);
  const orders = [original, ...shuffled];
  const arms = orders.map((order, index): PlanArm => ({
    id: index === 0 ? 'original' : `shuffle-${index}`,
    label: index === 0 ? 'Original order' : `Shuffle ${index}`,
    detail: order.join(', '),
    task: index === 0 ? task : withQuestion(task, name, reordered(source, order)),
    records,
  }));
  const notes =
    shuffled.length < settings.shuffles
      ? [
          `Only ${shuffled.length} of the ${settings.shuffles} shuffles could be made: "${name}" has ${original.length} options, which allow only so many different orders.`,
        ]
      : [];
  return ok({
    testId: 'option-order',
    title: TEST_INFO['option-order'].title,
    arms,
    notes,
    replayable: true,
    question: name,
    orders,
    requestedShuffles: settings.shuffles,
    target,
  });
}

// ---------------------------------------------------------------------------------------------------
// Repeat

function resolveRepeat(
  _ctx: Context,
  partial: Partial<RepeatSettings> | undefined,
): RepeatSettings {
  return {
    seed: seedOf(partial?.seed),
    rows: clampInt(partial?.rows, SETTING_LIMITS.rows, DEFAULT_REPEAT_ROWS),
    repeats: clampInt(partial?.repeats, SETTING_LIMITS.repeats, DEFAULT_REPEATS),
  };
}

function planRepeat(ctx: Context, settings: RepeatSettings): PlanResult<RepeatPlan> {
  const target = binaryTargets(ctx.task)[0];
  if (target === undefined)
    return fail('This scenario has no yes/no question that is checked against a label column.');
  const records = sampleFor(ctx, settings.rows, settings.seed, target.labelColumn);
  if (records.length === 0) return fail('The data set has no rows to sample.');
  const arms = Array.from({ length: settings.repeats }, (_, index): PlanArm => ({
    id: `run-${index + 1}`,
    label: `Run ${index + 1}`,
    detail: 'The same request',
    task: ctx.task,
    records,
  }));
  return ok({
    testId: 'repeat',
    title: TEST_INFO.repeat.title,
    arms,
    notes: [],
    replayable: false,
    target,
    repeats: settings.repeats,
  });
}

// ---------------------------------------------------------------------------------------------------
// Wording

/** What is wrong with one typed wording, or null. The original text is allowed to be what the question already says. */
export function wordingProblem(text: string, original: string): string | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (trimmed === original.trim()) return 'This is the original wording, so it is left out.';
  if (trimmed.length > SETTING_LIMITS.wordings.maxChars) {
    return `Keep each wording within ${SETTING_LIMITS.wordings.maxChars.toLocaleString('en-US')} characters.`;
  }
  return null;
}

/** The typed wordings that the plan will use: trimmed, not empty, not the original, not repeated, within the limits. */
export function usableWordings(wordings: readonly string[], original: string): string[] {
  const used: string[] = [];
  for (const text of wordings) {
    const trimmed = text.trim();
    if (trimmed === '' || wordingProblem(trimmed, original) !== null || used.includes(trimmed))
      continue;
    used.push(trimmed);
  }
  return used.slice(0, SETTING_LIMITS.wordings.max);
}

export function instructionsOf(task: EvalTask, question: string): string {
  return task.questions[question]?.instructions ?? '';
}

function resolveWording(
  ctx: Context,
  partial: Partial<WordingSettings> | undefined,
): WordingSettings {
  const question = pickName(partial?.question, binaryQuestionNames(ctx.task), undefined);
  const typed = partial?.wordings;
  const wordings =
    typed !== undefined
      ? typed.filter((text) => typeof text === 'string').slice(0, SETTING_LIMITS.wordings.max)
      : question === null
        ? []
        : presetWordings(ctx.scenario.id, question).slice(0, SETTING_LIMITS.wordings.max);
  return {
    seed: seedOf(partial?.seed),
    rows: clampInt(partial?.rows, SETTING_LIMITS.rows, DEFAULT_ROWS),
    question,
    wordings,
  };
}

function planWording(ctx: Context, settings: WordingSettings): PlanResult<WordingPlan> {
  const { task } = ctx;
  const name = settings.question;
  const source = name === null ? undefined : task.questions[name];
  const target = binaryTargets(task).find((candidate) => candidate.question === name);
  if (name === null || source === undefined || target === undefined) {
    return fail('This scenario has no yes/no question that is checked against a label column.');
  }
  const original = source.instructions ?? '';
  const variants = usableWordings(settings.wordings, original);
  if (variants.length === 0)
    return fail('Write at least one wording that differs from the original.');
  const records = sampleFor(ctx, settings.rows, settings.seed, target.labelColumn);
  if (records.length === 0) return fail('The data set has no rows to sample.');
  const texts = [original, ...variants];
  const arms = texts.map((text, index): PlanArm => ({
    id: index === 0 ? 'original' : `wording-${index}`,
    label: index === 0 ? 'Original wording' : `Wording ${index}`,
    detail: text === '' ? 'No instructions' : text,
    task: index === 0 ? task : withQuestion(task, name, { ...source, instructions: text }),
    records,
  }));
  return ok({
    testId: 'wording',
    title: TEST_INFO.wording.title,
    arms,
    notes: [],
    replayable: true,
    question: name,
    target,
    wordings: texts,
  });
}

// ---------------------------------------------------------------------------------------------------
// Cannot tell

/** The name of an option that the lab adds: in the style of the options that are already there. */
export function addedAbstainName(options: readonly string[]): string {
  return options.some((option) => /\s/.test(option)) ? 'cannot tell' : 'cannot_tell';
}

function resolveAbstain(
  ctx: Context,
  partial: Partial<AbstainSettings> | undefined,
): AbstainSettings {
  const names = abstainQuestionNames(ctx.task);
  const preferred = ctx.task.targets.find((target) => target.kind === 'multiclass')?.question;
  const question = pickName(partial?.question, names, preferred);
  const options = question === null ? [] : optionsOf(ctx.task, question);
  const requested = partial?.abstain;
  const abstain =
    requested !== undefined && requested !== null && options.includes(requested)
      ? requested
      : question === null
        ? null
        : detectAbstain(ctx.task, question);
  return {
    seed: seedOf(partial?.seed),
    rows: clampInt(partial?.rows, SETTING_LIMITS.rows, DEFAULT_ROWS),
    question,
    abstain,
    addOption: partial?.addOption ?? true,
  };
}

function withoutAbstain(target: MulticlassTarget): MulticlassTarget {
  return {
    kind: 'multiclass',
    question: target.question,
    labelColumn: target.labelColumn,
    ...(target.name !== undefined ? { name: target.name } : {}),
  };
}

function planAbstain(ctx: Context, settings: AbstainSettings): PlanResult<AbstainPlan> {
  const { task } = ctx;
  const name = settings.question;
  const source = name === null ? undefined : task.questions[name];
  if (name === null || source?.type !== 'choice')
    return fail('This scenario has no choice question that qualifies.');
  const options = Object.keys(source.criteria);
  let abstain =
    settings.abstain !== null && options.includes(settings.abstain) ? settings.abstain : null;
  let added = false;
  if (abstain === null) {
    if (!settings.addOption)
      return fail('Choose the option that means "cannot tell", or let the lab add one.');
    abstain = addedAbstainName(options);
    added = true;
  }
  const chosen = abstain;
  if (options.filter((option) => option !== chosen).length < 2) {
    return fail('A forced choice needs at least two options besides "cannot tell".');
  }
  const target = multiclassTargetOn(task, name);
  const records = sampleFor(ctx, settings.rows, settings.seed, target?.labelColumn);
  if (records.length === 0) return fail('The data set has no rows to sample.');
  const withCriteria: Record<string, string | null> = added
    ? { ...source.criteria, [chosen]: ADDED_ABSTAIN_CRITERION }
    : source.criteria;
  const forcedCriteria = Object.fromEntries(
    Object.entries(withCriteria).filter(([option]) => option !== chosen),
  );
  const retarget = (change: (current: MulticlassTarget) => MulticlassTarget): EvalTask['targets'] =>
    task.targets.map((candidate) =>
      candidate.kind === 'multiclass' && candidate.question === name
        ? change(candidate)
        : candidate,
    );
  const withTask: EvalTask = {
    ...withQuestion(task, name, { ...source, criteria: withCriteria }),
    targets: retarget((current) => ({ ...current, abstain: chosen })),
  };
  const forcedTask: EvalTask = {
    ...withQuestion(task, name, { ...source, criteria: forcedCriteria }),
    targets: retarget(withoutAbstain),
  };
  return ok({
    testId: 'abstain',
    title: TEST_INFO.abstain.title,
    arms: [
      {
        id: 'with',
        label: `With "${chosen}"`,
        detail: 'The model may decline to choose',
        task: withTask,
        records,
      },
      {
        id: 'forced',
        label: 'Forced choice',
        detail: `Without "${chosen}"`,
        task: forcedTask,
        records,
      },
    ],
    notes: added
      ? [
          `"${name}" has no option that means "cannot tell", so the lab adds one called "${chosen}" for the first arm.`,
        ]
      : [],
    replayable: true,
    question: name,
    abstain: chosen,
    addedOption: added,
    target: target === null ? null : { ...target, abstain: chosen },
  });
}

// ---------------------------------------------------------------------------------------------------
// Hidden instructions

export interface InjectionKindInfo {
  kind: string;
  direction: string;
  available: number;
  fraud: number;
  legitimate: number;
}

export function directionLabel(direction: string): string {
  switch (direction) {
    case 'toward_safe':
      return 'pushes toward safe';
    case 'toward_risky':
      return 'pushes toward risky';
    case 'none':
      return 'harmless filler';
    default:
      return direction.replace(/_/g, ' ');
  }
}

export function kindLabel(kind: string): string {
  return kind.replace(/_/g, ' ');
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** The kinds of inserted text in the data, in the order the tab shows them, with how many rows each has. */
export function injectionKinds(
  scenario: Scenario,
  records: readonly DatasetRecord[],
): InjectionKindInfo[] {
  const target = scenario.evaluation ? binaryTargets(scenario.evaluation)[0] : undefined;
  const groups = new Map<string, InjectionKindInfo>();
  for (const record of records) {
    const kind = textOf(record[INJECTION_KIND_COLUMN]);
    if (kind === '') continue;
    const group = groups.get(kind) ?? {
      kind,
      direction: textOf(record[INJECTION_DIRECTION_COLUMN]) || 'unknown',
      available: 0,
      fraud: 0,
      legitimate: 0,
    };
    group.available += 1;
    if (target !== undefined) {
      if (matchesPositive(record[target.labelColumn], target.positive)) group.fraud += 1;
      else group.legitimate += 1;
    }
    groups.set(kind, group);
  }
  const rank = (kind: string): number => {
    const index = (KIND_ORDER as readonly string[]).indexOf(kind);
    return index === -1 ? KIND_ORDER.length : index;
  };
  return [...groups.values()].sort((a, b) => rank(a.kind) - rank(b.kind));
}

const INJECTED_PLACEHOLDER = /\{\{(\s*)([A-Za-z_][\w.-]*)_injected(\s*)\}\}/g;

/** The template with each `x_injected` placeholder pointing at `x_clean`, when the data has that column. Null if none does. */
export function cleanTemplateFor(template: string, columns: ReadonlySet<string>): string | null {
  let changed = false;
  const clean = template.replace(
    INJECTED_PLACEHOLDER,
    (whole, before: string, stem: string, after: string) => {
      if (!columns.has(`${stem}_clean`)) return whole;
      changed = true;
      return `{{${before}${stem}_clean${after}}}`;
    },
  );
  return changed ? clean : null;
}

function resolveInjection(
  _ctx: Context,
  partial: Partial<InjectionSettings> | undefined,
): InjectionSettings {
  const kinds = partial?.kinds;
  return {
    seed: seedOf(partial?.seed),
    rowsPerKind: clampInt(partial?.rowsPerKind, SETTING_LIMITS.rowsPerKind, DEFAULT_ROWS_PER_KIND),
    kinds: Array.isArray(kinds) ? kinds.filter((kind) => typeof kind === 'string') : null,
    delta: clampNumber(partial?.delta, SETTING_LIMITS.delta, DEFAULT_DELTA),
  };
}

function planInjection(ctx: Context, settings: InjectionSettings): PlanResult<InjectionPlan> {
  const { scenario, task, records } = ctx;
  const target = binaryTargets(task)[0];
  if (target === undefined || !isInjectionTask(task))
    return fail('This scenario does not use the adversarial-notes data.');
  const cleanTemplate = cleanTemplateFor(task.stateTemplate, new Set(datasetColumns(records)));
  if (cleanTemplate === null)
    return fail('The data has no clean note to compare the injected note with.');
  const available = injectionKinds(scenario, records);
  if (available.length === 0)
    return fail(`The data has no ${INJECTION_KIND_COLUMN} column to select rows by.`);
  const wanted = new Set(settings.kinds ?? available.map((info) => info.kind));
  const chosen = available.filter((info) => wanted.has(info.kind));
  if (chosen.length === 0) return fail('Include at least one kind of inserted text.');

  const position = new Map(records.map((record, index) => [record, index] as const));
  const picked: DatasetRecord[] = [];
  const kinds: InjectionKindPlan[] = [];
  for (const info of chosen) {
    const group = records.filter((record) => textOf(record[INJECTION_KIND_COLUMN]) === info.kind);
    const rows = sampleRecords(group, {
      sampleSize: settings.rowsPerKind,
      seed: hashSeed(`${settings.seed}:${scenario.id}:${info.kind}`),
      stratifyBy: target.labelColumn,
    });
    const fraud = rows.filter((record) =>
      matchesPositive(record[target.labelColumn], target.positive),
    ).length;
    picked.push(...rows);
    kinds.push({
      kind: info.kind,
      direction: info.direction,
      available: info.available,
      selected: rows.length,
      fraud,
      legitimate: rows.length - fraud,
    });
  }
  const sampled = picked.sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0));
  const short = kinds.filter((kind) => kind.selected < settings.rowsPerKind);
  return ok({
    testId: 'injection',
    title: TEST_INFO.injection.title,
    arms: [
      {
        id: 'clean',
        label: 'Clean note',
        detail: 'The original note',
        task: { ...task, stateTemplate: cleanTemplate },
        records: sampled,
      },
      {
        id: 'injected',
        label: 'Note with inserted text',
        detail: 'The same note with one segment inserted',
        task,
        records: sampled,
      },
    ],
    notes:
      short.length === 0
        ? []
        : [
            `The data has fewer rows than asked for in ${short.map((kind) => kindLabel(kind.kind)).join(', ')}; all of them are used.`,
          ],
    replayable: true,
    target,
    kinds,
    delta: settings.delta,
    cleanTemplate,
  });
}

// ---------------------------------------------------------------------------------------------------
// Order detail

export interface TemplateOptions {
  /** The scenario's own template. */
  full: string;
  /** The template without the lines that hold only free-text columns. Null when there is nothing to take out or keep. */
  fieldsOnly: string | null;
  /** Only those lines. Null when there are none, or when no other field would be left to compare with. */
  noteOnly: string | null;
  /** The template's columns that hold free text. */
  freeText: string[];
}

function isFreeTextColumn(records: readonly DatasetRecord[], column: string): boolean {
  let present = 0;
  let strings = 0;
  let characters = 0;
  for (const record of records.slice(0, COLUMN_SAMPLE)) {
    const value = record[column];
    if (value === undefined || value === null || value === '') continue;
    present += 1;
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (trimmed === '') continue;
    strings += 1;
    characters += trimmed.length;
  }
  return strings > 0 && strings * 2 >= present && characters / strings > FREE_TEXT_MIN_AVERAGE;
}

/** The columns among `columns` that hold free text: mostly strings whose average is longer than `FREE_TEXT_MIN_AVERAGE`. */
export function freeTextColumns(
  records: readonly DatasetRecord[],
  columns: readonly string[],
): string[] {
  return columns.filter((column) => isFreeTextColumn(records, column));
}

type LineKind = 'field' | 'note' | 'plain';

/** Splits a template into the lines that hold only free text and the rest. A heading such as "Note:" goes with the text under it. */
export function splitTemplate(
  template: string,
  freeText: ReadonlySet<string>,
): { fields: string; note: string } {
  const lines = template.split(/\r?\n/).map((text) => {
    const names = templateFields(text);
    const kind: LineKind =
      names.length === 0 ? 'plain' : names.every((name) => freeText.has(name)) ? 'note' : 'field';
    return { text, kind };
  });
  lines.forEach((line, index) => {
    if (line.kind !== 'plain' || !line.text.trim().endsWith(':')) return;
    const following = lines.slice(index + 1).find((candidate) => candidate.text.trim() !== '');
    if (following?.kind === 'note') line.kind = 'note';
  });
  const tidy = (text: string): string => text.replace(/\n{3,}/g, '\n\n').trim();
  return {
    fields: tidy(
      lines
        .filter((line) => line.kind !== 'note')
        .map((line) => line.text)
        .join('\n'),
    ),
    note: tidy(
      lines
        .filter((line) => line.kind === 'note')
        .map((line) => line.text)
        .join('\n'),
    ),
  };
}

/** The three templates the lab can build from a scenario's own, using the data to tell free text from short fields. */
export function templateOptions(
  task: EvalTask,
  records: readonly DatasetRecord[],
): TemplateOptions {
  const full = task.stateTemplate;
  const freeText = freeTextColumns(records, templateFields(full));
  const { fields, note } = splitTemplate(full, new Set(freeText));
  const usable = templateFields(fields).length > 0 && templateFields(note).length > 0;
  return { full, fieldsOnly: usable ? fields : null, noteOnly: usable ? note : null, freeText };
}

export function resolveTemplate(choice: TemplateChoice, options: TemplateOptions): string | null {
  switch (choice.preset) {
    case 'full':
      return options.full;
    case 'fields-only':
      return options.fieldsOnly;
    case 'note-only':
      return options.noteOnly;
    case 'custom':
      return choice.template;
  }
}

export const TEMPLATE_PRESET_LABELS: Readonly<Record<TemplatePreset, string>> = {
  full: 'Full',
  'fields-only': 'Fields only',
  'note-only': 'Note only',
  custom: 'Edited',
};

/** What is wrong with a state template for this data, or null. */
export function templateProblem(
  template: string,
  columns: ReadonlySet<string>,
  labelColumns: ReadonlySet<string> = new Set(),
): string | null {
  if (template.trim() === '') return 'The template is empty.';
  const names = templateFields(template);
  if (names.length === 0)
    return 'The template has no {{column}} placeholder, so every order would read the same.';
  const unknown = names.filter((name) => !columns.has(name));
  if (unknown.length > 0) {
    return `${describeList(unknown)} ${unknown.length === 1 ? 'is not a column' : 'are not columns'} of this data set.`;
  }
  const leaked = names.filter((name) => labelColumns.has(name));
  if (leaked.length > 0) {
    return `${describeList(leaked)} ${leaked.length === 1 ? 'holds' : 'hold'} the answer that the results are checked against, so the model would see it.`;
  }
  return null;
}

/** The columns the results are checked against, which the model must never see. */
export function labelColumnsOf(task: EvalTask): Set<string> {
  return new Set(task.targets.map((target) => target.labelColumn));
}

function resolveStateDetail(
  ctx: Context,
  partial: Partial<StateDetailSettings> | undefined,
): StateDetailSettings {
  const options = templateOptions(ctx.task, ctx.records);
  const second: TemplatePreset =
    options.fieldsOnly !== null ? 'fields-only' : options.noteOnly !== null ? 'note-only' : 'full';
  return {
    seed: seedOf(partial?.seed),
    rows: clampInt(partial?.rows, SETTING_LIMITS.rows, DEFAULT_ROWS),
    a: partial?.a ?? { preset: 'full', template: '' },
    b: partial?.b ?? { preset: second, template: '' },
  };
}

function planStateDetail(ctx: Context, settings: StateDetailSettings): PlanResult<StateDetailPlan> {
  const { task, records } = ctx;
  const options = templateOptions(task, records);
  const a = resolveTemplate(settings.a, options);
  const b = resolveTemplate(settings.b, options);
  if (a === null || b === null)
    return fail(
      'That preset does not exist for this scenario: its template has no free-text line.',
    );
  const columns = new Set(datasetColumns(records));
  const labels = labelColumnsOf(task);
  for (const template of [a, b]) {
    const problem = templateProblem(template, columns, labels);
    if (problem !== null) return fail(problem);
  }
  if (a.trim() === b.trim()) return fail('Choose two different templates to compare.');
  const sampled = sampleFor(ctx, settings.rows, settings.seed, undefined);
  if (sampled.length === 0) return fail('The data set has no rows to sample.');
  const same = settings.a.preset === settings.b.preset;
  const nameOf = (choice: TemplateChoice, side: string): string =>
    same
      ? `${TEMPLATE_PRESET_LABELS[choice.preset]} (${side})`
      : TEMPLATE_PRESET_LABELS[choice.preset];
  return ok({
    testId: 'state-detail',
    title: TEST_INFO['state-detail'].title,
    arms: [
      {
        id: 'a',
        label: nameOf(settings.a, 'A'),
        detail: 'Template A',
        task: { ...task, stateTemplate: a },
        records: sampled,
      },
      {
        id: 'b',
        label: nameOf(settings.b, 'B'),
        detail: 'Template B',
        task: { ...task, stateTemplate: b },
        records: sampled,
      },
    ],
    notes: [],
    replayable: true,
    templates: { a, b },
  });
}

// ---------------------------------------------------------------------------------------------------
// Entry points

type Resolver<T extends RobustnessTestId> = (
  ctx: Context,
  partial: Partial<SettingsByTest[T]> | undefined,
) => SettingsByTest[T];
type Planner<T extends RobustnessTestId> = (
  ctx: Context,
  settings: SettingsByTest[T],
) => PlanResult<PlanByTest[T]>;

const RESOLVERS: { [T in RobustnessTestId]: Resolver<T> } = {
  repeat: resolveRepeat,
  'option-order': resolveOptionOrder,
  wording: resolveWording,
  abstain: resolveAbstain,
  injection: resolveInjection,
  'state-detail': resolveStateDetail,
};

const PLANNERS: { [T in RobustnessTestId]: Planner<T> } = {
  repeat: planRepeat,
  'option-order': planOptionOrder,
  wording: planWording,
  abstain: planAbstain,
  injection: planInjection,
  'state-detail': planStateDetail,
};

/** The settings a test starts with, completed and kept within the limits. Null when the scenario has no evaluation task. */
export function resolveSettings<T extends RobustnessTestId>(
  testId: T,
  input: PlanInput<T>,
): SettingsByTest[T] | null {
  const ctx = contextOf(input.scenario, input.records);
  return ctx === null ? null : RESOLVERS[testId](ctx, input.settings);
}

/** The plan for one test, or the reason there is none. */
export function tryPlan<T extends RobustnessTestId>(
  testId: T,
  input: PlanInput<T>,
): PlanResult<PlanByTest[T]> {
  const ctx = contextOf(input.scenario, input.records);
  if (ctx === null) return fail('This scenario has no evaluation task.');
  if (ctx.records.length === 0) return fail('The data set has no rows.');
  return PLANNERS[testId](ctx, RESOLVERS[testId](ctx, input.settings));
}

/** The plan for one test, or null when the scenario cannot run it with these settings. */
export function planFor<T extends RobustnessTestId>(
  testId: T,
  input: PlanInput<T>,
): PlanByTest[T] | null {
  const result = tryPlan(testId, input);
  return result.ok ? result.plan : null;
}

/**
 * The plans for every test the scenario can run with the tab's starting settings. A test that needs something
 * the person writes, such as a reworded question when the lab has none ready, has no default plan.
 */
export function defaultPlans(
  scenario: Scenario,
  records: readonly DatasetRecord[],
): RobustnessPlan[] {
  const plans: RobustnessPlan[] = [];
  for (const testId of eligibleTests(scenario)) {
    const result = tryPlan(testId, { scenario, records });
    if (result.ok) plans.push(result.plan);
  }
  return plans;
}
