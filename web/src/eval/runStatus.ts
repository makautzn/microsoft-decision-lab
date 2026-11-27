import type { LabErrorCode, LabMode, Price } from '@shared/index';
import { formatInteger, formatUsd, plural } from '../format';
import {
  describeProgress,
  describeStop,
  type RunEstimate,
  type RunProgress,
  type StopReason,
} from './runEvaluation';

/** The words about a run before it starts, while it goes and after it ends. React-free, so they can be tested without a page. */

/** Why a run cannot start for want of a deployment to call. Null in Recorded mode, and in Live mode with a connection. */
export function connectionReason(mode: LabMode, configured: boolean): string | null {
  if (mode === 'live' && !configured)
    return 'Live mode needs a connection. Connect your deployment from the top bar, or switch to Recorded mode.';
  return null;
}

/** What a run will cover and cost, as one sentence. `recordCount` is the whole dataset, of which a sample may run. */
export function describeEstimate(
  estimate: RunEstimate,
  recordCount: number,
  price: Price | null,
): string {
  const covered =
    estimate.rows < recordCount
      ? `${formatInteger(estimate.rows)} of ${plural(recordCount, 'record')}`
      : plural(estimate.rows, 'record');
  const sent = `about ${plural(estimate.estimatedInputTokens, 'input token')}`;
  if (estimate.estimatedUsd === null || price === null)
    return `This run covers ${covered} and sends ${sent}.`;
  return `This run covers ${covered} and sends ${sent}, which costs about ${formatUsd(estimate.estimatedUsd)} at ${formatUsd(price.inputPerMillionUsd)} per million input tokens.`;
}

/** The quarter of the rows that are done: 0, 1, 2 or 3. The end of the run is announced by `describeFinish`. */
export function progressQuarter(progress: Pick<RunProgress, 'done' | 'total'>): number {
  if (progress.total <= 0) return 0;
  return Math.min(3, Math.floor((progress.done / progress.total) * 4));
}

export interface ProgressStep {
  /** Hand this back as `previous` with the next update. */
  quarter: number;
  /** What to announce now, or null when nothing new has happened. */
  text: string | null;
}

/**
 * What to announce for a run for people who cannot see the bar: once when they start watching, then at 25,
 * 50 and 75 percent. `previous` is the `quarter` of the last step, or null for the first one.
 */
export function announceProgress(previous: number | null, progress: RunProgress): ProgressStep {
  const quarter = progressQuarter(progress);
  if (previous === null) {
    const text =
      progress.done === 0
        ? `Run started on ${plural(progress.total, 'row')}.`
        : `Run in progress. ${describeProgress(progress)}.`;
    return { quarter, text };
  }
  if (quarter <= previous) return { quarter: previous, text: null };
  return { quarter, text: `${quarter * 25}% done. ${describeProgress(progress)}.` };
}

export interface FinishedRun {
  /** The id of the saved run; null when no row was answered and nothing was saved. */
  runId: string | null;
  stopReason: StopReason | null;
  stopCode: LabErrorCode | null;
  counts: RunProgress;
  budgetUsd: number | null;
}

export type FinishIntent = 'success' | 'info' | 'warning';

/** How the end of a run is flagged: a cancel is neutral, and anything that stopped early, failed a row or saved nothing needs a look. */
export function finishIntent(
  finished: Pick<FinishedRun, 'runId' | 'stopReason' | 'counts'>,
): FinishIntent {
  if (finished.stopReason === 'cancelled') return 'info';
  if (finished.stopReason !== null || finished.runId === null || finished.counts.failed > 0)
    return 'warning';
  return 'success';
}

/** How a run ended, in a sentence or two: what ran, why it stopped early, and whether it was kept. */
export function describeFinish(finished: FinishedRun): string {
  const { runId, stopReason, stopCode, counts, budgetUsd } = finished;
  const stop = stopReason ? describeStop(stopReason, { budgetUsd, code: stopCode }) : null;
  if (runId === null) {
    if (stopReason === 'cancelled')
      return 'You cancelled the run before any row was answered, so nothing was saved.';
    return [stop, 'No row was answered, so nothing was saved.'].filter(Boolean).join(' ');
  }
  const progress = `${describeProgress(counts)}.`;
  return stop
    ? `${progress} ${stop} Saved in the results below.`
    : `Run finished. ${progress} Saved in the results below.`;
}
