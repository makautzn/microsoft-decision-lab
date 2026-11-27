import {
  costOfTokens,
  percentile,
  rates,
  targetPoints,
  type BinaryTarget,
  type Confusion,
  type EvalRow,
  type EvalTask,
  type Price,
  type Rates,
  type Usage,
} from '@shared/index';
import { formatInteger, formatPercent, plural } from '../../format';

/**
 * Escalation: Decision answers the clear orders and the chat model sees only the uncertain ones. This module
 * replays that arrangement over two finished runs on the same rows. It measures nothing new, so the numbers
 * are only as good as the two runs, and the thresholds are the business's choice, not the lab's.
 */

export interface Bands {
  /** Decision scores below this are decided "no". */
  low: number;
  /** Decision scores at or above this are decided "yes". Scores from `low` up to this go to the chat model. */
  high: number;
}

export const DEFAULT_BANDS: Readonly<Bands> = { low: 0.3, high: 0.7 };

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Starts from the scenario's review and hold bands when it has them (review is the low bound, hold the high one). */
export function bandsFromScenario(suggested?: { review: number; hold: number } | null): Bands {
  if (!suggested || !Number.isFinite(suggested.review) || !Number.isFinite(suggested.hold))
    return { ...DEFAULT_BANDS };
  const low = clamp01(suggested.review);
  const high = clamp01(suggested.hold);
  return low <= high ? { low, high } : { low: high, high: low };
}

/** Sets one bound and pushes the other along when they would cross, so `low <= high` always holds. */
export function setBand(bands: Bands, which: keyof Bands, value: number): Bands {
  if (!Number.isFinite(value)) return bands;
  const next = clamp01(value);
  return which === 'low'
    ? { low: next, high: Math.max(bands.high, next) }
    : { low: Math.min(bands.low, next), high: next };
}

/** The binary target the cascade works on: the task's first binary one. Null when the task has none. */
export function cascadeTarget(task: Pick<EvalTask, 'targets'>): BinaryTarget | null {
  return task.targets.find((target): target is BinaryTarget => target.kind === 'binary') ?? null;
}

export interface PairedRow {
  id: string;
  positive: boolean;
  /** Decision's probability for the positive class. */
  decisionScore: number;
  /** The chat model's stated confidence, turned into a probability of the positive class. */
  chatScore: number;
  decisionUsage: Usage | null;
  chatUsage: Usage | null;
  decisionLatencyMs: number | null;
  chatLatencyMs: number | null;
}

export interface Ignored {
  /** Rows only the Decision run has. */
  onlyDecision: number;
  /** Rows only the chat-model run has. */
  onlyChat: number;
  /** Rows in both runs that failed, or could not be scored, in at least one of them. */
  unscored: number;
  /** Rows in both runs whose label disagrees. This happens only when the runs came from different data. */
  differentLabel: number;
  /** Repeats of a row id inside one run. Only the first one is used. */
  duplicate: number;
}

export interface PairedRuns {
  rows: PairedRow[];
  ignored: Ignored;
}

type RunRows = { rows: readonly EvalRow[] };

function indexById(rows: readonly EvalRow[]): { byId: Map<string, EvalRow>; duplicates: number } {
  const byId = new Map<string, EvalRow>();
  let duplicates = 0;
  for (const row of rows) {
    if (byId.has(row.id)) duplicates += 1;
    else byId.set(row.id, row);
  }
  return { byId, duplicates };
}

const finiteOrNull = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

/** Matches the two runs by row id and keeps the rows both scored. Everything else is counted, never guessed. */
export function pairRuns(
  task: EvalTask,
  target: BinaryTarget,
  decisionRun: RunRows,
  chatRun: RunRows,
): PairedRuns {
  const decision = indexById(decisionRun.rows);
  const chat = indexById(chatRun.rows);
  const ignored: Ignored = {
    onlyDecision: 0,
    onlyChat: 0,
    unscored: 0,
    differentLabel: 0,
    duplicate: decision.duplicates + chat.duplicates,
  };
  const rows: PairedRow[] = [];
  for (const [id, decisionRow] of decision.byId) {
    const chatRow = chat.byId.get(id);
    if (!chatRow) {
      ignored.onlyDecision += 1;
      continue;
    }
    const decisionPoint = targetPoints(target, task, [decisionRow])[0];
    const chatPoint = targetPoints(target, task, [chatRow])[0];
    if (!decisionPoint || !chatPoint) {
      ignored.unscored += 1;
      continue;
    }
    if (decisionPoint.positive !== chatPoint.positive) {
      ignored.differentLabel += 1;
      continue;
    }
    rows.push({
      id,
      positive: decisionPoint.positive,
      decisionScore: decisionPoint.score,
      chatScore: chatPoint.score,
      decisionUsage: decisionRow.usage ?? null,
      chatUsage: chatRow.usage ?? null,
      decisionLatencyMs: finiteOrNull(decisionRow.latencyMs),
      chatLatencyMs: finiteOrNull(chatRow.latencyMs),
    });
  }
  for (const id of chat.byId.keys()) if (!decision.byId.has(id)) ignored.onlyChat += 1;
  return { rows, ignored };
}

