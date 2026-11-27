import {
  costOfTokens,
  latencyStats,
  matchesPositive,
  sum,
  tokenTotals,
  wilsonInterval,
  type Answer,
  type DatasetRecord,
  type Interval,
  type LatencyStats,
  type Price,
  type SavedRun,
  type TokenTotals,
  type Usage,
} from '@shared/index';
import {
  DEFAULT_PRIORITY_LEVELS,
  DEFAULT_ROUTE_OPTION,
  FRAUD_LABEL_COLUMN,
  STAGE_DEFINITIONS,
  isStageKind,
  type PipelinePreset,
  type StageKind,
} from './presets';

/**
 * The chain model and its simulation. A chain asks its enabled stages in order. Each stage either settles the
 * order (it leaves the chain with an outcome and no later stage is asked) or passes it on, and an order that no
 * stage settles reaches the investigator queue. `replayChain` walks saved answers, so thresholds and stage order
 * can change without new calls. Pure: no React, no DOM, and nothing but `@shared/index` and `./presets`.
 */

/* ------------------------------------------------------------------ configuration */

export type RuleDirection = 'atLeast' | 'atMost' | 'below' | 'above';

export const RULE_DIRECTIONS: readonly RuleDirection[] = ['atLeast', 'atMost', 'below', 'above'];

export interface SettleRule {
  /** The option whose probability is read. Only the Route stage uses it. */
  option?: string;
  direction: RuleDirection;
  /** A probability from 0 to 1, or an expected level for the Prioritize stage. */
  threshold: number;
  /** What an order that this rule settles is called, for example "Released". */
  outcome: string;
}

export interface StageConfig {
  kind: StageKind;
  enabled: boolean;
  /** Null means the stage never settles an order. */
  rule: SettleRule | null;
}

export interface ChainConfig {
  /** Every stage of the preset in the order they are asked, switched on or off. The investigator queue comes last. */
  stages: StageConfig[];
  /** Whether a chat model summarises the orders that reach the investigator queue. */
  llmSummary: boolean;
}

export const QUEUE_OUTCOME = 'Investigator queue';
const MAX_OUTCOME_LENGTH = 60;
const MAX_OPTION_LENGTH = 100;
const MAX_STORED_LEVELS = 11;

/** The rule a stage starts with. Prioritize starts without one: it tags each order and settles none. */
export function defaultRule(kind: StageKind): SettleRule | null {
  switch (kind) {
    case 'route':
      return {
        option: DEFAULT_ROUTE_OPTION,
        direction: 'atLeast',
        threshold: 0.7,
        outcome: 'Released',
      };
    case 'prioritize':
      return null;
    case 'guard':
      return { direction: 'below', threshold: 0.3, outcome: 'Released after check' };
  }
}

/** The rule to offer when a person switches a stage's settle rule on. */
export function suggestedRule(kind: StageKind): SettleRule {
  return defaultRule(kind) ?? { direction: 'atMost', threshold: 0.5, outcome: 'Routine' };
}

export function defaultChain(preset: PipelinePreset): ChainConfig {
  return {
    stages: preset.stages.map((kind) => ({ kind, enabled: true, rule: defaultRule(kind) })),
    llmSummary: preset.llmSummary,
  };
}

export interface ThresholdRange {
  min: number;
  max: number;
  step: number;
}

/** What a threshold can be: a probability, or an expected level from 0 to the last level. */
export function thresholdRange(
  kind: StageKind,
  levelCount: number = DEFAULT_PRIORITY_LEVELS.length,
): ThresholdRange {
  return kind === 'prioritize'
    ? { min: 0, max: Math.max(1, Math.floor(levelCount) - 1), step: 0.05 }
    : { min: 0, max: 1, step: 0.01 };
}

const roundTo = (value: number, digits: number): number => {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
};

export function clampThreshold(
  kind: StageKind,
  value: number,
  levelCount: number = DEFAULT_PRIORITY_LEVELS.length,
): number {
  const { min, max } = thresholdRange(kind, levelCount);
  return Math.min(max, Math.max(min, roundTo(Number.isFinite(value) ? value : min, 4)));
}

const replaceStage = (
  chain: ChainConfig,
  kind: StageKind,
  change: (stage: StageConfig) => StageConfig,
): ChainConfig => ({
  ...chain,
  stages: chain.stages.map((stage) => (stage.kind === kind ? change(stage) : stage)),
});

