import { describe, expect, it } from 'vitest';
import {
  ASSET_NAME_PATTERN,
  LAB_LIMITS,
  LIMITS,
  bytesToBase64,
  parseFixture,
  validateAssets,
  type ImageAsset,
  type ImageFormat,
} from '@shared/index';
import {
  activeStateText,
  addOption,
  addQuestion,
  blankDraft,
  setStateMode,
  setStateText,
  updateLevel,
  updateOption,
  updateQuestion,
  type Draft,
  type QuestionFields,
} from '../../web/src/questions/draft';
import {
  ASSET_LIMIT_MESSAGE,
  MAX_UPLOAD_BYTES,
  addAsset,
  assetCountLabel,
  assetFocusId,
  assetMeta,
  assetRoom,
  assetSummaries,
  assetSummary,
  assetUsage,
  checkUploadedImage,
  countImageRefs,
  describeAdded,
  describeRemoved,
  focusAfterRemoval,
  formatFileSize,
  readUploads,
  removeAsset,
  uploadSizeProblem,
  type AssetSummary,
  type UploadSource,
} from '../../web/src/images/assetEdit';
import { assetNameFromFile, sanitizeAssetName, uniqueAssetName } from '../../web/src/images/names';
import { encodePng } from '../../web/src/images/png';
import { createRaster } from '../../web/src/images/raster';
import {
  SAMPLE_GROUPS,
  SAMPLE_IMAGES,
  sampleFixture,
  type SampleImage,
} from '../../web/src/images/samples';

type Kind = Parameters<typeof addQuestion>[1];

const textBytes = (text: string): Uint8Array => new TextEncoder().encode(text);

/** The first 33 bytes of a PNG. That is all the size is read from, so any size can be tested without drawing it. */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

function jpegHeader(width: number, height: number): Uint8Array {
  return Uint8Array.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x10,
    0x4a,
    0x46,
    0x49,
    0x46,
    0x00,
    0x01,
    0x01,
    0x00,
    0x00,
    0x01,
    0x00,
    0x01,
    0x00,
    0x00,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x03,
    0x01,
    0x22,
    0x00,
    0x02,
    0x11,
    0x01,
    0x03,
    0x11,
    0x01,
    0xff,
    0xd9,
  ]);
}

const imageAsset = (format: ImageFormat, bytes: Uint8Array): ImageAsset => ({
  type: 'image',
  format,
  data_base64: bytesToBase64(bytes),
});

/** Never decoded by the editing functions, so it stands in wherever only the name matters. */
const PLACEHOLDER: ImageAsset = { type: 'image', format: 'png', data_base64: 'AAAA' };

const GOOD_PNG_BYTES = encodePng(createRaster(448, 336));
const GOOD_PNG = imageAsset('png', GOOD_PNG_BYTES);

