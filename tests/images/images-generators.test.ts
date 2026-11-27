import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { crc32 as nodeCrc32, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  ASSET_NAME_PATTERN,
  DAMAGE_SEVERITIES,
  DELIVERY_SCENES,
  LAB_LIMITS,
  LIMITS,
  assetRef,
  base64ToBytes,
  detectImageFormat,
  parseFixture,
  readImageSize,
  validateAssets,
  type FixtureSpec,
  type ImageAsset,
  type ScenarioFixture,
} from '@shared/index';
import {
  drawFixtureRaster,
  generateFixtureAsset,
  generateFixtureAssetSync,
  generateFixtureAssets,
  generateFixtureAssetsSync,
} from '../../web/src/images/generators';
import { LEVEL_STEP, indexedToRgb, quantize } from '../../web/src/images/palette';
import { encodePng } from '../../web/src/images/png';
import { SAMPLE_IMAGES, sampleFixture } from '../../web/src/images/samples';
import { DEFAULT_SEED } from '../../web/src/images/scene';

const NAME = 'photo';

function fixtureFor(
  generator: string,
  params?: Record<string, unknown>,
  name = NAME,
): ScenarioFixture {
  return params === undefined ? { name, generator } : { name, generator, params };
}

function specOf(source: ScenarioFixture): FixtureSpec {
  const parsed = parseFixture(source);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.spec;
}

interface Drawn {
  name: string;
  asset: ImageAsset;
  width: number;
  height: number;
  bytes: Uint8Array;
}

function draw(source: ScenarioFixture): Drawn {
  const result = generateFixtureAssetSync(source);
  if (!result.ok) throw new Error(`${source.generator} could not be drawn: ${result.message}`);
  const bytes = base64ToBytes(result.asset.data_base64);
  if (!bytes) throw new Error('The image data is not base64.');
  return {
    name: result.name,
    asset: result.asset,
    width: result.width,
    height: result.height,
    bytes,
  };
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

const same = (a: Drawn, b: Drawn): boolean => a.asset.data_base64 === b.asset.data_base64;

/** Keeps a failing comparison readable: the index of the first difference, not a dump of millions of bytes. */
function firstDifference(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length) return Math.min(a.length, b.length);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return i;
  return -1;
}

function lazy<T>(make: () => T): () => T {
  let cached: { value: T } | undefined;
  return () => {
    cached ??= { value: make() };
    return cached.value;
  };
}

function withSeed(source: ScenarioFixture, seed: number): ScenarioFixture {
  return { ...source, params: { ...source.params, seed } };
}

interface Decoded {
  width: number;
  height: number;
  chunkTypes: string[];
  /** Bit depth, colour type, compression, filter and interlace from IHDR. */
  header: number[];
  filtersAreNone: boolean;
  rgb: Uint8Array;
}

/** Reads a PNG the way a viewer does, with node:zlib inflating the pixels. Every chunk CRC is checked. */
function decodePng(png: Uint8Array): Decoded {
  expect(Array.from(png.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunkTypes: string[] = [];
  const parts: Uint8Array[] = [];
  let palette: Uint8Array = new Uint8Array(0);
  let width = 0;
  let height = 0;
  let header: number[] = [];
  let at = 8;
  while (at < png.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const body = png.subarray(at + 8, at + 8 + length);
    expect(view.getUint32(at + 8 + length), `CRC of ${type}`).toBe(
      nodeCrc32(png.subarray(at + 4, at + 8 + length)),
    );
    chunkTypes.push(type);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      header = Array.from(body.subarray(8));
    } else if (type === 'PLTE') {
      palette = body;
    } else if (type === 'IDAT') {
      parts.push(body);
    }
    at += 12 + length;
  }
  expect(at).toBe(png.length);

  const compressed = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    compressed.set(part, offset);
    offset += part.length;
  }
  const scanlines = new Uint8Array(inflateSync(compressed));
  expect(scanlines.length).toBe((width + 1) * height);

  const rgb = new Uint8Array(width * height * 3);
  let filtersAreNone = true;
  for (let y = 0; y < height; y++) {
    const row = y * (width + 1);
    if (scanlines[row] !== 0) filtersAreNone = false;
    for (let x = 0; x < width; x++) {
      const entry = (scanlines[row + 1 + x] ?? 0) * 3;
      const target = (y * width + x) * 3;
      rgb[target] = palette[entry] ?? 0;
      rgb[target + 1] = palette[entry + 1] ?? 0;
      rgb[target + 2] = palette[entry + 2] ?? 0;
    }
  }
  return { width, height, chunkTypes, header, filtersAreNone, rgb };
}

