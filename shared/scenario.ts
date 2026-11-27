import { z } from 'zod';
import { DecisionRequestSchema } from './decision/schema';
import { EvalTaskSchema } from './eval';

const nonEmpty = z.string().min(1);

export const SCENARIO_TRACKS = ['fraud', 'warmup'] as const;
export type ScenarioTrack = (typeof SCENARIO_TRACKS)[number];

export const TRACK_LABELS: Record<ScenarioTrack, string> = {
  fraud: 'Logistics fraud',
  warmup: 'Warm-up',
};
/** The six design patterns from the Microsoft Decision 1.1 architecture post. */
export const SCENARIO_PATTERNS = [
  'route-work',
  'curate-context',
  'guard-actions',
  'verify-output',
  'triage-at-scale',
  'real-time-loops',
] as const;
export type ScenarioPattern = (typeof SCENARIO_PATTERNS)[number];

export const PATTERN_LABELS: Record<ScenarioPattern, string> = {
  'route-work': 'Route work',
  'curate-context': 'Curate context',
  'guard-actions': 'Guard actions',
  'verify-output': 'Verify output',
  'triage-at-scale': 'Triage at scale',
  'real-time-loops': 'Real-time loops',
};

export const PATTERN_BLURBS: Record<ScenarioPattern, string> = {
  'route-work': 'Pick the right next step, tool or queue before expensive work starts.',
  'curate-context': 'Decide which information is relevant and what deserves attention.',
  'guard-actions': 'Check an action against policy before it is allowed to run.',
  'verify-output': 'Check evidence, documents or generated output for consistency and support.',
  'triage-at-scale': 'Sort large volumes into lanes with calibrated confidence.',
  'real-time-loops': 'Make fast decisions inside a loop where latency matters.',
};

export const SCENARIO_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** An image the browser generates when the scenario loads, so no third-party pictures are bundled. */
export const ScenarioFixtureSchema = z.strictObject({
  /** Asset name, referenced as image:<name> in the request. */
  name: nonEmpty,
  generator: nonEmpty,
  params: z.record(z.string(), z.unknown()).optional(),
});

export const SuggestedBandsSchema = z.strictObject({
  /** Scores at or above this go to review. */
  review: z.number().gt(0).lt(1),
  /** Scores at or above this are held. */
  hold: z.number().gt(0).lt(1),
});

export const ScenarioSchema = z.strictObject({
  id: z.string().regex(SCENARIO_ID_PATTERN, 'Use lowercase letters, digits and hyphens.'),
  title: nonEmpty,
  summary: nonEmpty,
  description: z.string().optional(),
  track: z.enum(SCENARIO_TRACKS),
  pattern: z.enum(SCENARIO_PATTERNS),
  tags: z.array(nonEmpty).default([]),
  /** Bullet points a presenter can call out after running the scenario. */
  whatToNotice: z.array(nonEmpty).default([]),
  request: DecisionRequestSchema,
  fixtures: z.array(ScenarioFixtureSchema).default([]),
  /** Present when the scenario can run over a dataset. */
  evaluation: EvalTaskSchema.optional(),
  suggestedBands: SuggestedBandsSchema.optional(),
});

export type ScenarioFixture = z.infer<typeof ScenarioFixtureSchema>;
export type Scenario = z.infer<typeof ScenarioSchema>;

export function groupByPattern(scenarios: readonly Scenario[]): Map<ScenarioPattern, Scenario[]> {
  const groups = new Map<ScenarioPattern, Scenario[]>();
  for (const pattern of SCENARIO_PATTERNS) {
    const members = scenarios.filter((scenario) => scenario.pattern === pattern);
    if (members.length > 0) groups.set(pattern, members);
  }
  return groups;
}
