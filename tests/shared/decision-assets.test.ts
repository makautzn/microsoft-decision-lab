import { describe, expect, it } from 'vitest';
import {
  assetRef,
  base64ToBytes,
  bytesToBase64,
  detectImageFormat,
  findImageRefs,
  imageBudget,
  mimeTypeFor,
  pruneUnreferencedAssets,
  readImageSize,
  referencedAssetNames,
  validateAssets,
  type DecisionRequest,
} from '@shared/index';
import { GIF_BYTES, makeJpegHeader, makePng, toBase64 } from '../helpers/images';

const png = (width: number, height: number) => ({
  type: 'image' as const,
  format: 'png' as const,
  data_base64: toBase64(makePng(width, height)),
});

function request(
  partial: Partial<DecisionRequest> & Pick<DecisionRequest, 'state'>,
): DecisionRequest {
  return { questions: { q: { type: 'noul', instructions: 'Is it fine?' } }, ...partial };
}

describe('image references', () => {
  it('finds references and drops trailing punctuation', () => {
    expect(findImageRefs('See image:photo. Also (image:front-view), and image:a_b.png!')).toEqual([
      'photo',
      'front-view',
      'a_b.png',
    ]);
  });

  it('keeps duplicates because each occurrence counts toward the budget', () => {
    expect(findImageRefs('image:a image:a')).toEqual(['a', 'a']);
  });

  it('ignores look-alikes', () => {
    expect(findImageRefs('myimage:a and image: a and Image:b')).toEqual([]);
  });

  it('builds a reference from a name', () => {
    expect(assetRef('damage_1')).toBe('image:damage_1');
  });

  it('collects references from the text values of state, instructions and criteria, and ignores object keys', () => {
    const names = referencedAssetNames({
      state: { photo: 'image:front', notes: ['seen: image:back'], 'image:state_key': 'plain text' },
      questions: {
        q: {
          type: 'choice',
          instructions: 'Compare with image:reference',
          criteria: { 'matches image:option_name': 'Looks like image:label' },
        },
      },
    });
    expect(names.sort()).toEqual(['back', 'front', 'label', 'reference']);
  });
});

describe('image budget', () => {
  it('counts state references once and question references twice', () => {
    const [budget] = imageBudget({
      state: 'image:a image:b',
      questions: {
        q: { type: 'noul', instructions: 'Check image:c', criteria: { true: 'image:d shown' } },
      },
    });
    expect(budget).toMatchObject({
      question: 'q',
      stateRefs: 2,
      questionRefs: 2,
      rendered: 6,
      over: false,
      mayDoubleCount: true,
    });
  });

  it('flags a question that goes over the published limit of eight', () => {
    const refs = Array.from({ length: 9 }, (_, index) => `image:p${index}`).join(' ');
    const [budget] = imageBudget({
      state: refs,
      questions: { q: { type: 'noul', instructions: 'ok?' } },
    });
    expect(budget?.over).toBe(true);
    expect(budget?.mayDoubleCount).toBe(false);
  });
});

describe('pruneUnreferencedAssets', () => {
  it('removes images nothing points to', () => {
    const pruned = pruneUnreferencedAssets(
      request({ state: 'See image:a', assets: { a: png(300, 300), b: png(300, 300) } }),
    );
    expect(Object.keys(pruned.assets ?? {})).toEqual(['a']);
  });

  it('removes the assets field when nothing is left', () => {
    const pruned = pruneUnreferencedAssets(
      request({ state: 'No pictures', assets: { a: png(300, 300) } }),
    );
    expect(pruned).not.toHaveProperty('assets');
  });

  it('does not change the request it is given', () => {
    const original = request({ state: 'x', assets: { a: png(300, 300) } });
    pruneUnreferencedAssets(original);
    expect(Object.keys(original.assets ?? {})).toEqual(['a']);
  });
});

describe('base64 and image headers', () => {
  it('round-trips bytes, including inputs larger than one chunk', () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, index) => index % 251);
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)) ?? [])).toEqual(Array.from(bytes));
  });

  it('accepts base64 broken over lines and rejects anything else', () => {
    expect(base64ToBytes('aGVs\nbG8=')).toEqual(new TextEncoder().encode('hello'));
    expect(base64ToBytes('')).toBeNull();
    expect(base64ToBytes('not base64!')).toBeNull();
    expect(base64ToBytes('abcde')).toBeNull();
  });

  it('detects PNG and JPEG by their signatures', () => {
    expect(detectImageFormat(makePng(10, 10))).toBe('png');
    expect(detectImageFormat(makeJpegHeader(10, 10))).toBe('jpeg');
    expect(detectImageFormat(GIF_BYTES)).toBeNull();
    expect(detectImageFormat(new Uint8Array())).toBeNull();
  });

  it('reads PNG dimensions from the header', () => {
    expect(readImageSize(makePng(640, 480), 'png')).toEqual({ width: 640, height: 480 });
  });

  it('reads JPEG dimensions after skipping other segments', () => {
    expect(readImageSize(makeJpegHeader(1024, 768), 'jpeg')).toEqual({ width: 1024, height: 768 });
  });

  it('returns null for truncated data', () => {
    expect(readImageSize(makePng(10, 10).subarray(0, 20), 'png')).toBeNull();
    expect(readImageSize(Uint8Array.from([0xff, 0xd8, 0xff]), 'jpeg')).toBeNull();
  });

  it('maps formats to MIME types', () => {
    expect(mimeTypeFor('png')).toBe('image/png');
    expect(mimeTypeFor('jpeg')).toBe('image/jpeg');
  });
});

