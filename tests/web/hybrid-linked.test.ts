import { describe, expect, it } from 'vitest';
import type { EvalTask, Scenario } from '../../shared/index';
import { resolveLinkedScenario } from '../../web/src/tabs/hybrid/linked';

const task: EvalTask = {
  datasetId: 'orders-lab',
  stateMode: 'template',
  stateTemplate: 'Order to {{city}}',
  stateFields: [],
  questions: { fraud: { type: 'noul', instructions: 'Is this order fraudulent?' } },
  targets: [{ kind: 'binary', question: 'fraud', labelColumn: 'is_fraud', positive: true }],
  sliceColumns: [],
  idColumn: 'order_id',
};

const scenario = (id: string, title: string, evaluation?: EvalTask): Scenario => ({
  id,
  title,
  summary: 'An example.',
  track: 'fraud',
  pattern: 'triage-at-scale',
  tags: [],
  whatToNotice: [],
  request: {
    state: 'Order to Rotterdam',
    questions: { fraud: { type: 'noul', instructions: 'Is this order fraudulent?' } },
  },
  fixtures: [],
  ...(evaluation ? { evaluation } : {}),
});

const examples = [
  scenario('f-one', 'One', task),
  scenario('f-two', 'Two'),
  scenario('f-three', 'Three', task),
];

describe('what a link to an example comes to', () => {
  it('starts on the example the link names, when it has orders to compare', () => {
    expect(resolveLinkedScenario(examples, 'f-three')).toEqual({ kind: 'use', id: 'f-three' });
  });

  it('refuses an example that does not exist, and names it', () => {
    const choice = resolveLinkedScenario(examples, 'f-missing');
    expect(choice.kind).toBe('refuse');
    if (choice.kind !== 'refuse') return;
    expect(choice.error.code).toBe('not_found');
    expect(choice.error.message).toBe('There is no example called "f-missing".');
    expect(choice.error.hint).toMatch(/Scenarios/);
  });

  it('refuses an example that has no orders with known answers, and says which one', () => {
    const choice = resolveLinkedScenario(examples, 'f-two');
    expect(choice.kind).toBe('refuse');
    if (choice.kind !== 'refuse') return;
    expect(choice.error.code).toBe('not_found');
    expect(choice.error.message).toBe('The example "Two" has no orders to compare on.');
    expect(choice.error.hint).toMatch(/What to compare/);
  });

  it('refuses everything when there are no examples yet', () => {
    expect(resolveLinkedScenario([], 'f-one').kind).toBe('refuse');
  });
});
