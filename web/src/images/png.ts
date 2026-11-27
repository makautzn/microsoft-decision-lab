import { quantize, type IndexedImage, type QuantizeOptions } from './palette';
import type { Raster } from './raster';

/**
 * A small PNG encoder with no dependencies: no zlib, no CompressionStream and no canvas, so the same bytes
 * come out in Node and in every browser.
 *
 * The output is an indexed-colour PNG (colour type 3, 8 bits per pixel) with IHDR, PLTE, one IDAT and IEND
 * chunks and nothing else. Every row uses PNG filter 0 (none). The IDAT zlib stream is either one fixed-Huffman
 * deflate block made by a greedy LZ77 matcher, or stored blocks when those are smaller. Both the matcher and the
 * bit writer are integer-only and deterministic, so the same pixels always give the same bytes.
 */

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 as PNG uses it (the same polynomial as zip and zlib). */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++)
    c = (CRC_TABLE[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Adler-32, the checksum at the end of a zlib stream. */
export function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  let i = 0;
  while (i < bytes.length) {
    // 5552 is the longest run before the sums can overflow 32 bits.
    const end = Math.min(i + 5552, bytes.length);
    for (; i < end; i++) {
      a += bytes[i] ?? 0;
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

class BitWriter {
  private buffer: Uint8Array;
  private length = 0;
  private bits = 0;
  private count = 0;

  constructor(capacity: number) {
    this.buffer = new Uint8Array(Math.max(64, capacity));
  }

  /** Writes `width` bits (at most 16) of `value`, least significant bit first, as deflate packs them. */
  write(value: number, width: number): void {
    this.bits |= value << this.count;
    this.count += width;
    while (this.count >= 8) {
      this.push(this.bits & 0xff);
      this.bits >>>= 8;
      this.count -= 8;
    }
  }

  finish(): Uint8Array {
    if (this.count > 0) this.push(this.bits & 0xff);
    return this.buffer.slice(0, this.length);
  }

  private push(byte: number): void {
    if (this.length === this.buffer.length) {
      const bigger = new Uint8Array(this.buffer.length * 2);
      bigger.set(this.buffer);
      this.buffer = bigger;
    }
    this.buffer[this.length++] = byte;
  }
}

function reverseBits(value: number, width: number): number {
  let result = 0;
  let rest = value;
  for (let i = 0; i < width; i++) {
    result = (result << 1) | (rest & 1);
    rest >>= 1;
  }
  return result;
}

// Fixed Huffman code (RFC 1951 section 3.2.6). Codes are sent most significant bit first, so they are stored
// bit-reversed for the least-significant-bit-first writer.
const LITERAL_CODES = new Uint16Array(288);
const LITERAL_BITS = new Uint8Array(288);
for (let symbol = 0; symbol < 288; symbol++) {
  let code: number;
  let bits: number;
  if (symbol < 144) {
    code = 0x30 + symbol;
    bits = 8;
  } else if (symbol < 256) {
    code = 0x190 + symbol - 144;
    bits = 9;
  } else if (symbol < 280) {
    code = symbol - 256;
    bits = 7;
  } else {
    code = 0xc0 + symbol - 280;
    bits = 8;
  }
  LITERAL_CODES[symbol] = reverseBits(code, bits);
  LITERAL_BITS[symbol] = bits;
}

const END_OF_BLOCK = 256;
const MIN_MATCH = 3;
const MAX_MATCH = 258;
const WINDOW_SIZE = 32768;

const LENGTH_BASE: number[] = [];
const LENGTH_EXTRA: number[] = [];
const DISTANCE_BASE: number[] = [];
const DISTANCE_EXTRA: number[] = [];
/** Index into LENGTH_BASE for each match length; length 258 is code index 28 (symbol 285, no extra bits). */
const LENGTH_CODE = new Uint8Array(MAX_MATCH + 1);
const DISTANCE_CODES = new Uint8Array(30);

(() => {
  let base = MIN_MATCH;
  for (let code = 0; code < 28; code++) {
    const extra = code < 8 ? 0 : (code >> 2) - 1;
    LENGTH_BASE.push(base);
    LENGTH_EXTRA.push(extra);
    for (let length = base; length < base + (1 << extra) && length < MAX_MATCH; length++)
      LENGTH_CODE[length] = code;
    base += 1 << extra;
  }
  LENGTH_CODE[MAX_MATCH] = 28;
  base = 1;
  for (let code = 0; code < 30; code++) {
    const extra = code < 4 ? 0 : (code >> 1) - 1;
    DISTANCE_BASE.push(base);
    DISTANCE_EXTRA.push(extra);
    DISTANCE_CODES[code] = reverseBits(code, 5);
    base += 1 << extra;
  }
})();

function distanceCode(distance: number): number {
  if (distance <= 4) return distance - 1;
  const n = distance - 1;
  const top = 31 - Math.clz32(n);
  return 2 * top + ((n >> (top - 1)) & 1);
}

function writeMatch(out: BitWriter, length: number, distance: number): void {
  const lengthIndex = LENGTH_CODE[length] ?? 0;
  const symbol = 257 + lengthIndex;
  out.write(LITERAL_CODES[symbol] ?? 0, LITERAL_BITS[symbol] ?? 0);
  const lengthExtra = LENGTH_EXTRA[lengthIndex] ?? 0;
  if (lengthExtra > 0) out.write(length - (LENGTH_BASE[lengthIndex] ?? 0), lengthExtra);
  const code = distanceCode(distance);
  out.write(DISTANCE_CODES[code] ?? 0, 5);
  const distanceExtra = DISTANCE_EXTRA[code] ?? 0;
  if (distanceExtra > 0) out.write(distance - (DISTANCE_BASE[code] ?? 0), distanceExtra);
}

const HASH_BITS = 15;
const HASH_SIZE = 1 << HASH_BITS;
const MAX_CHAIN = 48;
const NICE_LENGTH = 128;

function hash3(data: Uint8Array, at: number): number {
  const key = ((data[at] ?? 0) << 16) | ((data[at + 1] ?? 0) << 8) | (data[at + 2] ?? 0);
  return Math.imul(key, 0x9e3779b1) >>> (32 - HASH_BITS);
}

/** A raw deflate stream: one fixed-Huffman block, greedy LZ77 with hash chains, a 32 KiB window. */
export function deflateFixed(data: Uint8Array): Uint8Array {
  const out = new BitWriter((data.length >> 1) + 64);
  out.write(1, 1); // final block
  out.write(1, 2); // fixed Huffman codes
  const size = data.length;
  const head = new Int32Array(HASH_SIZE).fill(-1);
  const previous = new Int32Array(WINDOW_SIZE).fill(-1);

  const insert = (position: number): void => {
    if (position + MIN_MATCH > size) return;
    const h = hash3(data, position);
    previous[position & (WINDOW_SIZE - 1)] = head[h] ?? -1;
    head[h] = position;
  };

  let at = 0;
  while (at < size) {
    let bestLength = 0;
    let bestDistance = 0;
    if (at + MIN_MATCH <= size) {
      const limit = Math.min(MAX_MATCH, size - at);
      let candidate = head[hash3(data, at)] ?? -1;
      for (
        let chain = MAX_CHAIN;
        candidate >= 0 && at - candidate <= WINDOW_SIZE && chain > 0;
        chain--
      ) {
        let length = 0;
        while (length < limit && data[candidate + length] === data[at + length]) length++;
        if (length > bestLength) {
          bestLength = length;
          bestDistance = at - candidate;
          if (length >= NICE_LENGTH || length === limit) break;
        }
        const next = previous[candidate & (WINDOW_SIZE - 1)] ?? -1;
        if (next >= candidate) break;
        candidate = next;
      }
    }
    if (bestLength >= MIN_MATCH) {
      writeMatch(out, bestLength, bestDistance);
      for (let k = 0; k < bestLength; k++) insert(at + k);
      at += bestLength;
    } else {
      const literal = data[at] ?? 0;
      out.write(LITERAL_CODES[literal] ?? 0, LITERAL_BITS[literal] ?? 0);
      insert(at);
      at++;
    }
  }
  out.write(LITERAL_CODES[END_OF_BLOCK] ?? 0, LITERAL_BITS[END_OF_BLOCK] ?? 0);
  return out.finish();
}

/** A raw deflate stream of stored (uncompressed) blocks of up to 65,535 bytes. */
export function deflateStored(data: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(data.length / 65535));
  const out = new Uint8Array(data.length + blocks * 5);
  let at = 0;
  for (let block = 0; block < blocks; block++) {
    const start = block * 65535;
    const size = Math.min(65535, data.length - start);
    out[at++] = block === blocks - 1 ? 1 : 0;
    out[at++] = size & 0xff;
    out[at++] = (size >> 8) & 0xff;
    out[at++] = ~size & 0xff;
    out[at++] = (~size >> 8) & 0xff;
    out.set(data.subarray(start, start + size), at);
    at += size;
  }
  return out;
}

/** A zlib stream: the smaller of the fixed-Huffman and the stored encoding, with a header and an Adler-32. */
export function zlibCompress(data: Uint8Array): Uint8Array {
  const fixed = deflateFixed(data);
  const stored = deflateStored(data);
  const useFixed = fixed.length < stored.length;
  const body = useFixed ? fixed : stored;
  const out = new Uint8Array(body.length + 6);
  out[0] = 0x78;
  out[1] = useFixed ? 0x9c : 0x01;
  out.set(body, 2);
  writeUint32(out, out.length - 4, adler32(data));
  return out;
}

function writeUint32(target: Uint8Array, at: number, value: number): void {
  target[at] = (value >>> 24) & 0xff;
  target[at + 1] = (value >>> 16) & 0xff;
  target[at + 2] = (value >>> 8) & 0xff;
  target[at + 3] = value & 0xff;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeUint32(out, 0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  writeUint32(out, 8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** The scanlines as PNG stores them: one filter byte (0, none) before each row of palette indexes. */
export function indexedScanlines(image: IndexedImage): Uint8Array {
  const rowSize = image.width + 1;
  const out = new Uint8Array(rowSize * image.height);
  for (let y = 0; y < image.height; y++) {
    out.set(image.pixels.subarray(y * image.width, (y + 1) * image.width), y * rowSize + 1);
  }
  return out;
}

export function encodeIndexedPng(image: IndexedImage): Uint8Array {
  const header = new Uint8Array(13);
  writeUint32(header, 0, image.width);
  writeUint32(header, 4, image.height);
  header[8] = 8; // bit depth
  header[9] = 3; // colour type: indexed
  const parts = [
    Uint8Array.from(PNG_SIGNATURE),
    chunk('IHDR', header),
    chunk('PLTE', image.palette),
    chunk('IDAT', zlibCompress(indexedScanlines(image))),
    chunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Reduces the raster to the fixed palette and encodes it as an indexed PNG. */
export function encodePng(raster: Raster, options: QuantizeOptions = {}): Uint8Array {
  return encodeIndexedPng(quantize(raster, options));
}
