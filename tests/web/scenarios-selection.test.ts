import { describe, expect, it } from 'vitest';
import { PATTERN_LABELS, SCENARIO_PATTERNS } from '@shared/scenario';
import type { Scenario } from '@shared/scenario';
import { parseHash } from '../../web/src/nav';
import {
  compareScenarioIds,
  countByTrack,
  defaultTrack,
  groupTrack,
  inTrack,
  isTrack,
  resolveSelection,
  scenarioHref,
  trackHref,
} from '../../web/src/tabs/scenarios/selection';

function makeScenario(overrides: Partial<Scenario> & Pick<Scenario, 'id'>): Scenario {
  return {
    title: `Title of ${overrides.id}`,
    summary: 'One sentence.',
    description: 'First paragraph.\n\nSecond paragraph.',
    track: 'fraud',
    pattern: 'route-work',
    tags: ['one', 'two', 'three'],
    whatToNotice: ['Look at this.'],
    request: { state: 'A case.', questions: { risky: { type: 'noul' } } },
    fixtures: [],
    ...overrides,
  };
}

const CATALOG: Scenario[] = [
  makeScenario({ id: 'f1-booking', pattern: 'real-time-loops' }),
  makeScenario({ id: 'f10-gate', pattern: 'route-work' }),
  makeScenario({ id: 'f2-typology', pattern: 'route-work' }),
  makeScenario({ id: 'f3-address', pattern: 'guard-actions' }),
  makeScenario({ id: 'w1-tickets', track: 'warmup', pattern: 'triage-at-scale' }),
  makeScenario({ id: 'w2-incidents', track: 'warmup', pattern: 'triage-at-scale' }),
];

function params(query: string): URLSearchParams {
  return new URLSearchParams(query);
}

describe('isTrack', () => {
  it('accepts the two tracks and nothing else', () => {
    expect(isTrack('fraud')).toBe(true);
    expect(isTrack('warmup')).toBe(true);
    for (const value of ['Fraud', 'warm-up', '', 'constructor', null, undefined])
      expect(isTrack(value)).toBe(false);
  });
});

describe('inTrack', () => {
  it('keeps one track and orders ids naturally, so f2 comes before f10', () => {
    expect(inTrack(CATALOG, 'fraud').map((s) => s.id)).toEqual([
      'f1-booking',
      'f2-typology',
      'f3-address',
      'f10-gate',
    ]);
    expect(inTrack(CATALOG, 'warmup').map((s) => s.id)).toEqual(['w1-tickets', 'w2-incidents']);
  });

  it('does not reorder the catalog it was given', () => {
    const before = CATALOG.map((s) => s.id);
    inTrack(CATALOG, 'fraud');
    expect(CATALOG.map((s) => s.id)).toEqual(before);
  });

  it('compares ids by their numbers', () => {
    expect(compareScenarioIds('f2-a', 'f10-a')).toBeLessThan(0);
    expect(compareScenarioIds('f10-a', 'f2-a')).toBeGreaterThan(0);
    expect(compareScenarioIds('f1-a', 'f1-a')).toBe(0);
  });
});

describe('countByTrack', () => {
  it('counts each track, including an empty one', () => {
    expect(countByTrack(CATALOG)).toEqual({ fraud: 4, warmup: 2 });
    expect(countByTrack(CATALOG.filter((s) => s.track === 'fraud'))).toEqual({
      fraud: 4,
      warmup: 0,
    });
    expect(countByTrack([])).toEqual({ fraud: 0, warmup: 0 });
  });
});

describe('groupTrack', () => {
  it('lists patterns in the canonical order with their labels, leaving empty patterns out', () => {
    const groups = groupTrack(CATALOG, 'fraud');
    const present = new Set(CATALOG.filter((s) => s.track === 'fraud').map((s) => s.pattern));
    expect(groups.map((g) => g.pattern)).toEqual(
      SCENARIO_PATTERNS.filter((pattern) => present.has(pattern)),
    );
    expect(groups.map((g) => g.label)).toEqual(groups.map((g) => PATTERN_LABELS[g.pattern]));
    expect(groups.every((g) => g.blurb.length > 0)).toBe(true);
  });

  it('keeps scenarios in id order inside a group', () => {
    const route = groupTrack(CATALOG, 'fraud').find((g) => g.pattern === 'route-work');
    expect(route?.scenarios.map((s) => s.id)).toEqual(['f2-typology', 'f10-gate']);
  });

  it('only holds scenarios of the requested track', () => {
    const ids = groupTrack(CATALOG, 'warmup').flatMap((g) => g.scenarios.map((s) => s.id));
    expect(ids).toEqual(['w1-tickets', 'w2-incidents']);
  });

  it('is empty for a track without scenarios', () => {
    expect(
      groupTrack(
        CATALOG.filter((s) => s.track === 'fraud'),
        'warmup',
      ),
    ).toEqual([]);
  });
});

