import type { DatasetRecord, EvalTask, LabErrorCode, LabMode, SavedRun } from '@shared/index';
import { FATAL_STREAK, describeStop } from '../../eval/runEvaluation';
import {
  describeFinish,
  finishIntent,
  type FinishIntent,
  type FinishedRun,
} from '../../eval/runStatus';
import { formatDateTime, formatInteger, plural } from '../../format';
import { DEFAULT_CHAT_LABEL } from './llmRun';
import { isUsable, kindOfRun, runOptions, type RunOption } from './runChoice';

/**
 * The words and choices around a run: where each side's answers come from, what Run will do, and how a step
 * ended. React-free, so it can be tested without a page.
 */

export type StepId = 'decision' | 'chat';

export const STEP_NAMES: Readonly<Record<StepId, string>> = {
  decision: 'Decision',
  chat: DEFAULT_CHAT_LABEL,
};

/** What a person picked for one side: ask the model, or reuse a saved run. */
export type SourceChoice = { kind: 'ask' } | { kind: 'saved'; runId: string };

export const ASK_NOW: SourceChoice = { kind: 'ask' };

const ASK_VALUE = 'ask';
const SAVED_PREFIX = 'run:';

/** The text a select holds for a choice. A saved run's id is prefixed, so no id can be mistaken for "ask". */
export const choiceValue = (choice: SourceChoice): string =>
  choice.kind === 'ask' ? ASK_VALUE : `${SAVED_PREFIX}${choice.runId}`;

export function choiceFromValue(value: string): SourceChoice {
  const runId = value.startsWith(SAVED_PREFIX) ? value.slice(SAVED_PREFIX.length) : '';
  return runId === '' ? ASK_NOW : { kind: 'saved', runId };
}

/** Where one side's answers will come from. */
export type ResolvedSource = { kind: 'ask' } | { kind: 'saved'; run: SavedRun } | { kind: 'none' };

/**
 * What a choice comes to. A saved run counts only while it still has every order. When the model cannot be
 * asked, the first saved run that fits stands in, and when there is none, there is nothing to use.
 */
export function resolveSource(
  chosen: SourceChoice,
  canAsk: boolean,
  options: readonly RunOption[],
): ResolvedSource {
  if (chosen.kind === 'ask' && canAsk) return { kind: 'ask' };
  if (chosen.kind === 'saved') {
    const match = options.find((option) => option.run.id === chosen.runId && isUsable(option));
    if (match) return { kind: 'saved', run: match.run };
  }
  if (canAsk) return { kind: 'ask' };
  const fallback = options.find((option) => isUsable(option));
  return fallback ? { kind: 'saved', run: fallback.run } : { kind: 'none' };
}

/** The select value of what is in use; empty when there is nothing. */
export const resolvedValue = (source: ResolvedSource): string => {
  if (source.kind === 'ask') return ASK_VALUE;
  return source.kind === 'saved' ? choiceValue({ kind: 'saved', runId: source.run.id }) : '';
};

export interface AskAvailability {
  canAsk: boolean;
  /** Why not, in a few words, when it cannot. */
  reason: string | null;
}

export interface SourceOption {
  value: string;
  label: string;
  disabled: boolean;
}

const modeLabel = (mode: SavedRun['mode']): string => (mode === 'live' ? 'Live' : 'Recorded');

/** What tells two runs with the same name apart: how they were answered, how many rows they hold and when they ran. */
export const describeSavedRun = (run: Pick<SavedRun, 'mode' | 'rows' | 'createdAt'>): string =>
  `${modeLabel(run.mode)}, ${plural(run.rows.length, 'row')}, ${formatDateTime(run.createdAt)}`;

function askLabel(step: StepId, mode: LabMode): string {
  if (step === 'chat') return 'Ask the chat model now';
  return mode === 'recorded' ? 'Replay the recorded Decision answers' : 'Ask Decision now';
}

/** The entries of one side's select: ask the model, then each saved run, with those missing orders listed but not selectable. */
export function sourceOptions(
  step: StepId,
  mode: LabMode,
  ask: AskAvailability,
  options: readonly RunOption[],
): SourceOption[] {
  const label = askLabel(step, mode);
  const entries: SourceOption[] = [
    {
      value: ASK_VALUE,
      label: ask.canAsk || !ask.reason ? label : `${label} (${ask.reason})`,
      disabled: !ask.canAsk,
    },
  ];
  for (const option of options) {
    const text = `Use the run “${option.run.label}” (${describeSavedRun(option.run)})`;
    const usable = isUsable(option);
    entries.push({
      value: choiceValue({ kind: 'saved', runId: option.run.id }),
      label: usable
        ? text
        : `${text}, has ${formatInteger(option.covered)} of ${plural(option.total, 'order')}`,
      disabled: !usable,
    });
  }
  return entries;
}

