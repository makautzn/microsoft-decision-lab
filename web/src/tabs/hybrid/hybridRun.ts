import { useSyncExternalStore } from 'react';
import {
  DEFAULT_EVAL_CONCURRENCY,
  DEFAULT_EVAL_SEED,
  type DatasetRecord,
  type EvalTask,
  type LabMode,
  type Price,
  type RunConfig,
  type SavedRun,
} from '@shared/index';
import type { LabClient } from '../../api/client';
import { runEvaluation, type EvaluationOutcome, type RunProgress } from '../../eval/runEvaluation';
import { concurrencyCeiling } from '../../eval/runSettings';
import { addRun } from '../../eval/runStore';
import type { PoolClock } from '../../lib/pool';
import {
  ASK_NOW,
  STEP_NAMES,
  chatStepSkipped,
  choiceValue,
  type ResolvedSource,
  type SourceChoice,
  type StepFinish,
  type StepId,
} from './hybridPlan';
import { DEFAULT_CHAT_LABEL, runLlmEvaluation } from './llmRun';
import { restrictToRows, wantedOrders } from './runChoice';

/**
 * Runs the two sides of the comparison, Decision and then the chat model, and keeps what came of it. It lives
 * outside React so that a run carries on when the tab is left, and its result is waiting on return, as it does
 * in the Evaluate tab. The runs that were answered are also added to the run history.
 */

export interface ActiveStep {
  step: StepId;
  counts: RunProgress;
  cancelling: boolean;
}

/** How the last run ended. `serial` changes with each run, so an announcement is made once. */
export interface FinishedRuns {
  serial: number;
  /** The steps that ran. Empty when both sides came from saved runs. */
  steps: readonly StepFinish[];
  /** Why the chat model was not asked, when it was not. */
  skipped: string | null;
}

export interface SuggestedBands {
  review: number;
  hold: number;
}

/** The two runs on the same orders, with what the results below need to know about where they came from. */
export interface ComparedRuns {
  scenarioId: string;
  scenarioTitle: string;
  task: EvalTask;
  suggestedBands: SuggestedBands | null;
  orders: number;
  decision: SavedRun | null;
  chat: SavedRun | null;
}

export interface HybridRunState {
  active: ActiveStep | null;
  last: FinishedRuns | null;
  pair: ComparedRuns | null;
  decisionChoice: SourceChoice;
  chatChoice: SourceChoice;
}

function initialState(): HybridRunState {
  return { active: null, last: null, pair: null, decisionChoice: ASK_NOW, chatChoice: ASK_NOW };
}

let state: HybridRunState = initialState();
let controller: AbortController | null = null;
/** Changes when the store is reset, so a run that outlives a reset does not write into the new state. */
let epoch = 0;
/** Counts the runs that ended. It never goes back, so a page that remembers the last one it announced is never fooled. */
let finished = 0;
const listeners = new Set<() => void>();

function update(patch: Partial<HybridRunState>): void {
  state = { ...state, ...patch };
  for (const listener of [...listeners]) listener();
}

export const getHybridRunState = (): HybridRunState => state;

