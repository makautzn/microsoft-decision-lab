import { describe, expect, it } from 'vitest';
import {
  FIXTURE_GENERATOR_IDS,
  checkFixtures,
  isFixtureGenerator,
  parseFixture,
  type ScenarioFixture,
} from '../../shared/index';

const fixture = (overrides: Partial<ScenarioFixture> = {}): ScenarioFixture => ({
  name: 'parcel_photo',
  generator: 'damage-photo',
  ...overrides,
});

describe('scenario fixtures', () => {
  it('names the generators a scenario may use', () => {
    expect(FIXTURE_GENERATOR_IDS).toEqual(['damage-photo', 'delivery-photo', 'test-pattern']);
    expect(isFixtureGenerator('damage-photo')).toBe(true);
    expect(isFixtureGenerator('stock-photo')).toBe(false);
  });

  it('fills in default parameters', () => {
    expect(parseFixture(fixture())).toEqual({
      ok: true,
      spec: { generator: 'damage-photo', name: 'parcel_photo', params: { severity: 'minor' } },
    });
    const pattern = parseFixture(fixture({ generator: 'test-pattern' }));
    expect(pattern.ok && pattern.spec.generator === 'test-pattern' && pattern.spec.params).toEqual({
      width: 640,
      height: 480,
    });
  });

  it('keeps the parameters it is given', () => {
    const result = parseFixture(
      fixture({ generator: 'delivery-photo', params: { scene: 'parcel-locker', seed: 7 } }),
    );
    expect(result.ok && result.spec.params).toEqual({ scene: 'parcel-locker', seed: 7 });
  });

  it('explains what is wrong with a fixture', () => {
    const unknown = parseFixture(fixture({ generator: 'stock-photo' }));
    expect(!unknown.ok && unknown.message).toContain('damage-photo, delivery-photo, test-pattern');

    const badValue = parseFixture(fixture({ params: { severity: 'catastrophic' } }));
    expect(!badValue.ok && badValue.message).toContain('severity');

    const extra = parseFixture(fixture({ params: { colour: 'red' } }));
    expect(extra.ok).toBe(false);

    const tooSmall = parseFixture(fixture({ generator: 'test-pattern', params: { width: 100 } }));
    expect(!tooSmall.ok && tooSmall.message).toContain('width');

    const badName = parseFixture(fixture({ name: 'my photo' }));
    expect(!badName.ok && badName.message).toContain('my photo');
  });

  it('reports repeated names and every bad fixture', () => {
    expect(checkFixtures([fixture(), fixture({ name: 'other' })])).toEqual([]);
    const problems = checkFixtures([
      fixture(),
      fixture(),
      fixture({ name: 'x', generator: 'nope' }),
    ]);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('more than once');
  });
});
