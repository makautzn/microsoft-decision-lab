import { describe, expect, it } from 'vitest';
import { buildDeployCommand, type CommandIssue } from '../../web/src/tabs/deploy/commands';
import { blockedReason, visibleMessage } from '../../web/src/tabs/deploy/validation';

const issues: CommandIssue[] = [
  { field: 'account', message: 'Enter the Foundry resource name.' },
  { field: 'resourceGroup', message: 'Enter the resource group name.' },
  { field: 'capacity', message: 'Capacity must be a whole number of 1 or more, for example 1.' },
  { field: 'account', message: 'A second account message.' },
];

describe('visibleMessage', () => {
  it('keeps an empty field quiet until it has been visited', () => {
    expect(visibleMessage('account', issues, '', false)).toBeUndefined();
    expect(visibleMessage('account', issues, '   ', false)).toBeUndefined();
    expect(visibleMessage('account', issues, '', true)).toBe('Enter the Foundry resource name.');
  });

  it('shows the problem with a typed value straight away', () => {
    expect(visibleMessage('capacity', issues, '0', false)).toBe(
      'Capacity must be a whole number of 1 or more, for example 1.',
    );
  });

  it('shows nothing for a field without an issue', () => {
    expect(visibleMessage('deployment', issues, 'x', true)).toBeUndefined();
  });
});

describe('blockedReason', () => {
  it('is undefined when the command can be copied', () => {
    expect(blockedReason([])).toBeUndefined();
  });

  it('names each field once, in the order the problems appear, using the field labels', () => {
    expect(blockedReason(issues)).toBe(
      'Enter or correct these fields to copy the command: Foundry resource name, Resource group, Capacity.',
    );
  });

  it('works on the issues the command builders return', () => {
    const result = buildDeployCommand({
      account: '',
      resourceGroup: 'rg',
      deployment: 'bad name!',
      sku: 'GlobalStandard',
      capacity: '1',
      shell: 'bash',
    });
    expect(blockedReason(result.issues)).toBe(
      'Enter or correct these fields to copy the command: Foundry resource name, Deployment name.',
    );
  });

  it('says where the fields a section does not edit are entered', () => {
    expect(blockedReason(issues, ['account', 'resourceGroup'])).toBe(
      'Enter or correct these fields to copy the command: Foundry resource name, Resource group, Capacity. ' +
        'Foundry resource name and Resource group are set under Deploy the model.',
    );
    expect(blockedReason([{ field: 'deployment', message: 'x' }], ['deployment'])).toBe(
      'Enter or correct these fields to copy the command: Deployment name. Deployment name is set under Deploy the model.',
    );
    expect(blockedReason(issues, ['deployment'])).toBe(blockedReason(issues));
  });
});