export function subscribeHybridRun(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Re-renders only when the selected value changes. The selector must pick a field of the state, not build a new object. */
export function useHybridRun<T>(select: (current: HybridRunState) => T): T {
  return useSyncExternalStore(
    subscribeHybridRun,
    () => select(state),
    () => select(state),
  );
}

/** Aborts a run and puts everything back to the start. Used by tests. */
export function resetHybridRun(): void {
  controller?.abort();
  controller = null;
  epoch += 1;
  state = initialState();
  for (const listener of [...listeners]) listener();
}

/** Picks where one side's answers come from: asking the model, or a saved run. */
export function chooseSource(step: StepId, choice: SourceChoice): void {
  if (step === 'decision') {
    if (choiceValue(choice) !== choiceValue(state.decisionChoice))
      update({ decisionChoice: choice });
  } else if (choiceValue(choice) !== choiceValue(state.chatChoice)) {
    update({ chatChoice: choice });
  }
}

export interface HybridRunInput {
  client: Pick<LabClient, 'decide' | 'llm'>;
  mode: LabMode;
  /** The server's limit on requests at once. */
  maxConcurrency: number;
  scenario: { id: string; title: string; suggestedBands: SuggestedBands | null };
  task: EvalTask;
  /** The orders to compare, in the order they are asked. Both models are asked about exactly these. */
  records: readonly DatasetRecord[];
  decision: ResolvedSource;
  chat: ResolvedSource;
  decisionPrice: Price | null;
  chatPrice: Price | null;
  systemPrompt: string;
  /** Left to the server's default when null. */
  maxOutputTokens: number | null;
  /** Stops the chat-model step once its spend reaches this many US dollars. Needs a chat-model price. */
  budgetUsd: number | null;
  /** Replaced in tests. */
  now?: () => number;
  clock?: PoolClock;
}

export type HybridRunResult = { started: true } | { started: false; reason: string };

const PROGRESS_INTERVAL_MS = 100;

const emptyCounts = (total: number): RunProgress => ({
  total,
  done: 0,
  answered: 0,
  failed: 0,
  recordingMisses: 0,
  notSent: 0,
  inputTokens: 0,
  outputTokens: 0,
  spentUsd: null,
});

type StepOutcome = Pick<
  EvaluationOutcome,
  'run' | 'stopReason' | 'stopCode' | 'counts' | 'firstError'
>;

function finishOf(step: StepId, outcome: StepOutcome, budgetUsd: number | null): StepFinish {
  return {
    step,
    runId: outcome.counts.answered > 0 ? outcome.run.id : null,
    stopReason: outcome.stopReason,
    stopCode: outcome.stopCode,
    counts: outcome.counts,
    budgetUsd,
    firstError: outcome.firstError,
  };
}

/** A step that went through every order and answered all of them. */
const isClean = (outcome: StepOutcome): boolean =>
  outcome.stopReason === null && outcome.counts.failed === 0 && outcome.counts.answered > 0;

/**
 * Runs Decision, then the chat model, over the same orders. A side that comes from a saved run is not asked.
 * Both runs are kept for the results below: a chat-model run with no usable answer is kept too, because the
 * health table says why, but one that stopped on a connection failure is not, because the notice says all
 * there is to say.
 */
export async function startHybridRun(input: HybridRunInput): Promise<HybridRunResult> {
  if (state.active) return { started: false, reason: 'A run is already in progress.' };
  const { decision, chat } = input;
  if (decision.kind === 'none' || chat.kind === 'none') {
    return { started: false, reason: "Choose where each model's answers come from first." };
  }
  const wanted = wantedOrders(input.task, input.records);
  const total = wanted.length;
  if (total === 0) return { started: false, reason: 'There are no orders to compare yet.' };

  const own = new AbortController();
  controller = own;
  const runEpoch = epoch;
  const live = (): boolean => epoch === runEpoch;
  const now = input.now ?? Date.now;
  const config: RunConfig = {
    concurrency: Math.min(DEFAULT_EVAL_CONCURRENCY, concurrencyCeiling(input.maxConcurrency)),
    requestsPerMinute: null,
    sampleSize: null,
    seed: DEFAULT_EVAL_SEED,
    wallMs: null,
  };

  let lastPush = Number.NEGATIVE_INFINITY;
  const begin = (step: StepId): ((counts: RunProgress) => void) => {
    lastPush = Number.NEGATIVE_INFINITY;
    update({ active: { step, counts: emptyCounts(total), cancelling: own.signal.aborted } });
    return (counts) => {
      const at = now();
      if (!live() || !state.active || at - lastPush < PROGRESS_INTERVAL_MS) return;
      lastPush = at;
      update({ active: { ...state.active, counts } });
    };
  };

  const steps: StepFinish[] = [];
  /** Runs made now that answered something, in the order they were made. */
  const fresh: SavedRun[] = [];
  let decisionRun: SavedRun | null = null;
  let chatRun: SavedRun | null = null;
  let skipped: string | null = null;
  /** The Decision run to reuse next time, when this one covered every order without a failure. */
  let reuse: string | null = null;

  if (state.last) update({ last: null });

  if (decision.kind === 'saved') {
    decisionRun = restrictToRows(decision.run, wanted);
  } else {
    const outcome = await runEvaluation({
      client: input.client,
      task: input.task,
      records: input.records,
      mode: input.mode,
      config,
      label: STEP_NAMES.decision,
      scenarioId: input.scenario.id,
      ...(input.decisionPrice ? { price: input.decisionPrice } : {}),
      signal: own.signal,
      onProgress: begin('decision'),
      ...(input.now ? { now: input.now } : {}),
      ...(input.clock ? { clock: input.clock } : {}),
    });
    if (!live()) return { started: true };
    steps.push(finishOf('decision', outcome, null));
    if (outcome.counts.answered > 0) {
      decisionRun = outcome.run;
      fresh.push(outcome.run);
      if (isClean(outcome)) reuse = outcome.run.id;
    }
  }

  if (chat.kind === 'saved') {
    chatRun = restrictToRows(chat.run, wanted);
  } else {
    skipped = chatStepSkipped(steps.find((step) => step.step === 'decision') ?? null);
    if (skipped === null) {
      const budgetUsd = input.chatPrice ? input.budgetUsd : null;
      const outcome = await runLlmEvaluation({
        client: input.client,
        task: input.task,
        records: input.records,
        config,
        label: DEFAULT_CHAT_LABEL,
        systemPrompt: input.systemPrompt,
        maxOutputTokens: input.maxOutputTokens,
        ...(input.chatPrice ? { price: input.chatPrice } : {}),
        budgetUsd,
        signal: own.signal,
        onProgress: begin('chat'),
        ...(input.now ? { now: input.now } : {}),
        ...(input.clock ? { clock: input.clock } : {}),
      });
      if (!live()) return { started: true };
      steps.push(finishOf('chat', outcome, budgetUsd));
      const connectionFailed =
        outcome.stopReason === 'fatal_errors' && outcome.counts.answered === 0;
      if (outcome.run.rows.length > 0 && !connectionFailed) chatRun = outcome.run;
      if (outcome.counts.answered > 0) fresh.push(outcome.run);
    }
  }

  if (controller === own) controller = null;
  // The chat model goes in first, so that Decision's run is the one the Evaluate tab shows.
  for (const run of [...fresh].reverse()) addRun(run);

  const pair: ComparedRuns | null =
    decisionRun || chatRun
      ? {
          scenarioId: input.scenario.id,
          scenarioTitle: input.scenario.title,
          task: input.task,
          suggestedBands: input.scenario.suggestedBands,
          orders: total,
          decision: decisionRun,
          chat: chatRun,
        }
      : state.pair;
  finished += 1;
  update({
    active: null,
    last: { serial: finished, steps, skipped },
    pair,
    ...(reuse ? { decisionChoice: { kind: 'saved', runId: reuse } as const } : {}),
  });
  return { started: true };
}

/** Stops starting rows. The ones already sent finish, and then the run ends with what it has. */
export function cancelHybridRun(): void {
  if (!controller) return;
  controller.abort();
  if (state.active && !state.active.cancelling)
    update({ active: { ...state.active, cancelling: true } });
}
