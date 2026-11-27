import { crc32 as nodeCrc32, inflateRawSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createRng, detectImageFormat, readImageSize } from '@shared/index';
import { indexedToRgb, quantize } from '../../web/src/images/palette';
import {
  adler32,
  crc32,
  deflateFixed,
  deflateStored,
  encodePng,
  indexedScanlines,
  zlibCompress,
} from '../../web/src/images/png';
import { createRaster, fillEllipse, fillRect, rgb, type Raster } from '../../web/src/images/raster';

function randomBytes(length: number, seed: number): Uint8Array {
  const rng = createRng(seed);
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) bytes[i] = rng.int(0, 255);
  return bytes;
}

function repeat(block: Uint8Array, times: number): Uint8Array {
  const out = new Uint8Array(block.length * times);
  for (let i = 0; i < times; i++) out.set(block, i * block.length);
  return out;
}

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function inflateRaw(data: Uint8Array): Uint8Array {
  return new Uint8Array(inflateRawSync(data));
}

interface Chunk {
  type: string;
  data: Uint8Array;
  crc: number;
}

function readChunks(png: Uint8Array): Chunk[] {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: Chunk[] = [];
  let at = 8;
  while (at < png.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    chunks.push({
      type,
      data: png.subarray(at + 8, at + 8 + length),
      crc: view.getUint32(at + 8 + length),
    });
    at += 12 + length;
  }
  expect(at).toBe(png.length);
  return chunks;
}

function testRaster(width: number, height: number, seed: number): Raster {
  const raster = createRaster(width, height, 0xccccff);
  const rng = createRng(seed);
  fillRect(raster, 2, 3, width / 2, height / 3, 0x993300);
  fillEllipse(raster, width * 0.6, height * 0.6, width / 4, height / 5, 0x33cc66, 128);
  for (let i = 0; i < 40; i++) {
    fillRect(
      raster,
      rng.int(0, width),
      rng.int(0, height),
      rng.int(1, 6),
      rng.int(1, 6),
      rgb(rng.int(0, 255), rng.int(0, 255), rng.int(0, 255)),
    );
  }
  return raster;
}