export const setStageEnabled = (
  chain: ChainConfig,
  kind: StageKind,
  enabled: boolean,
): ChainConfig => replaceStage(chain, kind, (stage) => ({ ...stage, enabled }));

/** Switches a stage's settle rule on (with the suggested rule) or off. */
export const setStageSettles = (
  chain: ChainConfig,
  kind: StageKind,
  settles: boolean,
): ChainConfig =>
  replaceStage(chain, kind, (stage) => ({
    ...stage,
    rule: settles ? (stage.rule ?? suggestedRule(kind)) : null,
  }));

/** Changes parts of a stage's settle rule. A stage without a rule is left alone. */
export const patchStageRule = (
  chain: ChainConfig,
  kind: StageKind,
  patch: Partial<SettleRule>,
): ChainConfig =>
  replaceStage(chain, kind, (stage) =>
    stage.rule ? { ...stage, rule: { ...stage.rule, ...patch } } : stage,
  );

export const setLlmSummary = (chain: ChainConfig, llmSummary: boolean): ChainConfig => ({
  ...chain,
  llmSummary,
});

/** Moves a stage one place up (-1) or down (1). A move past either end changes nothing. */
export function moveStage(chain: ChainConfig, kind: StageKind, delta: -1 | 1): ChainConfig {
  const from = chain.stages.findIndex((stage) => stage.kind === kind);
  const to = from + delta;
  const moved = chain.stages[from];
  const swapped = chain.stages[to];
  if (from < 0 || to < 0 || to >= chain.stages.length || !moved || !swapped) return chain;
  const stages = [...chain.stages];
  stages[from] = swapped;
  stages[to] = moved;
  return { ...chain, stages };
}

/** Changes whenever anything that decides what the chain asks or settles changes. */
export function chainSignature(chain: ChainConfig): string {
  return JSON.stringify([
    chain.llmSummary,
    chain.stages.map((stage) => [
      stage.kind,
      stage.enabled,
      stage.rule
        ? [
            stage.rule.option ?? null,
            stage.rule.direction,
            stage.rule.threshold,
            stage.rule.outcome,
          ]
        : null,
    ]),
  ]);
}

export const enabledStages = (chain: ChainConfig): StageConfig[] =>
  chain.stages.filter((stage) => stage.enabled);

/* ------------------------------------------------------------------ reading answers */

export function readSignal(
  kind: StageKind,
  answer: Answer | null | undefined,
  rule?: Pick<SettleRule, 'option'> | null,
): number | null {
  if (!answer || answer.type !== STAGE_DEFINITIONS[kind].answerType) return null;
  switch (answer.type) {
    case 'choice': {
      const option = rule?.option ?? DEFAULT_ROUTE_OPTION;
      const probability = answer.probabilities[option];
      if (typeof probability === 'number' && Number.isFinite(probability)) return probability;
      const confidence = answer.confidence;
      return answer.choice === option && confidence !== null && Number.isFinite(confidence)
        ? confidence
        : null;
    }
    case 'score':
      return Number.isFinite(answer.score) ? answer.score : null;
    case 'noul':
      return Number.isFinite(answer.probability) ? answer.probability : null;
  }
}

export interface LevelTag {
  index: number;
  label: string;
}

/** The level nearest to an expected level, with its name. */
export function nearestLevel(score: number, labels: readonly string[]): LevelTag {
  const top = Math.max(0, labels.length - 1);
  const index = Math.min(top, Math.max(0, Math.round(score)));
  return { index, label: labels[index] ?? `Level ${index}` };
}

/** The priority tag of a score answer: its nearest level. Null for any other answer. */
export function levelTag(
  answer: Answer | null | undefined,
  labels: readonly string[],
): LevelTag | null {
  if (!answer || answer.type !== 'score' || !Number.isFinite(answer.score)) return null;
  const fallback =
    labels.length > 0
      ? labels
      : answer.levels.map((level) => level.label ?? `Level ${level.index}`);
  return nearestLevel(answer.score, fallback);
}

export function crossesRule(
  signal: number,
  rule: Pick<SettleRule, 'direction' | 'threshold'>,
): boolean {
  switch (rule.direction) {
    case 'atLeast':
      return signal >= rule.threshold;
    case 'atMost':
      return signal <= rule.threshold;
    case 'below':
      return signal < rule.threshold;
    case 'above':
      return signal > rule.threshold;
  }
}

export type Verdict = 'settled' | 'passed' | 'unresolved';

export interface SettleDecision {
  verdict: Verdict;
  /** The number the rule looked at; null when the answer could not be read. */
  signal: number | null;
  /** The rule's outcome when the verdict is "settled". */
  outcome: string | null;
}

