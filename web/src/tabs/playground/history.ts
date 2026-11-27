import {
  answerHeadline,
  type DecideSuccess,
  type DecisionRequest,
  type LabError,
} from '@shared/index';

/** How many finished runs the Playground keeps. Older runs drop off the end. */
export const HISTORY_LIMIT = 20;

export type RunOutcome = { ok: true; response: DecideSuccess } | { ok: false; error: LabError };

export interface RunRecord {
  id: string;
  /** ISO timestamp of when the run finished. */
  at: string;
  /** What the run was about, for example the example's title. */
  label: string;
  /** The request exactly as it was run, so it can be restored. */
  request: DecisionRequest;
  outcome: RunOutcome;
}

/** Newest first, capped at `HISTORY_LIMIT`. */
export function recordRun(history: readonly RunRecord[], record: RunRecord): RunRecord[] {
  return [record, ...history].slice(0, HISTORY_LIMIT);
}

/** The run with the given id, or null when it is not (or no longer) in the history. */
export function findRun(history: readonly RunRecord[], id: string | null): RunRecord | null {
  return history.find((record) => record.id === id) ?? null;
}

/** A one-line summary of a run: the first answer in question order, or the error message. */
export function describeRun(record: RunRecord): string {
  if (!record.outcome.ok) return record.outcome.error.message;
  const { answers } = record.outcome.response.result;
  const ordered = Object.keys(record.request.questions).filter(
    (name) => answers[name] !== undefined,
  );
  const names = ordered.length > 0 ? ordered : Object.keys(answers);
  const first = names[0];
  const answer = first === undefined ? undefined : answers[first];
  if (!answer) return 'No answers returned';
  const more = names.length - 1;
  return more > 0 ? `${answerHeadline(answer)} · +${more} more` : answerHeadline(answer);
}