interface Variant {
  label: string;
  source: ScenarioFixture;
  width: number;
  height: number;
}

const PHOTO_SIZE = { width: 448, height: 336 };

const PHOTOS: Variant[] = [
  ...DAMAGE_SEVERITIES.map((severity) => ({
    label: `damage-photo, ${severity}`,
    source: fixtureFor('damage-photo', { severity }),
    ...PHOTO_SIZE,
  })),
  ...DELIVERY_SCENES.map((scene) => ({
    label: `delivery-photo, ${scene}`,
    source: fixtureFor('delivery-photo', { scene }),
    ...PHOTO_SIZE,
  })),
];

const PATTERNS: Variant[] = [
  { label: 'test-pattern, defaults', source: fixtureFor('test-pattern'), width: 640, height: 480 },
  {
    label: 'test-pattern, smallest',
    source: fixtureFor('test-pattern', { width: 280, height: 280 }),
    width: 280,
    height: 280,
  },
  {
    label: 'test-pattern, largest',
    source: fixtureFor('test-pattern', { width: 1568, height: 1568, label: 'LARGEST' }),
    width: 1568,
    height: 1568,
  },
  {
    label: 'test-pattern, wide and short',
    source: fixtureFor('test-pattern', { width: 1568, height: 280 }),
    width: 1568,
    height: 280,
  },
  {
    label: 'test-pattern, tall and narrow',
    source: fixtureFor('test-pattern', { width: 280, height: 1568, label: 'A TALL ONE' }),
    width: 280,
    height: 1568,
  },
  {
    label: 'test-pattern, longest label at the smallest size',
    source: fixtureFor('test-pattern', { width: 280, height: 280, label: 'M'.repeat(40) }),
    width: 280,
    height: 280,
  },
];

const VARIANTS: Variant[] = [...PHOTOS, ...PATTERNS];

describe.each(VARIANTS)('$label', ({ source, width, height }) => {
  const drawn = lazy(() => draw(source));

  it('is a PNG of the size asked for, and the shared helpers read it the same way', () => {
    const { asset, bytes } = drawn();
    expect(asset.type).toBe('image');
    expect(asset.format).toBe('png');
    expect(detectImageFormat(bytes)).toBe('png');
    expect(readImageSize(bytes, 'png')).toEqual({ width, height });
    expect([drawn().width, drawn().height]).toEqual([width, height]);
  });

  it('is accepted as an attached image and stays inside the size limits and the size budget', () => {
    const { name, asset } = drawn();
    const issues = validateAssets({
      state: `See ${assetRef(name)}.`,
      questions: {},
      assets: { [name]: asset },
    });
    expect(issues).toEqual([]);
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(LIMITS.imageSidePx.min);
    expect(Math.max(width, height)).toBeLessThanOrEqual(LIMITS.imageSidePx.max);
    expect(asset.data_base64.length).toBeLessThan(300_000);
  });

  it('is an indexed PNG whose inflated pixels are the drawing reduced to the fixed palette', () => {
    const decoded = decodePng(drawn().bytes);
    expect(decoded.chunkTypes).toEqual(['IHDR', 'PLTE', 'IDAT', 'IEND']);
    expect(decoded.header).toEqual([8, 3, 0, 0, 0]);
    expect(decoded.filtersAreNone).toBe(true);
    expect([decoded.width, decoded.height]).toEqual([width, height]);

    const raster = drawFixtureRaster(specOf(source));
    expect(firstDifference(decoded.rgb, indexedToRgb(quantize(raster)))).toBe(-1);
    // Dithering moves a channel by at most one palette level, so the picture still looks like the drawing.
    let worst = 0;
    for (let i = 0; i < decoded.rgb.length; i++) {
      worst = Math.max(worst, Math.abs((decoded.rgb[i] ?? 0) - (raster.data[i] ?? 0)));
    }
    expect(worst).toBeLessThanOrEqual(LEVEL_STEP);
  });

  it('is exactly what the encoder makes of the drawing', () => {
    expect(firstDifference(drawn().bytes, encodePng(drawFixtureRaster(specOf(source))))).toBe(-1);
  });
});