describe('checksums', () => {
  it('computes the standard CRC-32 and Adler-32 test vectors', () => {
    expect(crc32(bytesOf('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
    expect(adler32(bytesOf('Wikipedia'))).toBe(0x11e60398);
    expect(adler32(new Uint8Array(0))).toBe(1);
  });

  it('agrees with node:zlib CRC-32 and a straightforward Adler-32 on random and long input', () => {
    for (const length of [1, 7, 1000, 70000]) {
      const data = randomBytes(length, length);
      expect(crc32(data)).toBe(nodeCrc32(data));
    }
    const long = new Uint8Array(200000).fill(255);
    let a = 1;
    let b = 0;
    for (const byte of long) {
      a = (a + byte) % 65521;
      b = (b + a) % 65521;
    }
    expect(adler32(long)).toBe(((b << 16) | a) >>> 0);
  });
});

describe('deflate', () => {
  const block = randomBytes(30000, 99);
  const cases: Array<[string, Uint8Array]> = [
    ['empty input', new Uint8Array(0)],
    ['one byte', Uint8Array.of(7)],
    ['a short text', bytesOf('abcabcabcabc hello hello hello')],
    ['every byte value', Uint8Array.from({ length: 256 }, (_, i) => i)],
    ['a run of exactly 258', new Uint8Array(258).fill(9)],
    ['a run of 259', new Uint8Array(259).fill(9)],
    ['a long run of zeros', new Uint8Array(100000)],
    ['random bytes (mostly literals, more than one stored block)', randomBytes(70000, 5)],
    ['a block repeated at a long distance', repeat(block, 2)],
    ['short matches at assorted distances', repeat(randomBytes(37, 3), 400)],
  ];

  it.each(cases)('round-trips %s with the fixed-Huffman encoder', (_name, input) => {
    expect(Array.from(inflateRaw(deflateFixed(input)))).toEqual(Array.from(input));
  });

  it.each(cases)('round-trips %s with stored blocks', (_name, input) => {
    expect(Array.from(inflateRaw(deflateStored(input)))).toEqual(Array.from(input));
  });

  it('compresses repetitive data far below its size and never beyond stored size', () => {
    expect(deflateFixed(new Uint8Array(100000)).length).toBeLessThan(1000);
    const random = randomBytes(5000, 11);
    expect(zlibCompress(random).length).toBeLessThanOrEqual(random.length + 11);
  });

  it('wraps either encoding as a valid zlib stream', () => {
    for (const [, input] of cases) {
      const stream = zlibCompress(input);
      expect(((stream[0] ?? 0) * 256 + (stream[1] ?? 0)) % 31).toBe(0);
      expect(Array.from(new Uint8Array(inflateSync(stream)))).toEqual(Array.from(input));
    }
  });
});

describe('encodePng', () => {
  const raster = testRaster(96, 64, 4);
  const png = encodePng(raster);
  const chunks = readChunks(png);

  it('writes the signature and the four chunks of an indexed PNG, nothing else', () => {
    expect(Array.from(png.subarray(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(chunks.map((chunk) => chunk.type)).toEqual(['IHDR', 'PLTE', 'IDAT', 'IEND']);
    expect(chunks[3]?.data.length).toBe(0);
  });

  it('describes the image in IHDR and the fixed palette in PLTE', () => {
    const header = chunks[0]?.data ?? new Uint8Array(0);
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    expect(header.length).toBe(13);
    expect([view.getUint32(0), view.getUint32(4)]).toEqual([96, 64]);
    expect(Array.from(header.subarray(8))).toEqual([8, 3, 0, 0, 0]);
    expect(chunks[1]?.data.length).toBe(216 * 3);
    expect(Array.from(chunks[1]?.data ?? [])).toEqual(Array.from(quantize(raster).palette));
  });

  it('gives every chunk a correct CRC', () => {
    for (const chunk of chunks) {
      const typed = new Uint8Array(4 + chunk.data.length);
      typed.set(bytesOf(chunk.type), 0);
      typed.set(chunk.data, 4);
      expect(chunk.crc).toBe(nodeCrc32(typed));
    }
  });

  it('stores the quantised pixels so that inflating the IDAT gives them back', () => {
    const indexed = quantize(raster);
    const scanlines = new Uint8Array(inflateSync(chunks[2]?.data ?? new Uint8Array(0)));
    expect(scanlines.length).toBe((96 + 1) * 64);
    expect(Array.from(scanlines)).toEqual(Array.from(indexedScanlines(indexed)));
    for (let y = 0; y < 64; y++) expect(scanlines[y * 97]).toBe(0);
    for (let y = 0; y < 64; y++) {
      expect(Array.from(scanlines.subarray(y * 97 + 1, y * 97 + 97))).toEqual(
        Array.from(indexed.pixels.subarray(y * 96, (y + 1) * 96)),
      );
    }
  });

  it('keeps flat cube colours exact and approximates the rest', () => {
    const flat = createRaster(16, 16, 0x993366);
    const rgbBack = indexedToRgb(quantize(flat));
    expect(Array.from(rgbBack.subarray(0, 3))).toEqual([0x99, 0x33, 0x66]);
    expect(rgbBack.every((value, i) => value === [0x99, 0x33, 0x66][i % 3])).toBe(true);
  });

  it('is recognised by the shared image helpers', () => {
    expect(detectImageFormat(png)).toBe('png');
    expect(readImageSize(png, 'png')).toEqual({ width: 96, height: 64 });
  });

  it('handles tiny and awkward sizes', () => {
    for (const [width, height] of [
      [1, 1],
      [3, 2],
      [257, 5],
      [5, 257],
    ] as const) {
      const small = testRaster(width, height, width * 31 + height);
      const bytes = encodePng(small);
      const parts = readChunks(bytes);
      const scanlines = new Uint8Array(inflateSync(parts[2]?.data ?? new Uint8Array(0)));
      expect(Array.from(scanlines)).toEqual(Array.from(indexedScanlines(quantize(small))));
      expect(readImageSize(bytes, 'png')).toEqual({ width, height });
    }
  });

  it('is deterministic and responds to the dither option', () => {
    expect(Array.from(encodePng(testRaster(96, 64, 4)))).toEqual(Array.from(png));
    const gradient = createRaster(64, 64, 0x808080);
    fillRect(gradient, 0, 0, 64, 32, 0x7a7a7a);
    expect(Array.from(encodePng(gradient, { dither: false }))).not.toEqual(
      Array.from(encodePng(gradient)),
    );
  });
});