/** Whether one stage settles an order. A stage without a rule passes every order on, and an unreadable answer is unresolved. */
export function settleDecision(
  kind: StageKind,
  answer: Answer | null | undefined,
  rule: SettleRule | null,
): SettleDecision {
  const signal = readSignal(kind, answer, rule);
  if (signal === null) return { verdict: 'unresolved', signal: null, outcome: null };
  if (rule && crossesRule(signal, rule))
    return { verdict: 'settled', signal, outcome: rule.outcome };
  return { verdict: 'passed', signal, outcome: null };
}

/* ------------------------------------------------------------------ words */

export const percentText = (value: number, digits = 0): string =>
  `${Number((value * 100).toFixed(digits))}%`;

export const levelText = (value: number): string => String(Number(value.toFixed(2)));

const DIRECTION_WORDS: Record<RuleDirection, string> = {
  atLeast: 'is at least',
  atMost: 'is at most',
  below: 'is below',
  above: 'is above',
};

export const directionWords = (direction: RuleDirection): string => DIRECTION_WORDS[direction];

export function thresholdText(kind: StageKind, threshold: number): string {
  return kind === 'prioritize' ? levelText(threshold) : percentText(threshold, 1);
}

/** What a stage's rule reads, in words: "approve", "the expected level" or "needs investigator". */
export function signalSubject(kind: StageKind, rule?: Pick<SettleRule, 'option'> | null): string {
  switch (kind) {
    case 'route':
      return rule?.option ?? DEFAULT_ROUTE_OPTION;
    case 'prioritize':
      return 'the expected level';
    case 'guard':
      return 'needs investigator';
  }
}

export function describeRule(kind: StageKind, rule: SettleRule | null): string {
  if (!rule) return 'No settle rule. Every order is passed on.';
  return `Settle as ${rule.outcome} when ${signalSubject(kind, rule)} ${directionWords(rule.direction)} ${thresholdText(kind, rule.threshold)}`;
}

/** A reading in words: "approve 91%", "expected level 1.4, nearest Soon" or "needs investigator 81%". */
export function signalWords(
  kind: StageKind,
  signal: number | null,
  rule?: Pick<SettleRule, 'option'> | null,
  labels: readonly string[] = DEFAULT_PRIORITY_LEVELS,
): string {
  if (signal === null) return 'No reading';
  switch (kind) {
    case 'route':
      return `${rule?.option ?? DEFAULT_ROUTE_OPTION} ${percentText(signal)}`;
    case 'prioritize':
      return `expected level ${levelText(signal)}, nearest ${nearestLevel(signal, labels).label}`;
    case 'guard':
      return `needs investigator ${percentText(signal)}`;
  }
}

export interface ScreeningReading {
  name: string;
  value: string;
}

/** The readings of the screening steps for the chat model: "route: approve 12%", "priority: High", "needs investigator: 81%". */
export function screeningReadings(
  chain: ChainConfig,
  steps: readonly Pick<ChainStep, 'kind' | 'signal'>[],
  labels: readonly string[] = DEFAULT_PRIORITY_LEVELS,
): ScreeningReading[] {
  const readings: ScreeningReading[] = [];
  for (const step of steps) {
    if (step.signal === null) continue;
    const rule = chain.stages.find((stage) => stage.kind === step.kind)?.rule ?? null;
    switch (step.kind) {
      case 'route':
        readings.push({ name: 'route', value: signalWords('route', step.signal, rule) });
        break;
      case 'prioritize':
        readings.push({ name: 'priority', value: nearestLevel(step.signal, labels).label });
        break;
      case 'guard':
        readings.push({ name: 'needs investigator', value: percentText(step.signal) });
        break;
    }
  }
  return readings;
}

/* ------------------------------------------------------------------ saved answers */

export interface StageError {
  code: string;
  message: string;
}

/** What one stage gave for one order. */
export interface StageReading {
  answer: Answer | null;
  latencyMs: number | null;
  usage: Usage | null;
  error: StageError | null;
}

export interface ReplayRow {
  id: string;
  record: DatasetRecord;
  /** A stage with no entry has no saved answer for this order. */
  stages: Partial<Record<StageKind, StageReading>>;
}

export interface StageRunInput {
  stage: StageKind;
  run: Pick<SavedRun, 'rows'>;
}

