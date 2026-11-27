import type { Question } from '@shared/index';

/** Reads a stage's question for the page: its wording and its answer options. No React or DOM code. */

export interface CriterionLine {
  /** The option name or answer; null for a score level, whose text already starts with its label. */
  label: string | null;
  text: string;
}

/** The instructions of the question, or an empty string. */
export function questionWording(question: Question | undefined): string {
  return question?.instructions?.trim() ?? '';
}

/** The answer options of a question with what each one means. */
export function criteriaLines(question: Question | undefined): CriterionLine[] {
  if (!question) return [];
  switch (question.type) {
    case 'choice':
      return Object.entries(question.criteria).map(([label, text]) => ({
        label,
        text: text ?? '',
      }));
    case 'score':
      return question.criteria.map((text) => ({ label: null, text }));
    case 'noul':
      return [
        ...(question.criteria?.true ? [{ label: 'yes', text: question.criteria.true }] : []),
        ...(question.criteria?.false ? [{ label: 'no', text: question.criteria.false }] : []),
      ];
  }
}

/** The options a choice question offers; the current option is kept in the list when the question no longer has it. */
export function choiceOptions(question: Question | undefined, current?: string): string[] {
  const options = question?.type === 'choice' ? Object.keys(question.criteria) : [];
  return current !== undefined && current !== '' && !options.includes(current)
    ? [...options, current]
    : options;
}
