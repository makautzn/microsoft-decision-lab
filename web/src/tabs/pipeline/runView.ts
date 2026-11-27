import type { SingleRun } from './pipelineStore';
import { STAGE_DEFINITIONS, type StageKind } from './presets';

/** Turns one order's run into the words and segments the page shows. No React or DOM code. */

export const SUMMARY_SEGMENT_ID = 'summary';

export interface RunSegment {
  id: string;
  label: string;
  startMs: number;
  endMs: number;
  tone: 'brand' | 'positive' | 'caution' | 'danger' | 'neutral';
  note?: string;
  skipped?: boolean;
}

const stageName = (kind: StageKind | null): string =>
  kind ? STAGE_DEFINITIONS[kind].name : 'A stage';

/** Why a stage has no answer, in the words the Timeline shows under its label. */
export function notAskedNote(run: Pick<SingleRun, 'status' | 'asked'>, kind: StageKind): string {
  if (run.status === 'cancelled') return 'No answer: the run was cancelled';
  const last = run.asked[run.asked.length - 1];
  if (last?.verdict === 'settled') return `Not asked: settled at ${stageName(last.kind)}`;
  if (last?.verdict === 'unresolved')
    return `Not asked: ${stageName(last.kind)} had no usable answer`;
  return `Not asked: ${stageName(kind)} comes after the stage that ended the run`;
}

/**
 * The stages in the order they were asked, each with the time measured for its call. A stage the order never
 * reached is a skipped segment once the run is over. The investigator summary follows the stages in its own tone.
 */
export function runSegments(
  run: Pick<SingleRun, 'chain' | 'status' | 'asked' | 'summary'>,
): RunSegment[] {
  const segments: RunSegment[] = [];
  let cursor = 0;
  for (const stage of run.chain.stages) {
    if (!stage.enabled) continue;
    const label = stageName(stage.kind);
    const asked = run.asked.find((entry) => entry.kind === stage.kind);
    if (asked) {
      const end = cursor + Math.max(0, asked.latencyMs ?? 0);
      const note =
        asked.verdict === 'unresolved'
          ? 'No usable answer'
          : asked.source === 'recorded'
            ? 'Time from the recording'
            : null;
      segments.push({
        id: stage.kind,
        label,
        startMs: cursor,
        endMs: end,
        tone:
          asked.verdict === 'settled'
            ? 'positive'
            : asked.verdict === 'unresolved'
              ? 'danger'
              : 'brand',
        ...(note ? { note } : {}),
      });
      cursor = end;
    } else if (run.status !== 'running') {
      segments.push({
        id: stage.kind,
        label,
        startMs: cursor,
        endMs: cursor,
        tone: 'neutral',
        skipped: true,
        note: notAskedNote(run, stage.kind),
      });
    }
  }
  if (run.summary.status === 'done' && run.summary.ms !== null) {
    segments.push({
      id: SUMMARY_SEGMENT_ID,
      label: 'Investigator summary',
      startMs: cursor,
      endMs: cursor + Math.max(0, run.summary.ms),
      tone: 'caution',
      note: 'Chat model',
    });
  }
  return segments;
}

/** Where the order ended up, as one sentence; null while the run is still going. */
export function outcomeSentence(run: Pick<SingleRun, 'status' | 'outcome'>): string | null {
  if (run.status === 'cancelled') return 'The run was cancelled before the chain finished.';
  const outcome = run.outcome;
  if (!outcome) return null;
  switch (outcome.status) {
    case 'settled':
      return `${outcome.outcome ?? 'Settled'} at ${stageName(outcome.settledAt)}. No later stage was asked and the order does not reach the investigator queue.`;
    case 'queue':
      return outcome.tag
        ? `Reaches the investigator queue. Priority tag: ${outcome.tag.label}.`
        : 'Reaches the investigator queue. No stage tagged its priority.';
    case 'unresolved':
      return `${stageName(outcome.unresolvedAt)} returned no usable answer, so the order is neither released nor queued.`;
  }
}
