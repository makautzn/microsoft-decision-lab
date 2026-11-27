import type { ValidationIssue } from '@shared/index';

/** The problems of an evaluation task, sorted by the part of the form they belong to. */
export interface TaskIssueGroups {
  /** About what the model sees. Shown under that section. */
  state: ValidationIssue[];
  /** About the targets as a whole, such as having none. Shown under that section. */
  targets: ValidationIssue[];
  /** About slices, the baseline, the id column or the questions. Shown next to the run. */
  other: ValidationIssue[];
}

const TARGET_ISSUE_PATH = /^targets\[(\d+)\]/;

function isStatePath(path: string): boolean {
  return path === 'stateTemplate' || path === 'stateFields' || path.startsWith('stateFields[');
}

/** Which target an issue is about, or null when it is about the targets as a whole or something else. */
export function targetIndexOf(issue: ValidationIssue): number | null {
  const match = TARGET_ISSUE_PATH.exec(issue.path);
  return match?.[1] === undefined ? null : Number(match[1]);
}

export function partitionTaskIssues(issues: readonly ValidationIssue[]): TaskIssueGroups {
  const groups: TaskIssueGroups = { state: [], targets: [], other: [] };
  for (const issue of issues) {
    if (isStatePath(issue.path)) groups.state.push(issue);
    else if (issue.path === 'targets') groups.targets.push(issue);
    else if (targetIndexOf(issue) === null) groups.other.push(issue);
  }
  return groups;
}

/** The issues about one target, by its position in the list. */
export function issuesForTarget(
  issues: readonly ValidationIssue[],
  index: number,
): ValidationIssue[] {
  return issues.filter((issue) => targetIndexOf(issue) === index);
}