export type ArmId = 'decision' | 'chat' | 'cascade';

export interface ArmLatency {
  /** The median of the Decision calls this arm makes. Null when the arm makes none or none has a time. */
  decisionMs: number | null;
  /** The median of the chat calls this arm makes. 0 when the arm makes none; null when they have no time. */
  chatMs: number | null;
  /** The two medians added. A rough figure for a sequential cascade, not a measurement. */
  sumMs: number | null;
}

export interface ArmReport {
  id: ArmId;
  confusion: Confusion;
  rates: Rates;
  /** Orders the chat model answers in this arm. */
  chatCalls: number;
  /** `chatCalls` over the matched orders; null when none matched. */
  chatShare: number | null;
  /** Null when a needed price is missing or a needed row has no token counts. */
  costPerThousandUsd: number | null;
  latency: ArmLatency;
}

export interface CascadeReport {
  target: BinaryTarget;
  bands: Bands;
  /** Decision alone flags a score at or above this: halfway between the bands. */
  decisionOnlyThreshold: number;
  matched: number;
  positives: number;
  ignored: Ignored;
  decision: ArmReport;
  chat: ArmReport;
  cascade: ArmReport;
}

export interface CascadeInput {
  task: EvalTask;
  decisionRun: RunRows;
  chatRun: RunRows;
  bands: Bands;
  decisionPrice?: Price | null;
  chatPrice?: Price | null;
}

/** The chat model's answer counts as "yes" from 0.5, the same rule every other view uses for a probability. */
export const CHAT_YES_FROM = 0.5;

type Route = 'no' | 'yes' | 'escalate';

/** Below `low` is "no", `high` and above is "yes", the rest goes to the chat model. Equal bands never escalate. */
export function routeScore(score: number, bands: Bands): Route {
  if (score < bands.low) return 'no';
  if (score >= bands.high) return 'yes';
  return 'escalate';
}

const medianMs = (values: readonly (number | null)[]): number | null =>
  percentile(
    values.filter((value): value is number => value !== null),
    50,
  );

/** The orders each model answers in one arm. A null list means the arm never calls that model. */
interface Calls {
  decision: readonly PairedRow[] | null;
  chat: readonly PairedRow[] | null;
}

function costPerThousand(
  matched: number,
  calls: Calls,
  prices: { decision?: Price | null | undefined; chat?: Price | null | undefined },
): number | null {
  if (matched === 0) return null;
  let total = 0;
  for (const row of calls.decision ?? []) {
    const cost = prices.decision ? costOfTokens(row.decisionUsage, prices.decision) : null;
    if (cost === null) return null;
    total += cost;
  }
  for (const row of calls.chat ?? []) {
    const cost = prices.chat ? costOfTokens(row.chatUsage, prices.chat) : null;
    if (cost === null) return null;
    total += cost;
  }
  return (total / matched) * 1000;
}

function armLatency(calls: Calls): ArmLatency {
  const decisionMs =
    calls.decision === null ? null : medianMs(calls.decision.map((row) => row.decisionLatencyMs));
  // No orders sent to the chat model means no chat time, which is 0 and not unknown.
  const chatMs =
    calls.chat === null
      ? null
      : calls.chat.length === 0
        ? 0
        : medianMs(calls.chat.map((row) => row.chatLatencyMs));
  const unknown =
    (calls.decision !== null && decisionMs === null) || (calls.chat !== null && chatMs === null);
  return { decisionMs, chatMs, sumMs: unknown ? null : (decisionMs ?? 0) + (chatMs ?? 0) };
}

function confusionOf(rows: readonly PairedRow[], flagged: (row: PairedRow) => boolean): Confusion {
  const confusion: Confusion = { tp: 0, fp: 0, tn: 0, fn: 0 };
  for (const row of rows) {
    if (row.positive) confusion[flagged(row) ? 'tp' : 'fn'] += 1;
    else confusion[flagged(row) ? 'fp' : 'tn'] += 1;
  }
  return confusion;
}

/**
 * Three arms over the orders both runs scored: Decision alone, the chat model alone, and the cascade. Cost and
 * latency count only the calls an arm makes. The cost of a reply the chat model gave that could not be used is
 * not in here, because those orders are left out; the health table shows the whole run's spend.
 */