describe('same fixture, same bytes', () => {
  it('draws the same bytes every time, whatever the image is called', () => {
    for (const { source } of VARIANTS) {
      expect(same(draw(source), draw(source)), JSON.stringify(source)).toBe(true);
      expect(same(draw(source), draw({ ...source, name: 'another_name' }))).toBe(true);
    }
  });

  it('gives the async function the same result as the synchronous one', async () => {
    for (const source of [
      fixtureFor('damage-photo', { severity: 'major' }),
      fixtureFor('delivery-photo', { scene: 'street' }),
      fixtureFor('test-pattern'),
    ]) {
      expect(await generateFixtureAsset(source)).toEqual(generateFixtureAssetSync(source));
    }
  });

  it('treats left-out parameters as their defaults', () => {
    const pairs: Array<[ScenarioFixture, ScenarioFixture]> = [
      [fixtureFor('damage-photo'), fixtureFor('damage-photo', { severity: 'minor' })],
      [fixtureFor('delivery-photo'), fixtureFor('delivery-photo', { scene: 'doorstep' })],
      [fixtureFor('test-pattern'), fixtureFor('test-pattern', { width: 640, height: 480 })],
    ];
    for (const [implicit, explicit] of pairs)
      expect(same(draw(implicit), draw(explicit))).toBe(true);
  });

  it('treats a left-out seed as the default seed', () => {
    for (const { source } of PHOTOS)
      expect(same(draw(source), draw(withSeed(source, DEFAULT_SEED)))).toBe(true);
  });

  it.each(PHOTOS)(
    '$label draws a different picture for every seed, including the ends of the range',
    ({ source }) => {
      const seeds = [0, 1, 2, 3, 4, 5, 6, 123_456, 2_147_483_647];
      const digests = seeds.map((seed) => sha256(draw(withSeed(source, seed)).bytes));
      expect(new Set(digests).size).toBe(seeds.length);
    },
  );

  it('draws a different picture for every severity, scene and test-pattern setting', () => {
    const digests = VARIANTS.map(({ source }) => sha256(draw(source).bytes));
    expect(new Set(digests).size).toBe(VARIANTS.length);
    expect(
      same(draw(fixtureFor('test-pattern')), draw(fixtureFor('test-pattern', { label: 'A' }))),
    ).toBe(false);
  });
});

/*
 * Golden hashes. If any of these change, the artwork, the palette or the PNG encoder changed, and so did the
 * base64 that every recorded request carrying a generated image is hashed with: the shipped recordings must
 * be re-captured. Update the values only on purpose, and never to make a failure go away.
 */
