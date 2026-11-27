import { fillRect, type Color, type Raster } from './raster';

/**
 * A 5 by 7 bitmap font for labels on the sample images: A-Z, 0-9, space and a little punctuation. Lowercase
 * letters draw as capitals and anything else draws as a hollow box, so a label is always readable and never
 * throws. Each glyph is seven rows of five cells, '#' for ink.
 */

export const GLYPH_WIDTH = 5;
export const GLYPH_HEIGHT = 7;
/** Glyph width plus one column of space. */
export const GLYPH_ADVANCE = 6;

export const GLYPH_SOURCE: Readonly<Record<string, string>> = {
  A: '.###.|#...#|#...#|#####|#...#|#...#|#...#',
  B: '####.|#...#|#...#|####.|#...#|#...#|####.',
  C: '.###.|#...#|#....|#....|#....|#...#|.###.',
  D: '####.|#...#|#...#|#...#|#...#|#...#|####.',
  E: '#####|#....|#....|####.|#....|#....|#####',
  F: '#####|#....|#....|####.|#....|#....|#....',
  G: '.###.|#...#|#....|#.###|#...#|#...#|.###.',
  H: '#...#|#...#|#...#|#####|#...#|#...#|#...#',
  I: '.###.|..#..|..#..|..#..|..#..|..#..|.###.',
  J: '..###|...#.|...#.|...#.|...#.|#..#.|.##..',
  K: '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#',
  L: '#....|#....|#....|#....|#....|#....|#####',
  M: '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#',
  N: '#...#|##..#|#.#.#|#..##|#...#|#...#|#...#',
  O: '.###.|#...#|#...#|#...#|#...#|#...#|.###.',
  P: '####.|#...#|#...#|####.|#....|#....|#....',
  Q: '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#',
  R: '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
  S: '.####|#....|#....|.###.|....#|....#|####.',
  T: '#####|..#..|..#..|..#..|..#..|..#..|..#..',
  U: '#...#|#...#|#...#|#...#|#...#|#...#|.###.',
  V: '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..',
  W: '#...#|#...#|#...#|#.#.#|#.#.#|##.##|#...#',
  X: '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
  Y: '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..',
  Z: '#####|....#|...#.|..#..|.#...|#....|#####',
  '0': '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.',
  '1': '..#..|.##..|..#..|..#..|..#..|..#..|.###.',
  '2': '.###.|#...#|....#|...#.|..#..|.#...|#####',
  '3': '#####|...#.|..#..|...#.|....#|#...#|.###.',
  '4': '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.',
  '5': '#####|#....|####.|....#|....#|#...#|.###.',
  '6': '..##.|.#...|#....|####.|#...#|#...#|.###.',
  '7': '#####|....#|...#.|..#..|.#...|.#...|.#...',
  '8': '.###.|#...#|#...#|.###.|#...#|#...#|.###.',
  '9': '.###.|#...#|#...#|.####|....#|...#.|.##..',
  ' ': '.....|.....|.....|.....|.....|.....|.....',
  '.': '.....|.....|.....|.....|.....|.##..|.##..',
  ',': '.....|.....|.....|.....|.##..|..#..|.#...',
  ':': '.....|.##..|.##..|.....|.##..|.##..|.....',
  ';': '.....|.##..|.##..|.....|.##..|..#..|.#...',
  '-': '.....|.....|.....|#####|.....|.....|.....',
  _: '.....|.....|.....|.....|.....|.....|#####',
  '/': '....#|....#|...#.|..#..|.#...|#....|#....',
  '(': '...#.|..#..|.#...|.#...|.#...|..#..|...#.',
  ')': '.#...|..#..|...#.|...#.|...#.|..#..|.#...',
  '#': '.#.#.|.#.#.|#####|.#.#.|#####|.#.#.|.#.#.',
  '+': '.....|..#..|..#..|#####|..#..|..#..|.....',
  '!': '..#..|..#..|..#..|..#..|..#..|.....|..#..',
  '?': '.###.|#...#|....#|...#.|..#..|.....|..#..',
  "'": '..#..|..#..|.#...|.....|.....|.....|.....',
  '=': '.....|.....|#####|.....|#####|.....|.....',
  '%': '##..#|##..#|...#.|..#..|.#...|#..##|#..##',
};

const UNKNOWN = '#####|#...#|#...#|#...#|#...#|#...#|#####';

function parse(rows: string): readonly number[] {
  return rows.split('|').map((row) => {
    let bits = 0;
    for (let i = 0; i < GLYPH_WIDTH; i++) if (row[i] === '#') bits |= 1 << (GLYPH_WIDTH - 1 - i);
    return bits;
  });
}

const GLYPHS = new Map<string, readonly number[]>(
  Object.entries(GLYPH_SOURCE).map(([key, rows]) => [key, parse(rows)]),
);
const UNKNOWN_GLYPH = parse(UNKNOWN);

/**
 * The seven rows of a glyph as five-bit masks, most significant bit on the left. Only a to z are folded to
 * capitals, by code, so a label draws the same whatever Unicode case tables an engine ships.
 */
export function glyphRows(char: string): readonly number[] {
  const code = char.charCodeAt(0);
  const key =
    code >= 97 && code <= 122 && char.length === 1 ? String.fromCharCode(code - 32) : char;
  return GLYPHS.get(key) ?? UNKNOWN_GLYPH;
}

function wholeScale(scale: number): number {
  return Number.isFinite(scale) ? Math.max(1, Math.min(64, Math.floor(scale))) : 1;
}

/** The width in pixels of a text drawn at a whole-number scale (no trailing space). */
export function measureText(text: string, scale = 1): number {
  const length = [...text].length;
  return length === 0 ? 0 : (length * GLYPH_ADVANCE - 1) * wholeScale(scale);
}

export function textHeight(scale = 1): number {
  return GLYPH_HEIGHT * wholeScale(scale);
}

/** The largest whole-number scale, up to `maxScale`, at which the text fits the width (at least 1). */
export function fitTextScale(text: string, maxWidth: number, maxScale: number): number {
  for (let scale = wholeScale(maxScale); scale > 1; scale--) {
    if (measureText(text, scale) <= maxWidth) return scale;
  }
  return 1;
}

/** Draws text with its top-left corner at (x, y). Returns the width drawn. */
export function drawText(
  raster: Raster,
  x: number,
  y: number,
  text: string,
  color: Color,
  scale = 1,
): number {
  const s = wholeScale(scale);
  let cursor = x;
  for (const char of text) {
    const rows = glyphRows(char);
    for (let row = 0; row < GLYPH_HEIGHT; row++) {
      const bits = rows[row] ?? 0;
      for (let col = 0; col < GLYPH_WIDTH; col++) {
        if (bits & (1 << (GLYPH_WIDTH - 1 - col)))
          fillRect(raster, cursor + col * s, y + row * s, s, s, color);
      }
    }
    cursor += GLYPH_ADVANCE * s;
  }
  return measureText(text, s);
}

/** Draws text centred on `cx`, with its top edge at `y`. */
export function drawTextCentered(
  raster: Raster,
  cx: number,
  y: number,
  text: string,
  color: Color,
  scale = 1,
): void {
  drawText(raster, Math.round(cx - measureText(text, scale) / 2), y, text, color, scale);
}
