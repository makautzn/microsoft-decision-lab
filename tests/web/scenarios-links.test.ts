import { describe, expect, it } from 'vitest';
import { parseHash } from '../../web/src/nav';
import { relatedLinks } from '../../web/src/tabs/scenarios/links';

describe('relatedLinks', () => {
  it('sends the booking scenario to the Policy tab', () => {
    const links = relatedLinks('f1-order-risk-at-booking');
    expect(links.map((link) => link.tab)).toEqual(['policy']);
    expect(links[0]?.label).toBe('Choose thresholds from a run');
  });

  it('sends the injection scenario to the Robustness tab with the scenario preselected', () => {
    const [link] = relatedLinks('f9-injection-in-notes');
    expect(link?.tab).toBe('robustness');
    const route = parseHash(link?.href ?? '');
    expect(route.tab).toBe('robustness');
    expect(route.params.get('scenario')).toBe('f9-injection-in-notes');
  });

  it('sends the gate scenario to the Pipeline preset and the Hybrid tab', () => {
    const routes = relatedLinks('f10-gate-then-llm-summary').map((link) => parseHash(link.href));
    expect(routes.map((route) => route.tab)).toEqual(['pipeline', 'hybrid']);
    expect(routes[0]?.params.get('preset')).toBe('fraud-gate-llm');
    expect(routes[1]?.params.get('scenario')).toBe('f10-gate-then-llm-summary');
  });

  it('gives every link a label, a tab and a hash that parses back to that tab', () => {
    for (const id of [
      'f1-order-risk-at-booking',
      'f2-typology-triage',
      'f9-injection-in-notes',
      'f10-gate-then-llm-summary',
    ]) {
      for (const link of relatedLinks(id)) {
        expect(link.label.length).toBeGreaterThan(0);
        expect(link.href.startsWith('#/')).toBe(true);
        expect(parseHash(link.href).tab).toBe(link.tab);
      }
    }
  });

  it('has no links for a scenario without any, or for ids that are not scenarios', () => {
    expect(relatedLinks('w1-support-ticket-routing')).toEqual([]);
    expect(relatedLinks('')).toEqual([]);
    expect(relatedLinks('constructor')).toEqual([]);
    expect(relatedLinks('__proto__')).toEqual([]);
  });
});