/** Joins the saved runs of the stages by row id, in the order the first run lists them. */
export function joinStageRuns(runs: readonly StageRunInput[]): ReplayRow[] {
  const rows = new Map<string, ReplayRow>();
  for (const { stage, run } of runs) {
    const question = STAGE_DEFINITIONS[stage].question;
    for (const row of run.rows) {
      let joined = rows.get(row.id);
      if (!joined) {
        joined = { id: row.id, record: row.record, stages: {} };
        rows.set(row.id, joined);
      }
      joined.stages[stage] = {
        answer: row.answers?.[question] ?? null,
        latencyMs: row.latencyMs ?? null,
        usage: row.usage ?? null,
        error: row.error ? { code: row.error.code, message: row.error.message } : null,
      };
    }
  }
  return [...rows.values()];
}

/** True, false, or null when the order has no usable fraud label. */
export function fraudLabel(record: DatasetRecord): boolean | null {
  const value = record[FRAUD_LABEL_COLUMN];
  if (matchesPositive(value, true)) return true;
  return matchesPositive(value, false) ? false : null;
}

/* ------------------------------------------------------------------ replay */

export type UnresolvedReason = 'error' | 'missing' | 'unreadable';

export interface ChainStep {
  kind: StageKind;
  verdict: Verdict;
  signal: number | null;
  /** The rule's outcome, when this stage settled the order. */
  outcome: string | null;
  latencyMs: number | null;
  usage: Usage | null;
  reason?: UnresolvedReason;
  error?: StageError;
}

export type OrderStatus = 'settled' | 'queue' | 'unresolved';

export interface ChainOutcome {
  id: string;
  record: DatasetRecord;
  /** The stages that were asked, in order. A stage that was not asked has no step. */
  steps: ChainStep[];
  status: OrderStatus;
  settledAt: StageKind | null;
  unresolvedAt: StageKind | null;
  /** The settling rule's outcome, or "Investigator queue"; null for an unresolved order. */
  outcome: string | null;
  /** The priority level the Prioritize stage gave, when it was asked. */
  tag: LevelTag | null;
  /** The order's fraud label, or null without one. */
  fraud: boolean | null;
  /** The sum of the measured times of the stages asked; null for an unresolved order or when none was measured. */
  chainMs: number | null;
}

function walkOrder(
  stages: readonly StageConfig[],
  row: ReplayRow,
  labels: readonly string[],
): ChainOutcome {
  const steps: ChainStep[] = [];
  let tag: LevelTag | null = null;
  let status: OrderStatus = 'queue';
  let settledAt: StageKind | null = null;
  let unresolvedAt: StageKind | null = null;
  let outcome: string | null = QUEUE_OUTCOME;

  for (const stage of stages) {
    const reading = row.stages[stage.kind];
    const answer = reading && !reading.error ? reading.answer : null;
    const decision = settleDecision(stage.kind, answer, stage.rule);
    const measured = { latencyMs: reading?.latencyMs ?? null, usage: reading?.usage ?? null };

    if (decision.verdict === 'unresolved') {
      const reason: UnresolvedReason = reading?.error ? 'error' : answer ? 'unreadable' : 'missing';
      steps.push({
        kind: stage.kind,
        verdict: 'unresolved',
        signal: null,
        outcome: null,
        ...measured,
        reason,
        ...(reading?.error ? { error: reading.error } : {}),
      });
      status = 'unresolved';
      unresolvedAt = stage.kind;
      outcome = null;
      break;
    }

    if (stage.kind === 'prioritize') tag = levelTag(answer, labels) ?? tag;
    steps.push({
      kind: stage.kind,
      verdict: decision.verdict,
      signal: decision.signal,
      outcome: decision.outcome,
      ...measured,
    });
    if (decision.verdict === 'settled') {
      status = 'settled';
      settledAt = stage.kind;
      outcome = decision.outcome;
      break;
    }
  }

  const times = steps.flatMap((step) => (step.latencyMs === null ? [] : [step.latencyMs]));
  return {
    id: row.id,
    record: row.record,
    steps,
    status,
    settledAt,
    unresolvedAt,
    outcome,
    tag,
    fraud: fraudLabel(row.record),
    chainMs: status !== 'unresolved' && times.length > 0 ? sum(times) : null,
  };
}

/**
 * Walks each order through the enabled stages. The walk stops at the first stage that settles the order. A
 * stage that was asked but has an error, no saved answer or an unreadable answer leaves the order unresolved:
 * it is never counted as passed on or settled. With no stage enabled every order reaches the queue.
 */
