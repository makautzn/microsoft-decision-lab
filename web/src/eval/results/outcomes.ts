import type { DatasetValue, EvalRow, EvalTask, MulticlassTarget } from '@shared/index';

type Scalar = string | number | boolean;
type Cell = DatasetValue | undefined;

const isList = (value: Cell): value is readonly Scalar[] => Array.isArray(value);

/*
 * The helpers below repeat the rules `summarizeRun` applies to label cells, because the metrics module keeps
 * them private. Where this view needs a per-row answer the summary does not give (accuracy by slice, paired
 * correctness across two runs), it must read a cell the same way or the numbers would disagree.
 */

/** True for anything but null, undefined, a blank string and an empty list. */
export const hasValue = (value: Cell): value is Scalar | readonly Scalar[] =>
  value !== undefined &&
  value !== null &&
  !(typeof value === 'string' && value.trim() === '') &&
  !(isList(value) && value.length === 0);

export const labelText = (value: Scalar | readonly Scalar[]): string =>
  isList(value) ? value.map(String).join('|') : String(value).trim();

/** Maps a label to the question's own spelling of it, ignoring case. A label the question does not list is only trimmed. */
export function canonicalizer(options: readonly string[]): (label: string) => string {
  const byLowerCase = new Map<string, string>();
  for (const option of options) {
    const key = option.trim().toLowerCase();
    if (!byLowerCase.has(key)) byLowerCase.set(key, option);
  }
  return (label) => byLowerCase.get(label.trim().toLowerCase()) ?? label.trim();
}

/** What a slice column calls a row that has no value. */
export const MISSING_SLICE = '(missing)';

/** The slice a row falls in. The same text the run summary uses, so its slices and these line up. */
export function sliceLabel(value: Cell): string {
  if (value === null || value === undefined) return MISSING_SLICE;
  const text = isList(value) ? value.map(String).join(' | ') : String(value).trim();
  return text === '' ? MISSING_SLICE : text;
}

export interface ClassOutcome {
  row: EvalRow;
  actual: string;
  predicted: string;
  /** The model gave the option that means "cannot tell". */
  abstained: boolean;
  /** Right, and not an abstention. An abstention is a miss. */
  correct: boolean;
}

export interface ClassOutcomes {
  outcomes: ClassOutcome[];
  /** The question's own options, in their order. */
  options: string[];
  abstain: string | undefined;
}

/**
 * One outcome per answered row that has a label and a choice answer. Rows the summary leaves out for a
 * missing label or answer are left out here too.
 */
export function classOutcomes(
  target: MulticlassTarget,
  task: EvalTask,
  rows: readonly EvalRow[],
): ClassOutcomes {
  const question = task.questions[target.question];
  const options = question?.type === 'choice' ? Object.keys(question.criteria) : [];
  const canonical = canonicalizer(options);
  const abstain = target.abstain === undefined ? undefined : canonical(target.abstain);
  const outcomes: ClassOutcome[] = [];
  for (const row of rows) {
    if (!row.answers) continue;
    const label = row.record[target.labelColumn];
    if (!hasValue(label)) continue;
    const answer = row.answers[target.question];
    if (answer?.type !== 'choice') continue;
    const actual = canonical(labelText(label));
    const predicted = canonical(answer.choice);
    const abstained = abstain !== undefined && predicted === abstain;
    outcomes.push({
      row,
      actual,
      predicted,
      abstained,
      correct: predicted === actual && !abstained,
    });
  }
  return { outcomes, options, abstain };
}
