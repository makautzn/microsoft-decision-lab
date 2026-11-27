import type { SavedRun } from '@shared/index';
import { countOf, entityNoun, modeName, type Noun } from '../../eval/results/text';
import { formatDateTime, formatInteger } from '../../format';
import { SMALL_SAMPLE_ROWS } from './defaults';
import type { PointCounts } from './scored';
import { percentWords } from './text';

export interface RunOption {
  id: string;
  label: string;
}

function occurrences(labels: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  return counts;
}

/**
 * The runs as the person reads them in the Run list, for example "Order risk at booking, 100 orders,
 * Recorded replay". Runs that would read the same also get the time they were made, then a number.
 */
export function runOptions(runs: readonly SavedRun[]): RunOption[] {
  const plain = runs.map(
    (run) =>
      `${run.label}, ${countOf(run.rows.length, entityNoun(run.task.datasetId))}, ${modeName(run.mode)}`,
  );
  const plainCounts = occurrences(plain);
  const timed = runs.map((run, index) => {
    const label = plain[index] ?? run.label;
    return (plainCounts.get(label) ?? 0) > 1 ? `${label}, ${formatDateTime(run.createdAt)}` : label;
  });
  const timedCounts = occurrences(timed);
  const numbered = new Map<string, number>();
  return runs.map((run, index) => {
    const label = timed[index] ?? run.label;
    if ((timedCounts.get(label) ?? 0) <= 1) return { id: run.id, label };
    const number = (numbered.get(label) ?? 0) + 1;
    numbered.set(label, number);
    return { id: run.id, label: `${label}, run ${number}` };
  });
}

/** What was scored, and what was left out: "Scored: 98 orders, 26 fraud and 72 legitimate (27 percent fraud in this run). Left out: 2 orders ...". */
export function scoredWords(counts: PointCounts, rowCount: number, noun: Noun): string {
  if (counts.scored === 0)
    return `No ${noun.many} in this run have both a score and a label for this question.`;
  const share =
    counts.prevalence === null ? '' : ` (${percentWords(counts.prevalence, 1)} fraud in this run)`;
  const scored = `Scored: ${countOf(counts.scored, noun)}, ${formatInteger(counts.positives)} fraud and ${formatInteger(counts.negatives)} legitimate${share}.`;
  const left = Math.max(0, rowCount - counts.scored);
  return left > 0
    ? `${scored} Left out: ${countOf(left, noun)} (failed, or no label for this question).`
    : scored;
}

export interface DataNotice {
  /** `blocked` means there is nothing to calculate; `caution` means the numbers work but are rough. */
  kind: 'blocked' | 'caution';
  title: string;
  body: string;
}

/** What to tell the person about the scored orders before any number is shown. */
export function dataNotice(counts: PointCounts, noun: Noun): DataNotice | null {
  if (counts.status === 'no-rows') {
    return {
      kind: 'blocked',
      title: `No scored ${noun.many}`,
      body: `No ${noun.many} in this run have both a score and a label for this question, so there is nothing to turn into decisions. Run the evaluation again, or choose another run.`,
    };
  }
  if (counts.status === 'one-class') {
    const noFraud = counts.positives === 0;
    const consequence = noFraud
      ? 'there is no fraud to catch'
      : `there are no legitimate ${noun.many} to let through`;
    return {
      kind: 'blocked',
      title: `Needs both fraud and legitimate ${noun.many}`,
      body: `Every ${noun.one} scored in this run ${noFraud ? 'is legitimate' : 'is fraud'} (${countOf(counts.scored, noun)} in all), so ${consequence} and there is no way to price a threshold. Choose a run that has both kinds.`,
    };
  }
  if (counts.smallSample) {
    return {
      kind: 'caution',
      title: `Only ${countOf(counts.scored, noun)} scored`,
      body: `Shares and costs from fewer than ${SMALL_SAMPLE_ROWS} ${noun.many} move a lot when a few ${noun.many} change. The numbers below still work, but treat them as a rough guide.`,
    };
  }
  return null;
}

/** Shown when the run has no yes or no question to turn into decisions. */
export const NO_BINARY_TARGET = {
  title: 'This run has no yes or no question',
  body: 'Policy turns a score into approve, review and hold decisions for a yes or no question such as "is this order fraud?". Run an evaluation on a question like that in Evaluate, or choose another run.',
} as const;
