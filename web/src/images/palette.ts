import type { Raster } from './raster';

/**
 * The fixed palette every sample image is reduced to.
 *
 * It is a 6 x 6 x 6 colour cube: each channel takes one of six evenly spaced levels (0, 51, 102, 153, 204, 255),
 * which gives 216 colours and exact greys. Level numbers run 0 to 5, and a colour's palette index is
 * 36 * red + 6 * green + blue in those numbers. The palette is the same for every image, so a PNG is only a
 * header, this palette and the pixel indexes.
 *
 * Scene code draws flat areas in cube colours, and those pass through unchanged. Anything between the levels
 * (shadows, gradients, noise) is reduced with an 8 x 8 ordered dither, a fixed Bayer matrix, using the same
 * threshold for all three channels so greys stay neutral. A channel value between two levels picks the upper
 * level where the matrix threshold is below the value's position between them, so a colour that sits 20% of
 * the way up gets the upper level on about a fifth of the pixels. The result depends only on the pixel's own
 * value and position, never on its neighbours or on any floating point maths.
 */

export const LEVELS = [0, 51, 102, 153, 204, 255] as const;
export const LEVEL_COUNT = LEVELS.length;
export const LEVEL_STEP = 51;
export const PALETTE_SIZE = LEVEL_COUNT * LEVEL_COUNT * LEVEL_COUNT;

function buildPalette(): Uint8Array {
  const palette = new Uint8Array(PALETTE_SIZE * 3);
  for (let index = 0; index < PALETTE_SIZE; index++) {
    palette[index * 3] = Math.floor(index / 36) * LEVEL_STEP;
    palette[index * 3 + 1] = (Math.floor(index / 6) % 6) * LEVEL_STEP;
    palette[index * 3 + 2] = (index % 6) * LEVEL_STEP;
  }
  return palette;
}

/** The PLTE bytes: red, green, blue for each of the 216 entries. */
export const PALETTE: Uint8Array = buildPalette();

/** The 8 x 8 Bayer matrix value (0 to 63) for a pixel position. */
export function ditherThreshold(x: number, y: number): number {
  const xi = (x ^ y) & 7;
  const yi = y & 7;
  return (
    ((xi & 1) << 5) |
    ((yi & 1) << 4) |
    ((xi & 2) << 2) |
    ((yi & 2) << 1) |
    ((xi & 4) >> 1) |
    ((yi & 4) >> 2)
  );
}

/**
 * The level number (0 to 5) for one channel value. A negative threshold means no dithering (nearest level);
 * 0 to 63 is a Bayer threshold.
 */
export function levelFor(value: number, threshold: number): number {
  if (threshold < 0) return Math.min(LEVEL_COUNT - 1, Math.floor((value + 25) / LEVEL_STEP));
  const lower = Math.floor(value / LEVEL_STEP);
  if (lower >= LEVEL_COUNT - 1) return LEVEL_COUNT - 1;
  return (value - lower * LEVEL_STEP) * 128 > (2 * threshold + 1) * LEVEL_STEP ? lower + 1 : lower;
}

/** The palette index of an RGB colour, without dithering. */
export function paletteIndex(r: number, g: number, b: number): number {
  return 36 * levelFor(r, -1) + 6 * levelFor(g, -1) + levelFor(b, -1);
}

export interface IndexedImage {
  readonly width: number;
  readonly height: number;
  /** Always PALETTE: PALETTE_SIZE entries of three bytes. */
  readonly palette: Uint8Array;
  /** One palette index per pixel, row-major. */
  readonly pixels: Uint8Array;
}

export interface QuantizeOptions {
  /** Ordered dithering (default true). Turn it off for banded but flat colour. */
  dither?: boolean;
}

export function quantize(raster: Raster, options: QuantizeOptions = {}): IndexedImage {
  const dither = options.dither ?? true;
  const { width, height, data } = raster;
  const pixels = new Uint8Array(width * height);
  let source = 0;
  let target = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const threshold = dither ? ditherThreshold(x, y) : -1;
      const red = levelFor(data[source] ?? 0, threshold);
      const green = levelFor(data[source + 1] ?? 0, threshold);
      const blue = levelFor(data[source + 2] ?? 0, threshold);
      pixels[target++] = 36 * red + 6 * green + blue;
      source += 3;
    }
  }
  return { width, height, palette: PALETTE, pixels };
}

/** Expands an indexed image back to RGB bytes. */
export function indexedToRgb(image: IndexedImage): Uint8Array {
  const rgb = new Uint8Array(image.pixels.length * 3);
  for (let i = 0; i < image.pixels.length; i++) {
    const entry = (image.pixels[i] ?? 0) * 3;
    rgb[i * 3] = image.palette[entry] ?? 0;
    rgb[i * 3 + 1] = image.palette[entry + 1] ?? 0;
    rgb[i * 3 + 2] = image.palette[entry + 2] ?? 0;
  }
  return rgb;
}