describe('validateAssets', () => {
  const codes = (value: DecisionRequest): string[] =>
    validateAssets(value).map((issue) => issue.code);

  it('is quiet for a referenced, well-formed image in range', () => {
    expect(
      validateAssets(request({ state: 'See image:front', assets: { front: png(320, 320) } })),
    ).toEqual([]);
  });

  it('errors on a reference with no attached image', () => {
    expect(codes(request({ state: 'See image:missing' }))).toEqual(['asset.ref.undeclared']);
  });

  it('errors on names that cannot be written as a reference', () => {
    expect(codes(request({ state: 'x', assets: { 'my photo': png(320, 320) } }))).toContain(
      'asset.name.invalid',
    );
  });

  it('errors on URLs and data URIs', () => {
    const state = 'image:a image:b';
    const result = codes(
      request({
        state,
        assets: {
          a: { type: 'image', format: 'png', data_base64: 'data:image/png;base64,AAAA' },
          b: { type: 'image', format: 'png', data_base64: 'https://example.com/a.png' },
        },
      }),
    );
    expect(result).toEqual(expect.arrayContaining(['asset.data_uri', 'asset.url']));
  });

  it('errors on invalid base64 and on formats the service does not take', () => {
    const result = codes(
      request({
        state: 'image:a image:b',
        assets: {
          a: { type: 'image', format: 'png', data_base64: '***' },
          b: { type: 'image', format: 'png', data_base64: toBase64(GIF_BYTES) },
        },
      }),
    );
    expect(result).toEqual(
      expect.arrayContaining(['asset.base64.invalid', 'asset.format.unsupported']),
    );
  });

  it('errors when the declared format does not match the bytes, and says how to fix it', () => {
    const issues = validateAssets(
      request({
        state: 'image:a',
        assets: { a: { type: 'image', format: 'jpeg', data_base64: toBase64(makePng(320, 320)) } },
      }),
    );
    expect(issues[0]).toMatchObject({ code: 'asset.format.mismatch', severity: 'error' });
    expect(issues[0]?.fix).toContain('png');
  });

  it('warns when a side is outside 280 to 1568 px', () => {
    expect(codes(request({ state: 'image:a', assets: { a: png(100, 400) } }))).toEqual([
      'asset.size.range',
    ]);
    expect(codes(request({ state: 'image:a', assets: { a: png(1600, 400) } }))).toEqual([
      'asset.size.range',
    ]);
    expect(codes(request({ state: 'image:a', assets: { a: png(280, 1568) } }))).toEqual([]);
  });

  it('warns about attached images that are never referenced', () => {
    expect(codes(request({ state: 'x', assets: { a: png(320, 320) } }))).toEqual([
      'asset.unreferenced',
    ]);
  });

  it('warns that a reference inside an object key is not counted, so an image only that names is unreferenced', () => {
    const issues = validateAssets(
      request({
        state: 'x',
        questions: {
          q: {
            type: 'choice',
            instructions: 'Which?',
            criteria: { 'see image:a': 'first', other: 'second' },
          },
        },
        assets: { a: png(320, 320) },
      }),
    );
    expect(issues.map((issue) => issue.code).sort()).toEqual([
      'asset.unreferenced',
      'image.ref.in_key',
    ]);
    expect(issues.find((issue) => issue.code === 'image.ref.in_key')).toMatchObject({
      severity: 'warning',
      path: 'questions.q',
      message: expect.stringContaining('image:a'),
    });
    expect(codes(request({ state: { 'image:a': 'x' }, assets: { a: png(320, 320) } }))).toContain(
      'image.ref.in_key',
    );
  });

  it('warns when too many images are attached', () => {
    const assets = Object.fromEntries(
      Array.from({ length: 17 }, (_, index) => [`i${index}`, png(300, 300)]),
    );
    expect(codes(request({ state: 'x', assets }))).toContain('asset.count');
  });

  it('warns when more images are sent than the model catalog says one call takes', () => {
    const names = Array.from({ length: 9 }, (_, index) => `p${index}`);
    const assets = Object.fromEntries(names.map((name) => [name, png(300, 300)]));
    const issues = validateAssets(
      request({ state: names.map((name) => `image:${name}`).join(' '), assets }),
    );
    expect(issues.find((issue) => issue.code === 'image.count.exceeded')).toMatchObject({
      severity: 'warning',
      message: expect.stringContaining('9 images are sent'),
    });

    const eight = Object.fromEntries(names.slice(0, 8).map((name) => [name, png(300, 300)]));
    const stateOfEight = names
      .slice(0, 8)
      .map((name) => `image:${name}`)
      .join(' ');
    expect(codes(request({ state: stateOfEight, assets: eight }))).not.toContain(
      'image.count.exceeded',
    );
  });

  it('does not count attached images that nothing references', () => {
    const assets = Object.fromEntries(
      Array.from({ length: 12 }, (_, index) => [`u${index}`, png(300, 300)]),
    );
    expect(codes(request({ state: 'x', assets }))).not.toContain('image.count.exceeded');
  });

  it('warns when a question renders more image occurrences than published', () => {
    const refs = Array.from({ length: 9 }, (_, index) => `image:p${index}`).join(' ');
    const assets = Object.fromEntries(
      Array.from({ length: 9 }, (_, index) => [`p${index}`, png(300, 300)]),
    );
    expect(codes(request({ state: refs, assets }))).toContain('image.budget.exceeded');
  });
});
