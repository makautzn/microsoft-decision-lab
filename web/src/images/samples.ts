import type { FixtureGeneratorId, ScenarioFixture } from '@shared/index';
import { uniqueAssetName } from './names';

/**
 * The sample images the editor offers. Each one is a fixture for a generator in `generators.ts`, so a sample is
 * drawn by the same code that draws the images a scenario declares.
 */

export interface SampleImage {
  /** Stable id for the menu item. */
  id: string;
  /** The menu label. */
  label: string;
  /** The name the image is attached under. A number is added when the name is already in use. */
  baseName: string;
  generator: FixtureGeneratorId;
  /** The generator parameters, without the seed. */
  params: Readonly<Record<string, unknown>>;
  /** Whether adding the sample again draws a different picture. Only the photo generators take a seed. */
  seeded: boolean;
}

export interface SampleGroup {
  label: string;
  samples: readonly SampleImage[];
}

function photo(
  id: string,
  label: string,
  baseName: string,
  generator: 'damage-photo' | 'delivery-photo',
  params: Record<string, unknown>,
): SampleImage {
  return { id, label, baseName, generator, params, seeded: true };
}

export const SAMPLE_GROUPS: readonly SampleGroup[] = [
  {
    label: 'Parcel photos',
    samples: [
      photo('parcel-undamaged', 'Undamaged parcel', 'parcel_undamaged', 'damage-photo', {
        severity: 'none',
      }),
      photo('parcel-minor', 'Damaged parcel (minor)', 'parcel_minor_damage', 'damage-photo', {
        severity: 'minor',
      }),
      photo('parcel-major', 'Damaged parcel (major)', 'parcel_major_damage', 'damage-photo', {
        severity: 'major',
      }),
    ],
  },
  {
    label: 'Delivery photos',
    samples: [
      photo('delivery-doorstep', 'Delivery on a doorstep', 'delivery_doorstep', 'delivery-photo', {
        scene: 'doorstep',
      }),
      photo(
        'delivery-locker',
        'Delivery in a parcel locker',
        'delivery_parcel_locker',
        'delivery-photo',
        {
          scene: 'parcel-locker',
        },
      ),
      photo(
        'delivery-reception',
        'Delivery at a reception desk',
        'delivery_reception_desk',
        'delivery-photo',
        {
          scene: 'reception-desk',
        },
      ),
      photo('delivery-street', 'Delivery on the street', 'delivery_street', 'delivery-photo', {
        scene: 'street',
      }),
    ],
  },
  {
    label: 'Test pattern',
    samples: [
      {
        id: 'test-pattern-640',
        label: 'Test pattern 640x480',
        baseName: 'test_pattern',
        generator: 'test-pattern',
        params: { width: 640, height: 480 },
        seeded: false,
      },
    ],
  },
];

export const SAMPLE_IMAGES: readonly SampleImage[] = SAMPLE_GROUPS.flatMap(
  (group) => group.samples,
);

/** Seeds for repeats start here. The first picture of a sample uses the generator's own default seed (7). */
const REPEAT_SEED_BASE = 100;

/** How many of `existing` were made from this sample: its base name, or the base name with a number added. */
function countSamples(existing: readonly string[], baseName: string): number {
  const numbered = `${baseName}_`;
  return existing.filter(
    (name) =>
      name === baseName || (name.startsWith(numbered) && /^\d+$/.test(name.slice(numbered.length))),
  ).length;
}

/**
 * The fixture that adds `sample` to a request that already has the images named in `existing`. The first picture
 * of a sample leaves the seed out; each repeat gets a seed of its own, so adding a sample twice gives two
 * different pictures rather than two copies.
 */
export function sampleFixture(sample: SampleImage, existing: readonly string[]): ScenarioFixture {
  const name = uniqueAssetName(existing, sample.baseName);
  const repeats = countSamples(existing, sample.baseName);
  const params: Record<string, unknown> = { ...sample.params };
  if (sample.seeded && repeats > 0) params.seed = REPEAT_SEED_BASE + repeats;
  return { name, generator: sample.generator, params };
}