const GOLDEN: Array<{ label: string; source: ScenarioFixture; sha256: string }> = [
  {
    label: 'damage-photo with its defaults (minor)',
    source: fixtureFor('damage-photo'),
    sha256: '57227014159e4b07c6a3345e1cd3afbbe633708199417bb165fa53f66635ecf5',
  },
  {
    label: 'damage-photo, none',
    source: fixtureFor('damage-photo', { severity: 'none' }),
    sha256: 'e63f42fc32a44bd985566a2c3fa52ef84094691e516b6d3905a6ad2073f894cc',
  },
  {
    label: 'damage-photo, major',
    source: fixtureFor('damage-photo', { severity: 'major' }),
    sha256: '88fcef51550eeb59287729552b765407016b4b584b58f572e413128cd3f8c4f1',
  },
  {
    label: 'delivery-photo with its defaults (doorstep)',
    source: fixtureFor('delivery-photo'),
    sha256: '2f7a918417b939006806a44c9c1427702bf0dfa638f3b3173154063105418e0f',
  },
  {
    label: 'delivery-photo, parcel-locker',
    source: fixtureFor('delivery-photo', { scene: 'parcel-locker' }),
    sha256: '4f3999cb5a0a5e6c10c58291c28c7a8d55d95e0035099946aa96b9296f59e5f6',
  },
  {
    label: 'delivery-photo, reception-desk',
    source: fixtureFor('delivery-photo', { scene: 'reception-desk' }),
    sha256: '9b138b53e610efa957fa47872d57ca683b64b5a895e20a0ef23d979bae9e2cf6',
  },
  {
    label: 'delivery-photo, street',
    source: fixtureFor('delivery-photo', { scene: 'street' }),
    sha256: '1127d6391d24c0b3635f338f4274169313563ad6e3cd4cf8a29cf1884e0b77a1',
  },
  {
    label: 'test-pattern with its defaults (640x480)',
    source: fixtureFor('test-pattern'),
    sha256: 'd9430fc36ecd282eb11c1fe51514b4237ebc764ca552fe31d69d082c550538eb',
  },
  {
    label: 'test-pattern, 320x280 with a label',
    source: fixtureFor('test-pattern', { width: 320, height: 280, label: 'Probe 1' }),
    sha256: 'e27c25b6178a549f4d39bc9ab93a4ab2c4c3e59b5644370883eb4e76ef46405c',
  },
];

describe('golden images', () => {
  it.each(GOLDEN)('$label keeps its bytes', ({ source, sha256: expected }) => {
    expect(sha256(draw(source).bytes)).toBe(expected);
  });
});

describe('fixtures that cannot be drawn', () => {
  it('names an unknown generator and the ones there are', () => {
    const result = generateFixtureAssetSync(fixtureFor('stock-photo', undefined, 'pic'));
    expect(result.ok).toBe(false);
    const message = result.ok ? '' : result.message;
    expect(message).toContain('Image "pic"');
    expect(message).toContain('stock-photo');
    expect(message).toContain('damage-photo');
  });

  it('names the image and the parameter whose value is wrong', () => {
    const cases: Array<[ScenarioFixture, RegExp]> = [
      [fixtureFor('damage-photo', { severity: 'huge' }, 'pic'), /^Image "pic": severity: /],
      [fixtureFor('delivery-photo', { scene: 'moon' }, 'pic'), /^Image "pic": scene: /],
      [fixtureFor('test-pattern', { width: 100 }, 'pic'), /^Image "pic": width: /],
      [fixtureFor('test-pattern', { height: 1569 }, 'pic'), /^Image "pic": height: /],
      [fixtureFor('test-pattern', { width: 640.5 }, 'pic'), /^Image "pic": width: /],
      [fixtureFor('test-pattern', { label: 'x'.repeat(41) }, 'pic'), /^Image "pic": label: /],
      [fixtureFor('damage-photo', { seed: -1 }, 'pic'), /^Image "pic": seed: /],
      [fixtureFor('damage-photo', { seed: 2_147_483_648 }, 'pic'), /^Image "pic": seed: /],
    ];
    for (const [source, expected] of cases) {
      const result = generateFixtureAssetSync(source);
      expect(result.ok, JSON.stringify(source)).toBe(false);
      expect(result.ok ? '' : result.message).toMatch(expected);
    }
  });

  it('refuses a seed on a test pattern and parameters it does not know', () => {
    for (const params of [{ seed: 3 }, { colour: 'red' }]) {
      expect(generateFixtureAssetSync(fixtureFor('test-pattern', params)).ok).toBe(false);
    }
    expect(
      generateFixtureAssetSync(fixtureFor('damage-photo', { severity: 'none', width: 300 })).ok,
    ).toBe(false);
  });

  it('refuses a name that could not be referred to as image:<name>', () => {
    for (const name of ['bad name', '', '-first', 'x'.repeat(64), 'caf\u00e9']) {
      const result = generateFixtureAssetSync(fixtureFor('test-pattern', undefined, name));
      expect(result.ok, name).toBe(false);
      expect(result.ok ? '' : result.message).toContain('The image name');
    }
  });

  it('never throws, whatever the parameters are', () => {
    const odd: unknown[] = [Number.NaN, Number.POSITIVE_INFINITY, -0, '640', null, [], {}, true];
    for (const value of odd) {
      for (const params of [
        { width: value },
        { height: value },
        { severity: value },
        { scene: value },
        { seed: value },
      ]) {
        for (const generator of ['damage-photo', 'delivery-photo', 'test-pattern']) {
          expect(() => generateFixtureAssetSync(fixtureFor(generator, params))).not.toThrow();
        }
      }
    }
    const reserved = JSON.parse('{"__proto__": {"severity": "major"}}') as Record<string, unknown>;
    expect(generateFixtureAssetSync(fixtureFor('damage-photo', reserved)).ok).toBe(false);
  });
});

