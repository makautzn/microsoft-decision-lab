export type IssueSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  severity: IssueSeverity;
  /** Stable machine-readable code, e.g. `question.choice.no_abstention`. */
  code: string;
  /** Dotted path into the request, e.g. `questions.team.criteria`. */
  path: string;
  message: string;
  fix?: string;
}

export const hasErrors = (issues: readonly ValidationIssue[]): boolean =>
  issues.some((issue) => issue.severity === 'error');

export const issuesBySeverity = (
  issues: readonly ValidationIssue[],
  severity: IssueSeverity,
): ValidationIssue[] => issues.filter((issue) => issue.severity === severity);