export interface PlanInput {
  /** The orders being compared; 0 while they have not loaded. */
  orders: number;
  mode: LabMode;
  decision: ResolvedSource;
  chat: ResolvedSource;
}

export interface RunPlan {
  /** Why Run cannot start, or null when it can. */
  blocked: string | null;
  /** The Run button's name. */
  label: string;
  /** What Run will do, in a sentence or two. */
  summary: string;
  asksDecision: boolean;
  asksChat: boolean;
}

function blockedReason({ orders, mode, decision, chat }: PlanInput): string | null {
  if (orders <= 0) return 'There are no orders to compare yet.';
  const reasons: string[] = [];
  if (decision.kind === 'none') {
    reasons.push(
      mode === 'live'
        ? 'Decision is not connected. Connect it from the top bar, or choose a saved Decision run.'
        : 'There is no Decision run to use.',
    );
  }
  if (chat.kind === 'none') {
    reasons.push(
      mode === 'live'
        ? 'The chat model is not connected. Connect it above, or choose a saved chat-model run, to compare.'
        : 'Recorded mode replays Decision answers only. Switch to Live to use the chat model, or import a saved chat-model run.',
    );
  }
  return reasons.length > 0 ? reasons.join(' ') : null;
}

function describePlan({ orders, mode, decision, chat }: PlanInput): string {
  const count = plural(orders, 'order');
  const decisionSaved =
    decision.kind === 'saved'
      ? `Decision's answers come from the saved run “${decision.run.label}”.`
      : '';
  const chatSaved =
    chat.kind === 'saved'
      ? `The chat model's answers come from the saved run “${chat.run.label}”.`
      : '';
  if (decision.kind === 'ask' && chat.kind === 'ask') {
    return mode === 'recorded'
      ? `Decision's answers are replayed from the recordings, then the chat model answers the same ${count}.`
      : `Decision answers ${count}, then the chat model answers the same ones.`;
  }
  if (decision.kind === 'ask') {
    const asked =
      mode === 'recorded'
        ? "Decision's answers are replayed from the recordings."
        : `Decision answers ${count}.`;
    return `${asked} ${chatSaved}`.trim();
  }
  if (chat.kind === 'ask') return `The chat model answers ${count}. ${decisionSaved}`.trim();
  if (decision.kind === 'saved' && chat.kind === 'saved')
    return 'Both sides come from saved runs, so nothing is sent.';
  return '';
}

function runLabel({ orders, decision, chat }: PlanInput): string {
  const count = plural(orders, 'order');
  if (decision.kind === 'ask' && chat.kind === 'ask') return `Run on ${count}`;
  if (decision.kind === 'ask') return `Run Decision on ${count}`;
  if (chat.kind === 'ask') return `Run the chat model on ${count}`;
  return 'Compare the saved runs';
}

/** What Run is called and does for the sources in use, or why it cannot be pressed. */
export function planRun(input: PlanInput): RunPlan {
  return {
    blocked: blockedReason(input),
    label: runLabel(input),
    summary: describePlan(input),
    asksDecision: input.decision.kind === 'ask',
    asksChat: input.chat.kind === 'ask',
  };
}

/** One step of a run (Decision, then the chat model) as it ended. */
export interface StepFinish extends FinishedRun {
  step: StepId;
  /** The first failure, to explain a step that answered nothing. */
  firstError: { code: LabErrorCode; message: string } | null;
}

export interface StepNotice {
  intent: FinishIntent;
  title: string;
  text: string;
}

function outcomeWord(finish: StepFinish): string {
  switch (finish.stopReason) {
    case 'cancelled':
      return 'cancelled';
    case 'budget':
      return 'stopped at the budget';
    case 'fatal_errors':
      return 'stopped';
    case null:
      if (finish.runId === null) return 'no answers';
      return finish.counts.failed > 0 ? 'finished with failures' : 'finished';
  }
}

/** The text as a sentence: ends in a full stop unless it already ends in one of the three marks. */
const sentence = (text: string): string => {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
};