describe('drawing all the fixtures of a scenario', () => {
  const small = (name: string, width = 280): ScenarioFixture =>
    fixtureFor('test-pattern', { width, height: 280 }, name);

  it('draws them in order under their names', async () => {
    const { assets, problems } = await generateFixtureAssets([
      fixtureFor('damage-photo', { severity: 'none' }, 'parcel'),
      fixtureFor('delivery-photo', { scene: 'street' }, 'street'),
      small('grid'),
    ]);
    expect(problems).toEqual([]);
    expect(Object.keys(assets)).toEqual(['parcel', 'street', 'grid']);
    expect(assets['parcel']?.data_base64).toBe(
      draw(fixtureFor('damage-photo', { severity: 'none' })).asset.data_base64,
    );
  });

  it('has nothing to say about a scenario without fixtures', async () => {
    expect(await generateFixtureAssets([])).toEqual({ assets: {}, problems: [] });
  });

  it('reports a name used twice and keeps the first picture', async () => {
    const { assets, problems } = await generateFixtureAssets([
      fixtureFor('damage-photo', { severity: 'none' }, 'parcel'),
      fixtureFor('damage-photo', { severity: 'major' }, 'parcel'),
    ]);
    expect(Object.keys(assets)).toEqual(['parcel']);
    expect(problems).toEqual(['The image name "parcel" is used more than once.']);
    expect(assets['parcel']?.data_base64).toBe(
      draw(fixtureFor('damage-photo', { severity: 'none' })).asset.data_base64,
    );
  });

  it('reports a fixture that cannot be drawn and carries on with the rest', async () => {
    const { assets, problems } = await generateFixtureAssets([
      small('first'),
      fixtureFor('stock-photo', undefined, 'second'),
      small('third', 300),
    ]);
    expect(Object.keys(assets)).toEqual(['first', 'third']);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('stock-photo');
  });

  it(`stops at the ${LAB_LIMITS.maxAssetsPerRequest} images a request can carry and says so`, async () => {
    const many = Array.from({ length: LAB_LIMITS.maxAssetsPerRequest + 2 }, (_, index) =>
      small(`grid${index}`),
    );
    const { assets, problems } = await generateFixtureAssets(many);
    expect(Object.keys(assets)).toHaveLength(LAB_LIMITS.maxAssetsPerRequest);
    expect(Object.keys(assets).at(-1)).toBe(`grid${LAB_LIMITS.maxAssetsPerRequest - 1}`);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`at most ${LAB_LIMITS.maxAssetsPerRequest} images`);
  });

  it('gives the same pictures and the same problems without yielding', async () => {
    const mixed = [
      small('first'),
      fixtureFor('damage-photo', { severity: 'none' }, 'first'),
      fixtureFor('stock-photo', undefined, 'second'),
      small('third', 300),
    ];
    expect(generateFixtureAssetsSync(mixed)).toEqual(await generateFixtureAssets(mixed));
    const many = Array.from({ length: LAB_LIMITS.maxAssetsPerRequest + 2 }, (_, index) =>
      small(`grid${index}`),
    );
    expect(generateFixtureAssetsSync(many)).toEqual(await generateFixtureAssets(many));
  });
});

