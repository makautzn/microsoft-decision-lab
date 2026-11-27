import { PATTERN_BLURBS, PATTERN_LABELS, SCENARIO_TRACKS, groupByPattern } from '@shared/scenario';
import type { Scenario, ScenarioPattern, ScenarioTrack } from '@shared/scenario';
import { formatHash } from '../../nav';

export const DEFAULT_TRACK: ScenarioTrack = 'fraud';

export function isTrack(value: string | null | undefined): value is ScenarioTrack {
  return SCENARIO_TRACKS.some((track) => track === value);
}

/** Natural order, so f2 comes before f10. */
export function compareScenarioIds(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}

export function inTrack(scenarios: readonly Scenario[], track: ScenarioTrack): Scenario[] {
  return scenarios
    .filter((scenario) => scenario.track === track)
    .sort((a, b) => compareScenarioIds(a.id, b.id));
}

export function countByTrack(scenarios: readonly Scenario[]): Record<ScenarioTrack, number> {
  const counts: Record<ScenarioTrack, number> = { fraud: 0, warmup: 0 };
  for (const scenario of scenarios) counts[scenario.track] += 1;
  return counts;
}

export interface PatternGroup {
  pattern: ScenarioPattern;
  label: string;
  blurb: string;
  scenarios: Scenario[];
}

/** The scenarios of one track grouped by design pattern, in the canonical pattern order. Empty groups are left out. */
export function groupTrack(scenarios: readonly Scenario[], track: ScenarioTrack): PatternGroup[] {
  return Array.from(groupByPattern(inTrack(scenarios, track)), ([pattern, members]) => ({
    pattern,
    label: PATTERN_LABELS[pattern],
    blurb: PATTERN_BLURBS[pattern],
    scenarios: members,
  }));
}

/** The fraud track when it has scenarios, otherwise the first track that has any. */
export function defaultTrack(scenarios: readonly Scenario[]): ScenarioTrack {
  const counts = countByTrack(scenarios);
  if (counts[DEFAULT_TRACK] > 0) return DEFAULT_TRACK;
  return SCENARIO_TRACKS.find((track) => counts[track] > 0) ?? DEFAULT_TRACK;
}

export interface Selection {
  track: ScenarioTrack;
  scenario: Scenario | null;
  /** The id from the link, shortened for display, when no scenario has that id. */
  unknownId: string | null;
}

const MAX_SHOWN_ID_LENGTH = 64;

function shortenId(id: string): string {
  return id.length > MAX_SHOWN_ID_LENGTH ? `${id.slice(0, MAX_SHOWN_ID_LENGTH)}…` : id;
}

/**
 * Reads `?scenario=<id>` and `?track=fraud|warmup`. A scenario that exists decides the track; otherwise the
 * track comes from the link, and failing that from what the catalog holds.
 */
export function resolveSelection(
  scenarios: readonly Scenario[],
  params: URLSearchParams,
): Selection {
  const id = params.get('scenario')?.trim() ?? '';
  const scenario = id ? (scenarios.find((candidate) => candidate.id === id) ?? null) : null;
  if (scenario) return { track: scenario.track, scenario, unknownId: null };
  const requested = params.get('track')?.trim();
  return {
    track: isTrack(requested) ? requested : defaultTrack(scenarios),
    scenario: null,
    unknownId: id ? shortenId(id) : null,
  };
}

export function scenarioHref(id: string): string {
  return formatHash('scenarios', { scenario: id });
}

export function trackHref(track: ScenarioTrack): string {
  return formatHash('scenarios', { track });
}