describe('defaultTrack', () => {
  it('prefers fraud and falls back to a track that has scenarios', () => {
    expect(defaultTrack(CATALOG)).toBe('fraud');
    expect(defaultTrack(CATALOG.filter((s) => s.track === 'warmup'))).toBe('warmup');
    expect(defaultTrack([])).toBe('fraud');
  });
});

describe('resolveSelection', () => {
  it('selects the scenario named in the link and takes its track', () => {
    const selection = resolveSelection(CATALOG, params('scenario=w2-incidents'));
    expect(selection.scenario?.id).toBe('w2-incidents');
    expect(selection.track).toBe('warmup');
    expect(selection.unknownId).toBeNull();
  });

  it('lets a found scenario decide the track over the track in the link', () => {
    const selection = resolveSelection(CATALOG, params('scenario=f3-address&track=warmup'));
    expect(selection.scenario?.id).toBe('f3-address');
    expect(selection.track).toBe('fraud');
  });

  it('opens the fraud track with nothing selected by default', () => {
    expect(resolveSelection(CATALOG, params(''))).toEqual({
      track: 'fraud',
      scenario: null,
      unknownId: null,
    });
  });

  it('honours a valid track and ignores an invalid one', () => {
    expect(resolveSelection(CATALOG, params('track=warmup')).track).toBe('warmup');
    expect(resolveSelection(CATALOG, params('track=other')).track).toBe('fraud');
  });

  it('falls back to a track that has scenarios when there is no fraud', () => {
    const warmupOnly = CATALOG.filter((s) => s.track === 'warmup');
    expect(resolveSelection(warmupOnly, params('')).track).toBe('warmup');
  });

  it('reports an unknown id and still resolves a track', () => {
    const selection = resolveSelection(CATALOG, params('scenario=nope&track=warmup'));
    expect(selection).toEqual({ track: 'warmup', scenario: null, unknownId: 'nope' });
    expect(resolveSelection(CATALOG, params('scenario=nope')).track).toBe('fraud');
  });

  it('matches ids exactly after trimming', () => {
    expect(resolveSelection(CATALOG, params('scenario=%20f1-booking%20')).scenario?.id).toBe(
      'f1-booking',
    );
    expect(resolveSelection(CATALOG, params('scenario=F1-BOOKING')).scenario).toBeNull();
  });

  it('treats a blank id as no id', () => {
    expect(resolveSelection(CATALOG, params('scenario=%20%20'))).toEqual({
      track: 'fraud',
      scenario: null,
      unknownId: null,
    });
  });

  it('does not find inherited object keys as scenarios', () => {
    const selection = resolveSelection(CATALOG, params('scenario=constructor'));
    expect(selection.scenario).toBeNull();
    expect(selection.unknownId).toBe('constructor');
  });

  it('shortens a very long unknown id for display', () => {
    const selection = resolveSelection(CATALOG, params(`scenario=${'x'.repeat(200)}`));
    expect(selection.unknownId).toBe(`${'x'.repeat(64)}…`);
  });

  it('copes with an empty catalog', () => {
    expect(resolveSelection([], params('scenario=f1-booking'))).toEqual({
      track: 'fraud',
      scenario: null,
      unknownId: 'f1-booking',
    });
  });
});

describe('hrefs', () => {
  it('link to the scenarios tab with the scenario or the track', () => {
    const scenario = parseHash(scenarioHref('f1-order-risk-at-booking'));
    expect(scenario.tab).toBe('scenarios');
    expect(scenario.params.get('scenario')).toBe('f1-order-risk-at-booking');

    const track = parseHash(trackHref('warmup'));
    expect(track.tab).toBe('scenarios');
    expect(track.params.get('track')).toBe('warmup');
    expect(track.params.has('scenario')).toBe(false);
  });
});