describe('the sample images the editor offers', () => {
  it.each(SAMPLE_IMAGES.map((sample) => ({ label: sample.label, sample })))(
    'draws "$label", and draws a different picture when it is added again',
    ({ sample }) => {
      const first = draw(sampleFixture(sample, []));
      expect(ASSET_NAME_PATTERN.test(first.name)).toBe(true);
      const again = draw(sampleFixture(sample, [first.name]));
      expect(again.name).not.toBe(first.name);
      expect(ASSET_NAME_PATTERN.test(again.name)).toBe(true);
      // Only the photo generators take a seed; a test pattern added twice is the same picture twice.
      expect(same(first, again)).toBe(!sample.seeded);
    },
  );

  it('gives the first picture of a sample the generator defaults, so it is one of the golden images', () => {
    const pairs: Array<[string, ScenarioFixture]> = [
      ['parcel-minor', fixtureFor('damage-photo')],
      ['delivery-doorstep', fixtureFor('delivery-photo')],
      ['test-pattern-640', fixtureFor('test-pattern')],
    ];
    for (const [id, defaults] of pairs) {
      const sample = SAMPLE_IMAGES.find((candidate) => candidate.id === id);
      if (!sample) throw new Error(`Missing sample ${id}`);
      expect(same(draw(sampleFixture(sample, [])), draw(defaults)), id).toBe(true);
    }
  });

  it('can all be attached to one request without a single complaint', () => {
    const assets: Record<string, ImageAsset> = {};
    for (const sample of SAMPLE_IMAGES) {
      const drawn = draw(sampleFixture(sample, Object.keys(assets)));
      assets[drawn.name] = drawn.asset;
    }
    expect(Object.keys(assets)).toHaveLength(SAMPLE_IMAGES.length);
    expect(SAMPLE_IMAGES.length).toBeLessThanOrEqual(LAB_LIMITS.maxAssetsPerRequest);
    const state = Object.keys(assets)
      .map((name) => assetRef(name))
      .join(' ');
    expect(validateAssets({ state, questions: {}, assets })).toEqual([]);
  });
});

describe('the drawing code uses only operations that every browser performs identically', () => {
  /*
   * Addition, subtraction, multiplication and division of numbers are the same in every engine, but Math.sin,
   * Math.pow and the other transcendental functions may differ in the last bit between Node and the
   * browsers. One different pixel would change the PNG, and with it the hash of every recorded request that
   * carries the image. A test in one Node process cannot see that, so the source is checked instead.
   */
  const FORBIDDEN: ReadonlyArray<readonly [what: string, pattern: RegExp]> = [
    [
      'transcendental maths',
      /\bMath\.(?:sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|exp|expm1|log|log2|log10|log1p|pow|sqrt|cbrt|hypot|random)\b/,
    ],
    ['the ** operator', /\*\*/],
    ['Rng.normal(), which uses log and cos', /\.normal\s*\(/],
    ['clocks and locales', /\b(?:Date|performance|Intl|toLocale\w*)\b/],
    [
      'Node and browser APIs',
      /\b(?:Buffer|process|document|window|globalThis|require|zlib|crypto|CompressionStream|OffscreenCanvas)\b|\bnode:/,
    ],
  ];

  const folder = new URL('../../web/src/images/', import.meta.url);
  const files = readdirSync(folder).filter((file) => file.endsWith('.ts'));

  it('checks the files that draw and encode the images', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'raster.ts',
        'palette.ts',
        'png.ts',
        'damage.ts',
        'delivery.ts',
        'pattern.ts',
        'generators.ts',
      ]),
    );
  });

  it.each(files)('%s', (file) => {
    const code = readFileSync(new URL(file, folder), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    const found = FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([what]) => what);
    expect(found).toEqual([]);
  });
});