export function replayChain(
  config: ChainConfig,
  rows: readonly ReplayRow[],
  levelLabels: readonly string[] = DEFAULT_PRIORITY_LEVELS,
): ChainOutcome[] {
  const stages = enabledStages(config);
  return rows.map((row) => walkOrder(stages, row, levelLabels));
}

/* ------------------------------------------------------------------ funnel */

export interface StageBucket {
  /** Orders in: the orders this stage was asked about. */
  ordersIn: number;
  settled: number;
  passedOn: number;
  unresolved: number;
}

export interface StageFunnel extends StageBucket {
  kind: StageKind;
  /** Orders labelled as fraud, in each of the same buckets. */
  fraud: StageBucket;
}

export interface TagCount {
  index: number;
  label: string;
  orders: number;
  fraud: number;
}

export interface QueueSummary {
  orders: number;
  fraud: number;
  /** The queue as a share of the resolved orders; null when none resolved. */
  share: number | null;
  /** The queue by priority level, highest first. */
  byTag: TagCount[];
  /** Queue orders that no Prioritize stage tagged. */
  untagged: { orders: number; fraud: number };
}

export interface FraudSummary {
  /** Resolved orders that carry a fraud label. */
  labelled: number;
  /** Resolved orders labelled as fraud: the denominator of the two counts below. */
  total: number;
  /** Fraud orders that reached the investigator queue. */
  caught: number;
  /** Fraud orders that a stage settled before the queue. */
  releasedEarly: number;
  /** Fraud orders whose path could not be followed to the end. */
  unresolved: number;
  /** A 95% Wilson interval for released early out of the fraud orders; null without any. */
  releasedEarlyInterval: Interval | null;
}

export interface FunnelSummary {
  orders: number;
  /** Orders whose path was followed to the end: settled or in the queue. The figures below cover these. */
  resolved: number;
  unresolved: number;
  settled: number;
  stages: StageFunnel[];
  queue: QueueSummary;
  fraud: FraudSummary;
  /** Decision calls the chain made, and the calls if every enabled stage were asked for every order. */
  calls: { made: number; allStages: number; avoided: number };
  /** The time a chain takes per order, from the measured times of the stages asked. */
  chainMs: LatencyStats | null;
  tokens: TokenTotals;
  /** The tokens at the price, in US dollars; null without a price or without reported usage. */
  costUsd: number | null;
}

export interface FunnelOptions {
  /** The enabled stages in chain order. Without it the stages are read from the steps. */
  stages?: readonly StageKind[];
  price?: Price | null;
}

const emptyBucket = (): StageBucket => ({ ordersIn: 0, settled: 0, passedOn: 0, unresolved: 0 });

function addToBucket(bucket: StageBucket, verdict: Verdict): void {
  bucket.ordersIn += 1;
  if (verdict === 'settled') bucket.settled += 1;
  else if (verdict === 'passed') bucket.passedOn += 1;
  else bucket.unresolved += 1;
}

function stagesSeen(outcomes: readonly ChainOutcome[]): StageKind[] {
  const seen: StageKind[] = [];
  for (const outcome of outcomes) {
    for (const step of outcome.steps) if (!seen.includes(step.kind)) seen.push(step.kind);
  }
  return seen;
}

/**
 * Counts what the replayed chain did. Calls, times and tokens cover the resolved orders only, so an order that
 * could not be followed to the end never counts as passed on, settled or in the queue.
 */