/** The one message for a run that stopped on failures that retrying cannot fix. */
function describeFatal(finish: StepFinish): string {
  const kept =
    finish.runId === null
      ? 'No row was answered, so nothing was saved.'
      : 'The rows that were answered are saved in the results below.';
  if (finish.step === 'chat') {
    const stopped = `The run stopped after ${FATAL_STREAK} requests in a row failed`;
    if (finish.stopCode === 'not_configured') {
      return `${stopped}, because the chat model is not connected. Save a connection in the Chat model section, then run again. ${kept}`;
    }
    if (finish.stopCode === 'unauthorized' || finish.stopCode === 'forbidden') {
      return `${stopped}, because the chat model refused the sign-in. Check the key, or the Azure account used for Microsoft Entra, in the Chat model section, then run again. ${kept}`;
    }
  }
  return `${describeStop('fatal_errors', { code: finish.stopCode })} ${kept}`;
}

/** How a step ended, in a title and a few sentences. */
export function describeStep(finish: StepFinish): StepNotice {
  const base =
    finish.stopReason === 'fatal_errors' ? describeFatal(finish) : describeFinish(finish);
  const extra: string[] = [];
  const { recordingMisses, notSent } = finish.counts;
  if (recordingMisses > 0) {
    const one = recordingMisses === 1;
    const marked =
      finish.runId === null ? '' : `, so ${one ? 'it is' : 'they are'} marked as failed`;
    extra.push(
      `${plural(recordingMisses, 'order')} had no recording to replay${marked}. Switch to Live to ask the model about ${one ? 'it' : 'them'}.`,
    );
  }
  if (notSent > 0) {
    extra.push(
      `${plural(notSent, 'order')} ${notSent === 1 ? 'was' : 'were'} not sent because a record lacks a field that the question uses.`,
    );
  }
  // A chat-model run whose replies all failed is still shown in the health table, which counts why.
  if (finish.step === 'chat' && finish.counts.failed > 0 && finish.stopReason !== 'fatal_errors') {
    extra.push('The health table below says why each reply failed.');
  }
  // With no results to look at, the first failure is the one clue there is.
  const stopped = finish.stopReason === 'cancelled' || finish.stopReason === 'fatal_errors';
  if (finish.runId === null && !stopped && recordingMisses === 0 && finish.firstError) {
    extra.push(`First failure: ${sentence(finish.firstError.message)}`);
  }
  return {
    intent: finishIntent(finish),
    title: `${STEP_NAMES[finish.step]}: ${outcomeWord(finish)}`,
    text: [base, ...extra].join(' '),
  };
}

/** Why the chat model was not asked after Decision, or null when it goes ahead. */
export function chatStepSkipped(
  decision: Pick<StepFinish, 'stopReason' | 'runId'> | null,
): string | null {
  if (decision === null) return null;
  if (decision.stopReason === 'cancelled')
    return 'The chat model was not asked, because you cancelled the Decision run.';
  if (decision.stopReason === 'fatal_errors')
    return 'The chat model was not asked, because the Decision run stopped.';
  if (decision.runId === null)
    return 'The chat model was not asked, because Decision answered no order.';
  return null;
}

/** What is said aloud when a run ends: each step as it ended, then why the chat model was not asked, if it was not. */
export function announceFinish(last: {
  steps: readonly StepFinish[];
  skipped: string | null;
}): string {
  const parts = last.steps.map((finish) => {
    const notice = describeStep(finish);
    return `${notice.title}. ${notice.text}`;
  });
  if (last.skipped !== null) parts.push(last.skipped);
  return parts.length > 0
    ? parts.join(' ')
    : 'Both sides came from saved runs, so nothing was sent. The comparison is below.';
}

export interface ImportNote {
  /** The side the run now stands in for, or null when it does not fit the orders being compared. */
  side: StepId | null;
  text: string;
}

/** What to tell someone who has just imported a run: what it is, and whether it can stand in for a side now. */
export function describeImport(
  run: SavedRun,
  task: EvalTask | null,
  chosen: readonly DatasetRecord[],
): ImportNote {
  const side: StepId = kindOfRun(run);
  const name = side === 'chat' ? 'chat-model' : 'Decision';
  const head = `Imported the ${name} run “${run.label}” (${describeSavedRun(run)}).`;
  if (task === null) return { side: null, text: `${head} It is kept with the runs on this page.` };
  const option = runOptions([run], side, task, chosen)[0];
  if (!option) {
    return {
      side: null,
      text: `${head} It asked different questions or used different data from the example shown, so it is not offered here.`,
    };
  }
  if (option.total === 0)
    return { side: null, text: `${head} The orders of the example have not loaded yet.` };
  if (!isUsable(option)) {
    return {
      side: null,
      text: `${head} It has ${formatInteger(option.covered)} of the ${plural(option.total, 'order')} being compared, so it is listed but cannot be used yet. Lower the number of orders, or run again.`,
    };
  }
  return { side, text: `${head} It is selected for the ${name} answers.` };
}
