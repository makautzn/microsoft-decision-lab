import type { CommandField, CommandIssue } from './commands';

/** The label each form field shows, so messages and the "fix these fields" note use the same words. */
export const FIELD_LABEL: Record<CommandField, string> = {
  account: 'Foundry resource name',
  resourceGroup: 'Resource group',
  deployment: 'Deployment name',
  sku: 'Deployment type',
  capacity: 'Capacity',
  assignee: 'Assignee',
  scope: 'Scope',
  endpoint: 'Endpoint',
  tenantId: 'Tenant',
};

/** The message to show under a field. An empty field stays quiet until it has been visited. */
export function visibleMessage(
  field: CommandField,
  issues: readonly CommandIssue[],
  value: string,
  touched: boolean,
): string | undefined {
  const issue = issues.find((candidate) => candidate.field === field);
  if (!issue) return undefined;
  return touched || value.trim() !== '' ? issue.message : undefined;
}

function uniqueLabels(issues: readonly CommandIssue[]): string[] {
  const labels: string[] = [];
  for (const issue of issues) {
    const label = FIELD_LABEL[issue.field];
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}

function joinWithAnd(items: readonly string[]): string {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;
}

/**
 * Why a command cannot be copied yet, naming the fields to fix, or undefined when it can.
 * `setElsewhere` lists fields the section does not edit itself: when one of them is at fault, the note says where it is entered.
 */
export function blockedReason(
  issues: readonly CommandIssue[],
  setElsewhere: readonly CommandField[] = [],
): string | undefined {
  const labels = uniqueLabels(issues);
  if (labels.length === 0) return undefined;
  const reason = `Enter or correct these fields to copy the command: ${labels.join(', ')}.`;
  const elsewhere = uniqueLabels(issues.filter((issue) => setElsewhere.includes(issue.field)));
  if (elsewhere.length === 0) return reason;
  return `${reason} ${joinWithAnd(elsewhere)} ${elsewhere.length === 1 ? 'is' : 'are'} set under Deploy the model.`;
}