export function analyseCascade(input: CascadeInput): CascadeReport | null {
  const target = cascadeTarget(input.task);
  if (!target) return null;
  const { rows, ignored } = pairRuns(input.task, target, input.decisionRun, input.chatRun);
  const bands =
    input.bands.low <= input.bands.high
      ? input.bands
      : { low: input.bands.high, high: input.bands.low };
  const decisionOnlyThreshold = (bands.low + bands.high) / 2;
  const prices = { decision: input.decisionPrice, chat: input.chatPrice };
  const matched = rows.length;
  const share = (count: number): number | null => (matched > 0 ? count / matched : null);

  const escalated = rows.filter((row) => routeScore(row.decisionScore, bands) === 'escalate');
  const decideCascade = (row: PairedRow): boolean => {
    const route = routeScore(row.decisionScore, bands);
    return route === 'escalate' ? row.chatScore >= CHAT_YES_FROM : route === 'yes';
  };

  const arm = (id: ArmId, confusion: Confusion, calls: Calls): ArmReport => ({
    id,
    confusion,
    rates: rates(confusion),
    chatCalls: calls.chat?.length ?? 0,
    chatShare: share(calls.chat?.length ?? 0),
    costPerThousandUsd: costPerThousand(matched, calls, prices),
    latency: armLatency(calls),
  });

  return {
    target,
    bands,
    decisionOnlyThreshold,
    matched,
    positives: rows.filter((row) => row.positive).length,
    ignored,
    decision: arm(
      'decision',
      confusionOf(rows, (row) => row.decisionScore >= decisionOnlyThreshold),
      {
        decision: rows,
        chat: null,
      },
    ),
    chat: arm(
      'chat',
      confusionOf(rows, (row) => row.chatScore >= CHAT_YES_FROM),
      { decision: null, chat: rows },
    ),
    cascade: arm('cascade', confusionOf(rows, decideCascade), { decision: rows, chat: escalated }),
  };
}

export function ignoredTotal(ignored: Ignored): number {
  return ignored.onlyDecision + ignored.onlyChat + ignored.unscored + ignored.differentLabel;
}

const countOf = (value: number): string => formatInteger(value);

/** Why some orders are left out of the analysis, in words. Null when none is. */
export function describeIgnored(ignored: Ignored): string | null {
  const total = ignoredTotal(ignored);
  const parts: string[] = [];
  if (ignored.unscored > 0) {
    parts.push(
      `${countOf(ignored.unscored)} failed, or could not be scored, in at least one of the runs`,
    );
  }
  const unpaired = ignored.onlyDecision + ignored.onlyChat;
  if (unpaired > 0)
    parts.push(`${countOf(unpaired)} ${unpaired === 1 ? 'is' : 'are'} in only one of the runs`);
  if (ignored.differentLabel > 0) {
    parts.push(
      `${countOf(ignored.differentLabel)} ${ignored.differentLabel === 1 ? 'has' : 'have'} a different label in the two runs`,
    );
  }
  const repeats =
    ignored.duplicate > 0
      ? ` ${plural(ignored.duplicate, 'repeat')} of an order id ${ignored.duplicate === 1 ? 'was' : 'were'} not counted a second time.`
      : '';
  if (total === 0) return repeats === '' ? null : repeats.trim();
  return `${plural(total, 'order')} ${total === 1 ? 'is' : 'are'} left out: ${parts.join('; ')}.${repeats}`;
}

const THRESHOLD_PROBLEM = 'Enter a number from 0 to 100, with at most one decimal place.';

export type ThresholdReading = { ok: true; value: number } | { ok: false; problem: string };

/** A threshold typed as a percentage, read as a probability. A trailing % sign is allowed. */
export function readThreshold(text: string): ThresholdReading {
  const trimmed = text.trim().replace(/\s*%$/, '');
  if (!/^(\d+\.?\d?|\.\d)$/.test(trimmed)) return { ok: false, problem: THRESHOLD_PROBLEM };
  const percent = Number(trimmed);
  if (!(percent >= 0 && percent <= 100)) return { ok: false, problem: THRESHOLD_PROBLEM };
  // Tenths of a percent are whole numbers here, so the probability carries no floating point noise.
  return { ok: true, value: Math.round(percent * 10) / 1000 };
}

/** A probability as the text of a percentage: 0.3 is "30" and 0.125 is "12.5". Two decimals cover a midpoint of two bands. */
export const thresholdText = (probability: number): string =>
  String(Math.round(probability * 10_000) / 100);

const NOTHING_TO_COMPARE = 'No order was scored by both runs, so there is nothing to compare yet.';

/** How many orders the cascade sends to the chat model. The sentence that is read out when a threshold moves. */
export function describeEscalation(report: CascadeReport): string {
  const { matched, cascade } = report;
  if (matched === 0) return NOTHING_TO_COMPARE;
  return `The cascade sends ${countOf(cascade.chatCalls)} of ${countOf(matched)} orders (${formatPercent(cascade.chatShare, 0)}) to the chat model and lets Decision decide the other ${countOf(matched - cascade.chatCalls)}.`;
}

/** One sentence per fact, in plain words and without ranking the arms. */
export function summarizeCascade(report: CascadeReport): string {
  const { matched, cascade, decision, chat } = report;
  if (matched === 0) return NOTHING_TO_COMPARE;
  const flagged = (arm: ArmReport): string =>
    `${countOf(arm.confusion.tp)} of ${plural(report.positives, 'positive order')} with ${plural(arm.confusion.fp, 'false alarm')}`;
  return [
    describeEscalation(report),
    `It flags ${flagged(cascade)}.`,
    `Decision alone at ${thresholdText(report.decisionOnlyThreshold)}% flags ${flagged(decision)}.`,
    `The chat model alone flags ${flagged(chat)}.`,
  ].join(' ');
}
