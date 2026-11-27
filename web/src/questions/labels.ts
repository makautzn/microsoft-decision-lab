import type { QuestionType } from '@shared/index';
import { plural } from '../format';
import type { IssueCounts } from './draft';

export const QUESTION_TYPE_LABELS: Readonly<Record<QuestionType, string>> = {
  noul: 'Yes/no',
  choice: 'Choice',
  score: 'Score',
};

export const QUESTION_TYPE_SUMMARIES: Readonly<Record<QuestionType, string>> = {
  noul: 'Returns the probability that the statement is true. The API calls this type "noul".',
  choice: 'Returns a probability for each option you list.',
  score: 'Returns a probability for each level, summarised as one number along the scale.',
};

/** "1 error", "2 warnings" or "1 error, 2 warnings". Suggestions are left out; they are not problems. */
export function summarizeProblems(counts: IssueCounts): string {
  const parts: string[] = [];
  if (counts.errors > 0) parts.push(plural(counts.errors, 'error'));
  if (counts.warnings > 0) parts.push(plural(counts.warnings, 'warning'));
  return parts.join(', ');
}
