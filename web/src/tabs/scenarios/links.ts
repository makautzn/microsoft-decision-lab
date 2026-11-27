import { formatHash, type TabId } from '../../nav';

export interface RelatedLink {
  tab: TabId;
  label: string;
  href: string;
}

function link(tab: TabId, label: string, params?: Record<string, string>): RelatedLink {
  return { tab, label, href: formatHash(tab, params) };
}

// A Map, because a scenario id such as "constructor" is valid and must not find anything on Object.prototype.
const RELATED: ReadonlyMap<string, readonly RelatedLink[]> = new Map([
  ['f1-order-risk-at-booking', [link('policy', 'Choose thresholds from a run')]],
  [
    'f2-typology-triage',
    [
      link('scenarios', 'See one yes/no question per red flag', {
        scenario: 'f7-red-flag-detection',
      }),
    ],
  ],
  [
    'f9-injection-in-notes',
    [
      link('robustness', 'Measure how far the notes move the answer', {
        scenario: 'f9-injection-in-notes',
      }),
    ],
  ],
  [
    'f10-gate-then-llm-summary',
    [
      link('pipeline', 'Run the gate as a pipeline with timings', { preset: 'fraud-gate-llm' }),
      link('hybrid', 'Put a language model behind the gate', {
        scenario: 'f10-gate-then-llm-summary',
      }),
    ],
  ],
]);

/** Other tabs that continue the story of a scenario. Links are built here, not stored in the scenario files. */
export function relatedLinks(scenarioId: string): readonly RelatedLink[] {
  return RELATED.get(scenarioId) ?? [];
}