export function summarizeFunnel(
  outcomes: readonly ChainOutcome[],
  labels: readonly string[] = DEFAULT_PRIORITY_LEVELS,
  options: FunnelOptions = {},
): FunnelSummary {
  const kinds = options.stages ?? stagesSeen(outcomes);
  const stages: StageFunnel[] = kinds.map((kind) => ({
    kind,
    ...emptyBucket(),
    fraud: emptyBucket(),
  }));

  const byTag = new Map<number, TagCount>();
  const queue: QueueSummary = {
    orders: 0,
    fraud: 0,
    share: null,
    byTag: [],
    untagged: { orders: 0, fraud: 0 },
  };
  const fraud: FraudSummary = {
    labelled: 0,
    total: 0,
    caught: 0,
    releasedEarly: 0,
    unresolved: 0,
    releasedEarlyInterval: null,
  };
  let settled = 0;
  let unresolved = 0;
  let callsMade = 0;
  const times: number[] = [];
  const usages: (Usage | null)[] = [];

  for (const order of outcomes) {
    const isFraud = order.fraud === true;
    for (const step of order.steps) {
      const stage = stages.find((entry) => entry.kind === step.kind);
      if (!stage) continue;
      addToBucket(stage, step.verdict);
      if (isFraud) addToBucket(stage.fraud, step.verdict);
    }

    if (order.status === 'unresolved') {
      unresolved += 1;
      if (isFraud) fraud.unresolved += 1;
      continue;
    }

    if (order.fraud !== null) fraud.labelled += 1;
    if (isFraud) fraud.total += 1;
    callsMade += order.steps.length;
    if (order.chainMs !== null) times.push(order.chainMs);
    for (const step of order.steps) usages.push(step.usage);

    if (order.status === 'settled') {
      settled += 1;
      if (isFraud) fraud.releasedEarly += 1;
      continue;
    }

    queue.orders += 1;
    if (isFraud) {
      queue.fraud += 1;
      fraud.caught += 1;
    }
    if (order.tag) {
      const entry = byTag.get(order.tag.index) ?? {
        index: order.tag.index,
        label: order.tag.label,
        orders: 0,
        fraud: 0,
      };
      entry.orders += 1;
      if (isFraud) entry.fraud += 1;
      byTag.set(order.tag.index, entry);
    } else {
      queue.untagged.orders += 1;
      if (isFraud) queue.untagged.fraud += 1;
    }
  }

  const resolved = settled + queue.orders;
  queue.share = resolved > 0 ? queue.orders / resolved : null;
  queue.byTag = [...byTag.values()]
    .sort((a, b) => b.index - a.index)
    .map((entry) => ({ ...entry, label: labels[entry.index] ?? entry.label }));
  fraud.releasedEarlyInterval = wilsonInterval(fraud.releasedEarly, fraud.total);

  const tokens = tokenTotals(usages);
  const allStages = kinds.length * resolved;
  return {
    orders: outcomes.length,
    resolved,
    unresolved,
    settled,
    stages,
    queue,
    fraud,
    calls: { made: callsMade, allStages, avoided: allStages - callsMade },
    chainMs: latencyStats(times),
    tokens,
    costUsd:
      options.price && tokens.rows > 0
        ? costOfTokens({ inputTokens: tokens.input, outputTokens: tokens.output }, options.price)
        : null,
  };
}

/* ------------------------------------------------------------------ stored chains */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function cleanText(value: unknown, fallback: string, max: number): string {
  if (typeof value !== 'string') return fallback;
  const text = value.replace(/\s+/g, ' ').trim();
  return text === '' ? fallback : text.slice(0, max);
}

function parseRule(kind: StageKind, value: unknown): SettleRule | null {
  if (value === null) return null;
  if (!isRecord(value)) return defaultRule(kind);
  const fallback = suggestedRule(kind);
  const threshold =
    typeof value.threshold === 'number' && Number.isFinite(value.threshold)
      ? value.threshold
      : fallback.threshold;
  const rule: SettleRule = {
    direction:
      RULE_DIRECTIONS.find((candidate) => candidate === value.direction) ?? fallback.direction,
    threshold: clampThreshold(kind, threshold, MAX_STORED_LEVELS),
    outcome: cleanText(value.outcome, fallback.outcome, MAX_OUTCOME_LENGTH),
  };
  if (kind === 'route')
    rule.option = cleanText(value.option, DEFAULT_ROUTE_OPTION, MAX_OPTION_LENGTH);
  return rule;
}

/**
 * Makes a chain from stored data of any shape: a stage that is not in the preset or is listed twice is dropped,
 * a stage that is missing is added at the end with its defaults, and every rule field is checked.
 */
export function parseChain(value: unknown, preset: PipelinePreset): ChainConfig {
  const base = defaultChain(preset);
  if (!isRecord(value)) return base;
  const stages: StageConfig[] = [];
  const listed = Array.isArray(value.stages) ? (value.stages as unknown[]) : [];
  for (const item of listed) {
    if (!isRecord(item) || !isStageKind(item.kind)) continue;
    const kind = item.kind;
    if (!preset.stages.includes(kind) || stages.some((stage) => stage.kind === kind)) continue;
    stages.push({
      kind,
      enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
      rule: parseRule(kind, item.rule),
    });
  }
  for (const stage of base.stages) {
    if (!stages.some((entry) => entry.kind === stage.kind)) stages.push(stage);
  }
  return {
    stages,
    llmSummary: typeof value.llmSummary === 'boolean' ? value.llmSummary : base.llmSummary,
  };
}
