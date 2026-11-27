import { z } from 'zod';
import { ASSET_NAME_PATTERN } from './decision/assets';
import { LIMITS } from './decision/limits';
import type { ScenarioFixture } from './scenario';

/**
 * The images a scenario may ask the browser to draw. They are synthetic illustrations made on a canvas, so
 * no third-party pictures are bundled and nothing that looks like a real person, address or plate appears.
 * A scenario names a generator and its parameters; the browser renders it and attaches the result as an
 * asset under the fixture's name.
 */

export const FIXTURE_GENERATOR_IDS = ['damage-photo', 'delivery-photo', 'test-pattern'] as const;
export type FixtureGeneratorId = (typeof FIXTURE_GENERATOR_IDS)[number];

export const DAMAGE_SEVERITIES = ['none', 'minor', 'major'] as const;
export type DamageSeverity = (typeof DAMAGE_SEVERITIES)[number];

export const DELIVERY_SCENES = ['doorstep', 'parcel-locker', 'reception-desk', 'street'] as const;
export type DeliveryScene = (typeof DELIVERY_SCENES)[number];

const seed = z.number().int().min(0).max(2_147_483_647).optional();
const side = z.number().int().min(LIMITS.imageSidePx.min).max(LIMITS.imageSidePx.max);

export const FIXTURE_PARAM_SCHEMAS = {
  /** A parcel photographed on arrival, with damage drawn at the requested severity. */
  'damage-photo': z.strictObject({ severity: z.enum(DAMAGE_SEVERITIES).default('minor'), seed }),
  /** A parcel left at a place of delivery. */
  'delivery-photo': z.strictObject({ scene: z.enum(DELIVERY_SCENES).default('doorstep'), seed }),
  /** A labelled grid. Useful for trying the image limits and for tests. */
  'test-pattern': z.strictObject({
    width: side.default(640),
    height: side.default(480),
    label: z.string().max(40).optional(),
  }),
} as const;

export type FixtureSpec =
  | {
      generator: 'damage-photo';
      name: string;
      params: z.output<(typeof FIXTURE_PARAM_SCHEMAS)['damage-photo']>;
    }
  | {
      generator: 'delivery-photo';
      name: string;
      params: z.output<(typeof FIXTURE_PARAM_SCHEMAS)['delivery-photo']>;
    }
  | {
      generator: 'test-pattern';
      name: string;
      params: z.output<(typeof FIXTURE_PARAM_SCHEMAS)['test-pattern']>;
    };

export type ParseFixtureResult = { ok: true; spec: FixtureSpec } | { ok: false; message: string };

export function isFixtureGenerator(id: string): id is FixtureGeneratorId {
  return (FIXTURE_GENERATOR_IDS as readonly string[]).includes(id);
}

function describeParamProblem(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'The parameters are not valid.';
  const where = issue.path.map(String).join('.');
  return where ? `${where}: ${issue.message}` : issue.message;
}

/** Checks a scenario fixture and fills in the default parameters. */
export function parseFixture(fixture: ScenarioFixture): ParseFixtureResult {
  const name = fixture.name;
  if (!ASSET_NAME_PATTERN.test(name)) {
    return {
      ok: false,
      message: `The image name "${name}" must start with a letter or digit and use only letters, digits, ".", "_" and "-".`,
    };
  }
  const generator = fixture.generator;
  if (!isFixtureGenerator(generator)) {
    return {
      ok: false,
      message: `There is no image generator called "${generator}". Use one of: ${FIXTURE_GENERATOR_IDS.join(', ')}.`,
    };
  }
  const input = fixture.params ?? {};
  switch (generator) {
    case 'damage-photo': {
      const parsed = FIXTURE_PARAM_SCHEMAS['damage-photo'].safeParse(input);
      return parsed.success
        ? { ok: true, spec: { generator, name, params: parsed.data } }
        : { ok: false, message: describeParamProblem(parsed.error) };
    }
    case 'delivery-photo': {
      const parsed = FIXTURE_PARAM_SCHEMAS['delivery-photo'].safeParse(input);
      return parsed.success
        ? { ok: true, spec: { generator, name, params: parsed.data } }
        : { ok: false, message: describeParamProblem(parsed.error) };
    }
    case 'test-pattern': {
      const parsed = FIXTURE_PARAM_SCHEMAS['test-pattern'].safeParse(input);
      return parsed.success
        ? { ok: true, spec: { generator, name, params: parsed.data } }
        : { ok: false, message: describeParamProblem(parsed.error) };
    }
  }
}

/** One message per fixture that cannot be drawn, plus a message for each repeated image name. */
export function checkFixtures(fixtures: readonly ScenarioFixture[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const fixture of fixtures) {
    if (seen.has(fixture.name))
      problems.push(`The image name "${fixture.name}" is used more than once.`);
    seen.add(fixture.name);
    const result = parseFixture(fixture);
    if (!result.ok) problems.push(result.message);
  }
  return problems;
}
