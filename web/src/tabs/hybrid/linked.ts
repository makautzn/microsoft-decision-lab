import { labError, type LabError, type Scenario } from '@shared/index';

export type LinkedScenario = { kind: 'use'; id: string } | { kind: 'refuse'; error: LabError };

/** What a `#/hybrid?scenario=` link comes to once the examples are known: the example to start on, or why it cannot be. */
export function resolveLinkedScenario(
  scenarios: readonly Scenario[],
  linked: string,
): LinkedScenario {
  const found = scenarios.find((scenario) => scenario.id === linked);
  if (!found) {
    return {
      kind: 'refuse',
      error: labError('not_found', `There is no example called "${linked}".`, {
        hint: 'Choose one from the Example list under What to compare, or browse them in Scenarios.',
      }),
    };
  }
  if (found.evaluation === undefined) {
    return {
      kind: 'refuse',
      error: labError('not_found', `The example "${found.title}" has no orders to compare on.`, {
        hint: 'Pick one of the examples in the list under What to compare.',
      }),
    };
  }
  return { kind: 'use', id: found.id };
}