function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Missing ${what}`);
  return value;
}

function draftWithAssets(names: readonly string[]): Draft {
  return { ...blankDraft(), assets: Object.fromEntries(names.map((name) => [name, PLACEHOLDER])) };
}

const numberedNames = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `img${index}`);

/** A draft with one question of the given kind, built through the same operations the editor uses. */
function withQuestion(kind: Kind, fields: QuestionFields = {}): { draft: Draft; id: string } {
  const added = addQuestion(blankDraft(), kind);
  return { draft: updateQuestion(added.draft, added.id, fields), id: added.id };
}

const refs = (draft: Draft): Record<string, number> => Object.fromEntries(countImageRefs(draft));

describe('sanitizeAssetName', () => {
  it('turns any text into a name the server accepts', () => {
    const wanted = [
      'parcel photo',
      '  spaced  out  ',
      '.hidden',
      '__x__',
      'image:photo',
      'ünï.png',
      '***',
      '',
    ];
    wanted.push(
      'a'.repeat(100),
      '-start',
      '9lives',
      'trailing...',
      'a'.repeat(62) + '-b',
      '\n\t',
      '日本語',
    );
    for (const text of wanted) {
      const name = sanitizeAssetName(text);
      expect(
        ASSET_NAME_PATTERN.test(name),
        `${JSON.stringify(text)} gave ${JSON.stringify(name)}`,
      ).toBe(true);
      expect(name).not.toMatch(/[._-]$/);
    }
  });

  it('stays close to what was asked for', () => {
    expect(sanitizeAssetName('parcel photo')).toBe('parcel_photo');
    expect(sanitizeAssetName('  spaced  out  ')).toBe('spaced_out');
    expect(sanitizeAssetName('scan.v2')).toBe('scan.v2');
    expect(sanitizeAssetName('.hidden')).toBe('hidden');
    expect(sanitizeAssetName('image:photo')).toBe('image_photo');
    expect(sanitizeAssetName('a'.repeat(100))).toBe('a'.repeat(63));
    expect(sanitizeAssetName(`${'a'.repeat(62)}-b`)).toBe('a'.repeat(62));
  });

  it('falls back to "image" when nothing usable is left, and never returns the reserved key', () => {
    expect(sanitizeAssetName('')).toBe('image');
    expect(sanitizeAssetName('***')).toBe('image');
    expect(sanitizeAssetName('__proto__')).toBe('proto');
  });
});

describe('uniqueAssetName', () => {
  it('keeps a free name and numbers a taken one', () => {
    expect(uniqueAssetName([], 'photo')).toBe('photo');
    expect(uniqueAssetName(['photo'], 'photo')).toBe('photo_2');
    expect(uniqueAssetName(['photo', 'photo_2', 'photo_3'], 'photo')).toBe('photo_4');
    expect(uniqueAssetName(['photo', 'photo_3'], 'photo')).toBe('photo_2');
  });

  it('accepts any iterable and compares names exactly', () => {
    expect(uniqueAssetName(new Set(['Photo']), 'photo')).toBe('photo');
    expect(uniqueAssetName(new Set(['photo']), 'photo')).toBe('photo_2');
    expect(uniqueAssetName(['My_photo'], 'My photo')).toBe('My_photo_2');
  });

  it('stays within 63 characters and never leaves a separator before the number', () => {
    const long = 'a'.repeat(63);
    const next = uniqueAssetName([long], long);
    expect(next).toBe(`${'a'.repeat(61)}_2`);
    expect(ASSET_NAME_PATTERN.test(next)).toBe(true);
    expect(uniqueAssetName([long, next], long)).toBe(`${'a'.repeat(61)}_3`);
    const dashed = `${'a'.repeat(60)}-bb`;
    expect(uniqueAssetName([dashed], dashed)).toBe(`${'a'.repeat(60)}_2`);
  });

  it('is safe with names that are special on objects', () => {
    expect(uniqueAssetName(['constructor'], 'constructor')).toBe('constructor_2');
    expect(uniqueAssetName([], 'toString')).toBe('toString');
    expect(uniqueAssetName([], '__proto__')).toBe('proto');
  });
});

describe('assetNameFromFile', () => {
  it('drops the folder and the image extension', () => {
    expect(assetNameFromFile('My Photo (1).JPG')).toBe('My_Photo_1');
    expect(assetNameFromFile('C:\\pictures\\damage.png')).toBe('damage');
    expect(assetNameFromFile('/home/me/side.jpeg')).toBe('side');
    expect(assetNameFromFile('photo.final.png')).toBe('photo.final');
  });

  it('always gives a valid name', () => {
    expect(assetNameFromFile('.png')).toBe('image');
    expect(assetNameFromFile('')).toBe('image');
    expect(ASSET_NAME_PATTERN.test(assetNameFromFile('Ünïcode name.PNG'))).toBe(true);
  });
});

describe('addAsset and removeAsset', () => {
  it('attaches an image without changing the draft it was given', () => {
    const before: Draft = { ...blankDraft(), assets: Object.freeze({ first: PLACEHOLDER }) };
    const after = addAsset(before, 'second', GOOD_PNG);
    expect(Object.keys(before.assets)).toEqual(['first']);
    expect(Object.keys(after.assets)).toEqual(['first', 'second']);
    expect(after.assets.second).toBe(GOOD_PNG);
    expect(after.questions).toBe(before.questions);
    expect(after).not.toBe(before);
  });

  it('gives the image a valid name that is not taken', () => {
    let draft = blankDraft();
    draft = addAsset(draft, 'photo', PLACEHOLDER);
    draft = addAsset(draft, 'photo', PLACEHOLDER);
    draft = addAsset(draft, 'My photo!', PLACEHOLDER);
    expect(Object.keys(draft.assets)).toEqual(['photo', 'photo_2', 'My_photo']);
  });

  it('refuses to go past the lab limit, and returns the draft it was given', () => {
    const max = LAB_LIMITS.maxAssetsPerRequest;
    const almost = draftWithAssets(numberedNames(max - 1));
    expect(assetRoom(almost)).toBe(1);
    const full = addAsset(almost, 'last', PLACEHOLDER);
    expect(Object.keys(full.assets)).toHaveLength(max);
    expect(assetRoom(full)).toBe(0);
    expect(addAsset(full, 'one_more', PLACEHOLDER)).toBe(full);
    expect(assetRoom(draftWithAssets(numberedNames(max + 3)))).toBe(0);
  });

  it('removes one image and keeps the others in order', () => {
    const draft = draftWithAssets(['a', 'b', 'c']);
    const after = removeAsset(draft, 'b');
    expect(Object.keys(after.assets)).toEqual(['a', 'c']);
    expect(Object.keys(draft.assets)).toEqual(['a', 'b', 'c']);
  });

  it('returns the same draft when there is nothing to remove', () => {
    const draft = draftWithAssets(['a']);
    expect(removeAsset(draft, 'missing')).toBe(draft);
    expect(removeAsset(draft, 'constructor')).toBe(draft);
    expect(removeAsset(draft, 'toString')).toBe(draft);
  });

  it('leaves references in the text alone, so the person can see what now points nowhere', () => {
    const draft = { ...setStateText(blankDraft(), 'Look at image:a.'), assets: { a: PLACEHOLDER } };
    const after = removeAsset(draft, 'a');
    expect(after.stateText).toBe('Look at image:a.');
    expect(refs(after)).toEqual({ a: 1 });
  });
});

describe('countImageRefs', () => {
  it('counts the references in the state text, repeats included', () => {
    const draft = setStateText(
      blankDraft(),
      'Compare image:front with image:label, then image:front again.',
    );
    expect(refs(draft)).toEqual({ front: 2, label: 1 });
  });

  it('ignores trailing punctuation and not-quite references', () => {
    const draft = setStateText(
      blankDraft(),
      'See image:front. Also (image:side), image:a_ and myimage:no.',
    );
    expect(refs(draft)).toEqual({ front: 1, side: 1, a: 1 });
  });

  it('reads only the state of the active mode', () => {
    let draft = setStateText(blankDraft(), 'The text mentions image:in_text.');
    draft = setStateMode(draft, 'json');
    draft = setStateText(draft, '{"photo": "image:in_json"}');
    expect(activeStateText(draft)).toContain('in_json');
    expect(refs(draft)).toEqual({ in_json: 1 });
    expect(refs(setStateMode(draft, 'text'))).toEqual({ in_text: 1 });
  });

  it('reads the instructions and both criteria of a yes/no question', () => {
    const { draft } = withQuestion('noul', {
      instructions: 'Is image:a intact?',
      whenTrue: 'image:a shows no dent',
      whenFalse: 'image:b shows a dent',
    });
    expect(refs(draft)).toEqual({ a: 2, b: 1 });
  });

  it('reads the option descriptions that a choice question sends, not the option names, and nothing else', () => {
    const { draft: start, id } = withQuestion('choice', {
      instructions: 'Which one is image:ref?',
      whenTrue: 'image:ignored',
    });
    const [first, second] = must(start.questions[0], 'question').options;
    let draft = updateOption(start, id, must(first, 'first option').id, {
      name: 'dent',
      description: 'Looks like image:dent',
    });
    draft = updateOption(draft, id, must(second, 'second option').id, {
      name: 'see image:scratch',
    });
    draft = addOption(draft, id, ' dent ', 'image:repeated name').draft;
    draft = addOption(draft, id, '__proto__', 'image:reserved name').draft;
    expect(refs(draft)).toEqual({ ref: 1, dent: 1 });
  });

  it('reads the levels of a score question', () => {
    const { draft: start, id } = withQuestion('score', {
      instructions: 'Rate image:parcel',
      whenFalse: 'image:no',
    });
    const level = must(must(start.questions[0], 'question').levels[0], 'level');
    const draft = updateLevel(start, id, level.id, 'Visible dent, see image:dent');
    expect(refs(draft)).toEqual({ parcel: 1, dent: 1 });
  });

  it('ignores fields that the question type does not send', () => {
    const { draft: start, id } = withQuestion('noul', { instructions: 'Is it intact?' });
    const question = must(start.questions[0], 'question');
    let draft = updateOption(start, id, must(question.options[0], 'option').id, {
      description: 'image:hidden',
    });
    draft = updateLevel(draft, id, must(question.levels[0], 'level').id, 'image:hidden_too');
    expect(countImageRefs(draft).size).toBe(0);
  });

  it('adds up the state and every question', () => {
    let draft = setStateText(blankDraft(), 'Parcel in image:front.');
    draft = addQuestion(draft, 'noul').draft;
    const id = must(draft.questions[0], 'question').id;
    draft = updateQuestion(draft, id, { instructions: 'Check image:front against image:label.' });
    expect(refs(draft)).toEqual({ front: 2, label: 1 });
  });
});

describe('assetSummary', () => {
  it('describes an image that is attached and used', () => {
    const draft = {
      ...setStateText(blankDraft(), 'Photo: image:front, again image:front'),
      assets: { front: GOOD_PNG },
    };
    const summary = must(assetSummary(draft, 'front'), 'summary');
    expect(summary).toMatchObject({
      name: 'front',
      format: 'png',
      formatLabel: 'PNG',
      width: 448,
      height: 336,
      bytes: GOOD_PNG_BYTES.length,
      kilobytes: Math.round((GOOD_PNG_BYTES.length / 1024) * 10) / 10,
      references: 2,
      referenced: true,
      problem: null,
    });
    expect(summary.dataUrl).toBe(`data:image/png;base64,${GOOD_PNG.data_base64}`);
  });

  it('says when nothing refers to the image', () => {
    const draft = { ...blankDraft(), assets: { front: GOOD_PNG } };
    expect(assetSummary(draft, 'front')).toMatchObject({ references: 0, referenced: false });
  });

  it('is null for a name that is not attached, including names that exist on every object', () => {
    const draft = { ...blankDraft(), assets: { front: GOOD_PNG } };
    expect(assetSummary(draft, 'back')).toBeNull();
    expect(assetSummary(draft, 'constructor')).toBeNull();
    expect(assetSummary(draft, '__proto__')).toBeNull();
  });

  it('lists the images in the order they were attached', () => {
    const draft = draftWithAssets(['b', 'a', 'c']);
    expect(assetSummaries(draft).map((summary) => summary.name)).toEqual(['b', 'a', 'c']);
  });

  const CASES: [string, ImageAsset, string][] = [
    [
      'tiny',
      imageAsset('png', pngHeader(100, 100)),
      '100 × 100 px is outside the supported range of 280 to 1568 px per side.',
    ],
    [
      'huge',
      imageAsset('jpeg', jpegHeader(1600, 400)),
      '1600 × 400 px is outside the supported range of 280 to 1568 px per side.',
    ],
    [
      'relabelled',
      imageAsset('png', jpegHeader(640, 480)),
      'The data is a JPEG image, but it is labelled PNG.',
    ],
    ['junk', imageAsset('png', textBytes('hello world')), 'The data is not a PNG or JPEG image.'],
    [
      'cut',
      imageAsset('png', pngHeader(448, 336).subarray(0, 20)),
      'The image size could not be read.',
    ],
    [
      'bad64',
      { type: 'image', format: 'png', data_base64: '***' },
      'The image data is not valid base64.',
    ],
    [
      'uri',
      { type: 'image', format: 'png', data_base64: 'data:image/png;base64,AAAA' },
      'The image data is not valid base64.',
    ],
  ];

  it.each(CASES)(
    'explains the problem with a %s image in plain language',
    (name, asset, problem) => {
      const summary = must(
        assetSummary({ ...blankDraft(), assets: { [name]: asset } }, name),
        'summary',
      );
      expect(summary.problem).toBe(problem);
    },
  );

  it('still shows what can be shown of an image with a problem', () => {
    const draft = {
      ...blankDraft(),
      assets: {
        relabelled: imageAsset('png', jpegHeader(640, 480)),
        junk: imageAsset('png', textBytes('hello world')),
      },
    };
    expect(assetSummary(draft, 'relabelled')).toMatchObject({ width: 640, height: 480 });
    expect(assetSummary(draft, 'relabelled')?.dataUrl).toMatch(/^data:image\/jpeg;base64,/);
    expect(assetSummary(draft, 'junk')).toMatchObject({
      width: null,
      height: null,
      bytes: 11,
      dataUrl: null,
    });
  });

  it('agrees with the shared validator about which images have a problem', () => {
    const assets: Record<string, ImageAsset> = {
      good: GOOD_PNG,
      jpeg: imageAsset('jpeg', jpegHeader(640, 480)),
    };
    for (const [name, asset] of CASES) assets[name] = asset;
    const state = Object.keys(assets)
      .map((name) => `image:${name}`)
      .join(' ');
    const draft = { ...setStateText(blankDraft(), state), assets };
    const issues = validateAssets({ state, questions: {}, assets });
    for (const summary of assetSummaries(draft)) {
      const flagged = issues.some((issue) => issue.path === `assets.${summary.name}`);
      expect(summary.problem !== null, summary.name).toBe(flagged);
    }
  });
});

describe('formatFileSize', () => {
  it.each([
    [0, '0 B'],
    [-5, '0 B'],
    [Number.NaN, '0 B'],
    [1, '1 B'],
    [1023, '1023 B'],
    [1024, '1.0 KB'],
    [4403, '4.3 KB'],
    [10188, '9.9 KB'],
    [10189, '10 KB'],
    [10240, '10 KB'],
    [319488, '312 KB'],
    [1048063, '1023 KB'],
    [1048064, '1.0 MB'],
    [1048576, '1.0 MB'],
    [12939428, '12.3 MB'],
  ])('writes %d bytes as %s', (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected);
  });
});

describe('checking an uploaded file', () => {
  it('finds a problem from the size alone, before the file is read', () => {
    expect(uploadSizeProblem(1, 'a.png')).toBeNull();
    expect(uploadSizeProblem(MAX_UPLOAD_BYTES, 'a.png')).toBeNull();
    expect(uploadSizeProblem(0, 'a.png')).toBe('"a.png" is empty.');
    expect(uploadSizeProblem(MAX_UPLOAD_BYTES + 1, 'big.png')).toBe(
      '"big.png" is 10.0 MB. The limit is 10 MB.',
    );
    expect(uploadSizeProblem(13_000_000, 'photo.jpg')).toBe(
      '"photo.jpg" is 12.4 MB. The limit is 10 MB.',
    );
  });

  it('names the file in a way that always fits in a sentence', () => {
    expect(uploadSizeProblem(0)).toBe('This file is empty.');
    expect(uploadSizeProblem(0, 'C:\\pictures\\y.png')).toBe('"y.png" is empty.');
    const long = must(uploadSizeProblem(0, `${'a'.repeat(80)}.png`), 'problem');
    expect(long).toContain('…');
    expect(long.length).toBeLessThan(80);
  });

  it('accepts a PNG and a JPEG and uses the format the bytes have, not the one the name says', () => {
    const png = checkUploadedImage(GOOD_PNG_BYTES, 'front.png');
    expect(png).toEqual({ ok: true, asset: GOOD_PNG, format: 'png', width: 448, height: 336 });
    const jpeg = checkUploadedImage(jpegHeader(640, 480), 'photo.png');
    expect(jpeg).toMatchObject({ ok: true, format: 'jpeg', width: 640, height: 480 });
    expect(jpeg.ok && jpeg.asset).toEqual(imageAsset('jpeg', jpegHeader(640, 480)));
  });

  it('accepts the edges of the size range and refuses just outside it', () => {
    const { min, max } = LIMITS.imageSidePx;
    expect(checkUploadedImage(pngHeader(min, min)).ok).toBe(true);
    expect(checkUploadedImage(pngHeader(max, max)).ok).toBe(true);
    expect(checkUploadedImage(pngHeader(min - 1, 400)).ok).toBe(false);
    expect(checkUploadedImage(pngHeader(400, min - 1)).ok).toBe(false);
    expect(checkUploadedImage(pngHeader(max + 1, 400)).ok).toBe(false);
    expect(checkUploadedImage(jpegHeader(400, max + 1)).ok).toBe(false);
  });

  it('explains each way a file can be refused', () => {
    const message = (bytes: Uint8Array, name?: string): string => {
      const result = checkUploadedImage(bytes, name);
      return result.ok ? 'accepted' : result.message;
    };
    expect(message(new Uint8Array(0), 'e.png')).toBe('"e.png" is empty.');
    expect(message(textBytes('GIF89a-and-more-bytes'), 'a.gif')).toBe(
      '"a.gif" is not a PNG or JPEG image. Convert it to one of those formats and try again.',
    );
    expect(message(pngHeader(100, 100), 's.png')).toBe(
      '"s.png" is 100 × 100 px. Each side must be between 280 and 1568 px.',
    );
    expect(message(pngHeader(448, 336).subarray(0, 8), 't.png')).toBe(
      '"t.png" could not be read as a PNG image. It may be damaged.',
    );
    expect(message(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]), 't.jpg')).toBe(
      '"t.jpg" could not be read as a JPEG image. It may be damaged.',
    );
    expect(message(textBytes('not an image'))).toBe(
      'This file is not a PNG or JPEG image. Convert it to one of those formats and try again.',
    );
  });
});

interface FakeFile extends UploadSource {
  reads: number;
}

function fakeFile(name: string, bytes: Uint8Array, size = bytes.length): FakeFile {
  const file: FakeFile = {
    name,
    size,
    reads: 0,
    arrayBuffer: () => {
      file.reads += 1;
      return Promise.resolve(new Uint8Array(bytes).buffer);
    },
  };
  return file;
}

function brokenFile(name: string, synchronously = false): FakeFile {
  const file: FakeFile = {
    name,
    size: 100,
    reads: 0,
    arrayBuffer: () => {
      file.reads += 1;
      if (synchronously) throw new Error('denied');
      return Promise.reject(new Error('denied'));
    },
  };
  return file;
}

describe('readUploads', () => {
  it('reads the files in order, names them, and reports the ones it cannot use', async () => {
    const huge = fakeFile('huge.png', pngHeader(448, 336), MAX_UPLOAD_BYTES + 1);
    const files = [
      fakeFile('front.png', pngHeader(448, 336)),
      fakeFile('notes.txt', textBytes('hello')),
      brokenFile('locked.png'),
      huge,
      fakeFile('front.jpg', jpegHeader(640, 480)),
      brokenFile('sync.png', true),
    ];
    const result = await readUploads(files, []);
    expect(result.accepted.map((image) => image.name)).toEqual(['front', 'front_2']);
    expect(result.accepted.map((image) => image.fileName)).toEqual(['front.png', 'front.jpg']);
    expect(result.accepted.map((image) => image.asset.format)).toEqual(['png', 'jpeg']);
    expect(result.accepted.map((image) => [image.width, image.height])).toEqual([
      [448, 336],
      [640, 480],
    ]);
    expect(result.problems).toEqual([
      '"notes.txt" is not a PNG or JPEG image. Convert it to one of those formats and try again.',
      '"locked.png" could not be read.',
      '"huge.png" is 10.0 MB. The limit is 10 MB.',
      '"sync.png" could not be read.',
    ]);
    expect(huge.reads).toBe(0);
  });

  it('never reuses a name that is already attached', async () => {
    const result = await readUploads(
      [
        fakeFile('front.png', pngHeader(448, 336)),
        fakeFile('My Photo (1).JPG', jpegHeader(640, 480)),
      ],
      ['front', 'front_2'],
    );
    expect(result.accepted.map((image) => image.name)).toEqual(['front_3', 'My_Photo_1']);
    expect(result.problems).toEqual([]);
  });

  it('stops at the lab limit and reports the files it left out in one message', async () => {
    const existing = numberedNames(LAB_LIMITS.maxAssetsPerRequest - 1);
    const files = ['a.png', 'b.png', 'c.png'].map((name) => fakeFile(name, pngHeader(448, 336)));
    const result = await readUploads(files, existing);
    expect(result.accepted.map((image) => image.name)).toEqual(['a']);
    expect(result.problems).toEqual([`2 files were not added. ${ASSET_LIMIT_MESSAGE}`]);
    expect(files.map((file) => file.reads)).toEqual([1, 0, 0]);

    const none = await readUploads(
      files.slice(0, 2),
      numberedNames(LAB_LIMITS.maxAssetsPerRequest),
    );
    expect(none.accepted).toEqual([]);
    expect(none.problems).toEqual([`2 files were not added. ${ASSET_LIMIT_MESSAGE}`]);
    const single = await readUploads(
      [must(files[0], 'file')],
      numberedNames(LAB_LIMITS.maxAssetsPerRequest),
    );
    expect(single.problems).toEqual([`"a.png" was not added. ${ASSET_LIMIT_MESSAGE}`]);
  });

  it('does nothing for no files', async () => {
    expect(await readUploads([], ['a'])).toEqual({ accepted: [], problems: [] });
  });

  it('only accepts images that the server would accept', async () => {
    const files = [
      fakeFile('ok.png', pngHeader(448, 336)),
      fakeFile('small.png', pngHeader(100, 100)),
    ];
    const result = await readUploads(files, []);
    const assets = Object.fromEntries(result.accepted.map((image) => [image.name, image.asset]));
    const state = Object.keys(assets)
      .map((name) => `image:${name}`)
      .join(' ');
    expect(validateAssets({ state, questions: {}, assets })).toEqual([]);
    expect(result.problems).toEqual([
      '"small.png" is 100 × 100 px. Each side must be between 280 and 1568 px.',
    ]);
  });
});

describe('announcements', () => {
  it('says what was added', () => {
    expect(describeAdded([])).toBe('');
    expect(describeAdded(['a'])).toBe('Added image a.');
    expect(describeAdded(['a', 'b'])).toBe('Added 2 images: a, b.');
    expect(describeAdded(['a', 'b', 'c'])).toBe('Added 3 images: a, b, c.');
    expect(describeAdded(['a', 'b', 'c', 'd'])).toBe('Added 4 images.');
  });

  it('says what was removed, and warns when the text still refers to it', () => {
    expect(describeRemoved('a', false)).toBe('Removed a.');
    expect(describeRemoved('a', true)).toBe('Removed a. The request still refers to image:a.');
  });

  it('states the lab limit', () => {
    expect(ASSET_LIMIT_MESSAGE).toBe(
      'A request can carry at most 16 images. Remove one to add another.',
    );
  });
});

describe('what a row says', () => {
  const summaryOf = (draft: Draft, name: string): AssetSummary =>
    must(assetSummary(draft, name), name);

  it('gives the format, the pixel size and the file size', () => {
    const draft = { ...blankDraft(), assets: { front: GOOD_PNG } };
    expect(assetMeta(summaryOf(draft, 'front'))).toBe(
      `PNG, 448 × 336 px, ${formatFileSize(GOOD_PNG_BYTES.length)}`,
    );
  });

  it('says so when the size cannot be read', () => {
    const draft = {
      ...blankDraft(),
      assets: { junk: imageAsset('png', textBytes('hello world')) },
    };
    expect(assetMeta(summaryOf(draft, 'junk'))).toBe('PNG, size unknown, 11 B');
  });

  it('says whether the draft refers to the image, and how often', () => {
    const assets = { front: GOOD_PNG };
    const unused = { ...blankDraft(), assets };
    expect(assetUsage(summaryOf(unused, 'front'))).toBe('Not used yet');
    const once = { ...setStateText(blankDraft(), 'See image:front.'), assets };
    expect(assetUsage(summaryOf(once, 'front'))).toBe('Used once');
    const often = { ...setStateText(blankDraft(), 'See image:front and image:front.'), assets };
    expect(assetUsage(summaryOf(often, 'front'))).toBe('Used 2 times');
  });

  it('counts the images against the lab limit', () => {
    expect(assetCountLabel(0)).toBe('0 of 16 attached');
    expect(assetCountLabel(16)).toBe('16 of 16 attached');
  });
});

describe('keeping focus after a removal', () => {
  const names = ['a', 'b', 'c'];

  it('moves to the next image, else the previous one, else the upload button', () => {
    expect(focusAfterRemoval(names, 'a')).toBe(assetFocusId.remove('b'));
    expect(focusAfterRemoval(names, 'b')).toBe(assetFocusId.remove('c'));
    expect(focusAfterRemoval(names, 'c')).toBe(assetFocusId.remove('b'));
    expect(focusAfterRemoval(['a'], 'a')).toBe(assetFocusId.upload);
  });

  it('falls back to the upload button for a name that is not in the list', () => {
    expect(focusAfterRemoval(names, 'z')).toBe(assetFocusId.upload);
    expect(focusAfterRemoval([], 'a')).toBe(assetFocusId.upload);
  });

  it('gives every control its own id', () => {
    const ids = [assetFocusId.upload, ...names.map(assetFocusId.remove)];
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('sample images', () => {
  const sample = (id: string): SampleImage =>
    must(
      SAMPLE_IMAGES.find((candidate) => candidate.id === id),
      id,
    );

  it('offers every generator in labelled groups', () => {
    expect(SAMPLE_GROUPS.map((group) => group.label)).toEqual([
      'Parcel photos',
      'Delivery photos',
      'Test pattern',
    ]);
    const labels = SAMPLE_IMAGES.map((image) => image.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        'Damaged parcel (minor)',
        'Delivery on a doorstep',
        'Test pattern 640x480',
      ]),
    );
    expect(new Set(SAMPLE_IMAGES.map((image) => image.generator))).toEqual(
      new Set(['damage-photo', 'delivery-photo', 'test-pattern']),
    );
    for (const severity of ['none', 'minor', 'major']) {
      expect(SAMPLE_IMAGES.some((image) => image.params.severity === severity)).toBe(true);
    }
    for (const scene of ['doorstep', 'parcel-locker', 'reception-desk', 'street']) {
      expect(SAMPLE_IMAGES.some((image) => image.params.scene === scene)).toBe(true);
    }
  });

  it('has unique ids, labels and valid base names', () => {
    for (const key of ['id', 'label', 'baseName'] as const) {
      const values = SAMPLE_IMAGES.map((image) => image[key]);
      expect(new Set(values).size, key).toBe(values.length);
    }
    for (const image of SAMPLE_IMAGES)
      expect(sanitizeAssetName(image.baseName)).toBe(image.baseName);
  });

  it('turns every sample into a fixture the shared parser accepts', () => {
    for (const image of SAMPLE_IMAGES) {
      const fixture = sampleFixture(image, []);
      expect(fixture.name).toBe(image.baseName);
      expect(fixture.params).not.toHaveProperty('seed');
      const parsed = parseFixture(fixture);
      expect(parsed.ok, image.id).toBe(true);
    }
  });

  it('gives each repeat of a photo a name and a seed of its own', () => {
    const minor = sample('parcel-minor');
    const first = sampleFixture(minor, []);
    expect(first).toEqual({
      name: 'parcel_minor_damage',
      generator: 'damage-photo',
      params: { severity: 'minor' },
    });
    const second = sampleFixture(minor, [first.name]);
    expect(second).toEqual({
      name: 'parcel_minor_damage_2',
      generator: 'damage-photo',
      params: { severity: 'minor', seed: 101 },
    });
    const third = sampleFixture(minor, [first.name, second.name]);
    expect(third.name).toBe('parcel_minor_damage_3');
    expect(third.params).toEqual({ severity: 'minor', seed: 102 });
  });

  it('does not count other images as repeats', () => {
    const doorstep = sample('delivery-doorstep');
    const fixture = sampleFixture(doorstep, [
      'delivery_doorstep_extra',
      'delivery_street',
      'other',
    ]);
    expect(fixture.name).toBe('delivery_doorstep');
    expect(fixture.params).toEqual({ scene: 'doorstep' });
  });

  it('never seeds the test pattern, which takes no seed', () => {
    const pattern = sample('test-pattern-640');
    const again = sampleFixture(pattern, ['test_pattern', 'test_pattern_2']);
    expect(again.name).toBe('test_pattern_3');
    expect(again.params).toEqual({ width: 640, height: 480 });
    expect(parseFixture(again).ok).toBe(true);
  });

  it('can fill a request to the lab limit with different, valid pictures', () => {
    for (const image of SAMPLE_IMAGES) {
      const names: string[] = [];
      const seeds = new Set<unknown>();
      for (let count = 0; count < LAB_LIMITS.maxAssetsPerRequest; count++) {
        const fixture = sampleFixture(image, names);
        expect(parseFixture(fixture).ok, `${image.id} #${count}`).toBe(true);
        names.push(fixture.name);
        seeds.add(fixture.params?.seed);
      }
      expect(new Set(names).size).toBe(LAB_LIMITS.maxAssetsPerRequest);
      expect(seeds.size).toBe(image.seeded ? LAB_LIMITS.maxAssetsPerRequest : 1);
      expect(seeds.has(7)).toBe(false);
    }
  });
});
