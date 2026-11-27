import { describe, expect, it } from 'vitest';
import { createRng } from '@shared/index';
import {
  GLYPH_ADVANCE,
  GLYPH_HEIGHT,
  GLYPH_SOURCE,
  GLYPH_WIDTH,
  drawText,
  drawTextCentered,
  fitTextScale,
  glyphRows,
  measureText,
  textHeight,
} from '../../web/src/images/font';
import {
  LEVELS,
  PALETTE,
  PALETTE_SIZE,
  ditherThreshold,
  indexedToRgb,
  levelFor,
  paletteIndex,
  quantize,
} from '../../web/src/images/palette';
import {
  MAX_RASTER_SIDE,
  addNoise,
  blueOf,
  cloneRaster,
  copyPolygon,
  createRaster,
  drawLine,
  drawPolyline,
  fillEllipse,
  fillGradient,
  fillPolygon,
  fillRect,
  getPixel,
  greenOf,
  mix,
  redOf,
  rgb,
  scatterDots,
  setPixel,
  shade,
  strokeEllipse,
  strokeRect,
  type Point,
  type Raster,
} from '../../web/src/images/raster';

const BLACK = 0x000000;
const WHITE = 0xffffff;
const RED = 0xff0000;

/** Every pixel whose colour differs from the background, as "x,y" in reading order. */
function painted(raster: Raster, background: number = WHITE): string[] {
  const found: string[] = [];
  for (let y = 0; y < raster.height; y++) {
    for (let x = 0; x < raster.width; x++) {
      if (getPixel(raster, x, y) !== background) found.push(`${x},${y}`);
    }
  }
  return found;
}

function column(spot: string): number {
  return Number(spot.split(',')[0]);
}

function row(spot: string): number {
  return Number(spot.split(',')[1]);
}

describe('colour helpers', () => {
  it('packs and unpacks channels and clamps out-of-range values', () => {
    expect(rgb(1, 2, 3)).toBe(0x010203);
    expect(rgb(-5, 300, Number.NaN)).toBe(0x00ff00);
    expect([redOf(0x123456), greenOf(0x123456), blueOf(0x123456)]).toEqual([0x12, 0x34, 0x56]);
  });

  it('mixes two colours from none to all of the second', () => {
    expect(mix(BLACK, WHITE, 0)).toBe(BLACK);
    expect(mix(BLACK, WHITE, 256)).toBe(WHITE);
    expect(mix(BLACK, WHITE, 128)).toBe(0x7f7f7f);
    expect(mix(BLACK, WHITE, 9999)).toBe(WHITE);
    expect(mix(0x102030, WHITE, Number.NaN)).toBe(0x102030);
  });

  it('scales brightness by a percentage', () => {
    expect(shade(0x808080, 50)).toBe(0x404040);
    expect(shade(0x808080, 200)).toBe(WHITE);
    expect(shade(0x123456, Number.NaN)).toBe(0x123456);
  });
});

describe('raster basics', () => {
  it('fills the raster and clamps its size', () => {
    const raster = createRaster(3, 2, 0x112233);
    expect([raster.width, raster.height, raster.data.length]).toEqual([3, 2, 18]);
    expect(painted(raster, 0x112233)).toEqual([]);
    const odd = createRaster(Number.NaN, 0);
    expect([odd.width, odd.height]).toEqual([1, 1]);
    expect(createRaster(1e9, 1).width).toBe(MAX_RASTER_SIDE);
  });

  it('ignores pixel writes outside the raster and reads black there', () => {
    const raster = createRaster(3, 2);
    const outside: [number, number][] = [
      [-1, 0],
      [3, 0],
      [0, -1],
      [0, 2],
      [Number.NaN, 0],
      [0, Number.POSITIVE_INFINITY],
    ];
    for (const [x, y] of outside) {
      setPixel(raster, x, y, RED);
      expect(getPixel(raster, x, y)).toBe(0);
    }
    expect(painted(raster)).toEqual([]);
  });

  it('blends with an alpha value and treats 0 as nothing', () => {
    const raster = createRaster(2, 1, BLACK);
    setPixel(raster, 0, 0, WHITE, 128);
    setPixel(raster, 1, 0, WHITE, 0);
    expect(getPixel(raster, 0, 0)).toBe(0x808080);
    expect(getPixel(raster, 1, 0)).toBe(BLACK);
    setPixel(raster, 1, 0, WHITE, 255);
    expect(getPixel(raster, 1, 0)).toBe(WHITE);
  });

  it('copies a raster independently', () => {
    const raster = createRaster(2, 2, WHITE);
    const copy = cloneRaster(raster);
    setPixel(copy, 0, 0, RED);
    expect(getPixel(raster, 0, 0)).toBe(WHITE);
    expect(getPixel(copy, 0, 0)).toBe(RED);
  });
});

describe('shapes', () => {
  it('fills exactly the rectangle, clipped to the raster', () => {
    const raster = createRaster(6, 6);
    fillRect(raster, 1, 2, 3, 2, RED);
    expect(painted(raster)).toEqual(['1,2', '2,2', '3,2', '1,3', '2,3', '3,3']);

    const corner = createRaster(6, 6);
    fillRect(corner, -2, -2, 4, 4, RED);
    expect(painted(corner)).toEqual(['0,0', '1,0', '0,1', '1,1']);

    const backwards = createRaster(6, 1);
    fillRect(backwards, 4, 0, -2, 1, RED);
    expect(painted(backwards)).toEqual(['2,0', '3,0']);
  });

  it('clamps an unbounded rectangle and ignores NaN and empty ones without throwing', () => {
    const raster = createRaster(6, 6);
    fillRect(raster, Number.NaN, 0, 3, 3, RED);
    fillRect(raster, 0, 0, 0, 5, RED);
    fillRect(raster, 0, 0, 3, 3, RED, 0);
    expect(painted(raster)).toEqual([]);
    fillRect(raster, 2, 2, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, RED);
    expect(painted(raster)).toHaveLength(16);
  });

  it('draws a rectangle outline inside its bounds and caps its thickness at half the side', () => {
    const raster = createRaster(5, 5);
    strokeRect(raster, 0, 0, 5, 5, 1, RED);
    expect(painted(raster)).toHaveLength(16);
    expect(getPixel(raster, 2, 2)).toBe(WHITE);

    const thick = createRaster(5, 5);
    strokeRect(thick, 0, 0, 5, 5, 99, RED);
    expect(painted(thick)).toHaveLength(24);
    expect(getPixel(thick, 2, 2)).toBe(WHITE);
  });

  it('fills a symmetric ellipse and ignores a degenerate one', () => {
    const raster = createRaster(21, 21);
    fillEllipse(raster, 10.5, 10.5, 8, 8, RED);
    expect(getPixel(raster, 10, 10)).toBe(RED);
    expect(getPixel(raster, 0, 0)).toBe(WHITE);
    // The integer points within radius 8 of a pixel centre: 197.
    expect(painted(raster)).toHaveLength(197);
    let mirrored = true;
    for (let y = 0; y < 21; y++) {
      for (let x = 0; x < 21; x++) {
        if (getPixel(raster, x, y) !== getPixel(raster, 20 - x, 20 - y)) mirrored = false;
      }
    }
    expect(mirrored).toBe(true);

    const flat = createRaster(21, 21);
    fillEllipse(flat, 10.5, 10.5, 9, 3, RED);
    expect(getPixel(flat, 3, 10)).toBe(RED);
    expect(getPixel(flat, 10, 3)).toBe(WHITE);

    const none = createRaster(5, 5);
    fillEllipse(none, 2, 2, 0, 3, RED);
    fillEllipse(none, 2, 2, -3, 3, RED);
    fillEllipse(none, Number.NaN, 2, 3, 3, RED);
    expect(painted(none)).toEqual([]);
    fillEllipse(none, 2, 2, 1e9, 1e9, RED);
    expect(painted(none)).toHaveLength(25);
  });

  it('draws an ellipse outline of the requested width', () => {
    const raster = createRaster(21, 21);
    strokeEllipse(raster, 10.5, 10.5, 9, 9, 2, RED);
    expect(getPixel(raster, 10, 1)).toBe(RED);
    expect(getPixel(raster, 10, 2)).toBe(RED);
    expect(getPixel(raster, 10, 3)).toBe(WHITE);
    expect(getPixel(raster, 10, 10)).toBe(WHITE);

    const solid = createRaster(21, 21);
    const disc = createRaster(21, 21);
    strokeEllipse(solid, 10.5, 10.5, 9, 9, 50, RED);
    fillEllipse(disc, 10.5, 10.5, 9, 9, RED);
    expect(solid.data).toEqual(disc.data);

    const none = createRaster(5, 5);
    strokeEllipse(none, 2, 2, 3, 3, 0, RED);
    strokeEllipse(none, 2, 2, 3, 3, Number.NaN, RED);
    expect(painted(none)).toEqual([]);
  });

  it('draws a thick round-capped line', () => {
    const raster = createRaster(12, 11);
    drawLine(raster, 2, 5.5, 8, 5.5, 1, RED);
    expect(painted(raster)).toEqual(['1,5', '2,5', '3,5', '4,5', '5,5', '6,5', '7,5', '8,5']);

    const thick = createRaster(12, 11);
    drawLine(thick, 2, 5.5, 8, 5.5, 3, RED);
    expect(getPixel(thick, 5, 4)).toBe(RED);
    expect(getPixel(thick, 5, 6)).toBe(RED);
    expect(getPixel(thick, 5, 3)).toBe(WHITE);

    const dot = createRaster(5, 5);
    drawLine(dot, 2.5, 2.5, 2.5, 2.5, 1, RED);
    expect(painted(dot)).toEqual(['2,2']);

    const none = createRaster(5, 5);
    drawLine(none, Number.NaN, 0, 4, 4, 2, RED);
    drawLine(none, 0, 0, Number.POSITIVE_INFINITY, 4, 2, RED);
    expect(painted(none)).toEqual([]);
  });

  it('joins points with lines, closing the shape on request', () => {
    const points: Point[] = [
      [1.5, 1.5],
      [9.5, 1.5],
      [9.5, 9.5],
    ];
    const open = createRaster(12, 12);
    const closed = createRaster(12, 12);
    drawPolyline(open, points, 1, RED);
    drawPolyline(closed, points, 1, RED, true);
    expect(getPixel(open, 5, 1)).toBe(RED);
    expect(getPixel(open, 5, 5)).toBe(WHITE);
    expect(getPixel(closed, 5, 5)).toBe(RED);

    const small = createRaster(4, 4);
    drawPolyline(small, [], 1, RED);
    expect(painted(small)).toEqual([]);
    drawPolyline(small, [[1.5, 1.5]], 1, RED, true);
    expect(painted(small)).toEqual(['1,1']);
  });

  it('fills a polygon the way a rectangle would, and leaves concave notches empty', () => {
    const square = createRaster(10, 10);
    const rect = createRaster(10, 10);
    fillPolygon(
      square,
      [
        [2, 2],
        [8, 2],
        [8, 8],
        [2, 8],
      ],
      RED,
    );
    fillRect(rect, 2, 2, 6, 6, RED);
    expect(square.data).toEqual(rect.data);

    const ell = createRaster(10, 10);
    fillPolygon(
      ell,
      [
        [1, 1],
        [9, 1],
        [9, 4],
        [4, 4],
        [4, 9],
        [1, 9],
      ],
      RED,
    );
    expect(getPixel(ell, 2, 7)).toBe(RED);
    expect(getPixel(ell, 7, 2)).toBe(RED);
    expect(getPixel(ell, 7, 7)).toBe(WHITE);
  });

  it('ignores polygons with too few or non-finite points and clamps huge ones', () => {
    const raster = createRaster(6, 6);
    fillPolygon(
      raster,
      [
        [1, 1],
        [4, 4],
      ],
      RED,
    );
    fillPolygon(
      raster,
      [
        [1, 1],
        [4, Number.NaN],
        [4, 4],
      ],
      RED,
    );
    fillPolygon(
      raster,
      [
        [0, 0],
        [5, Number.POSITIVE_INFINITY],
        [5, 0],
      ],
      RED,
    );
    expect(painted(raster)).toEqual([]);
    fillPolygon(
      raster,
      [
        [-1e12, -1e12],
        [1e12, -1e12],
        [1e12, 1e12],
        [-1e12, 1e12],
      ],
      RED,
    );
    expect(painted(raster)).toHaveLength(36);
  });

  it('restores pixels inside a polygon from a snapshot', () => {
    const raster = createRaster(8, 8, 0x336699);
    const before = cloneRaster(raster);
    fillRect(raster, 0, 0, 8, 8, RED);
    const square: Point[] = [
      [2, 2],
      [6, 2],
      [6, 6],
      [2, 6],
    ];
    copyPolygon(raster, before, square);
    expect(getPixel(raster, 3, 3)).toBe(0x336699);
    expect(getPixel(raster, 1, 1)).toBe(RED);
    copyPolygon(raster, createRaster(4, 4), square);
    expect(getPixel(raster, 3, 3)).toBe(0x336699);
    const other = createRaster(4, 4, BLACK);
    copyPolygon(raster, other, [
      [0, 0],
      [8, 0],
      [8, 8],
      [0, 8],
    ]);
    expect(getPixel(raster, 0, 0)).toBe(RED);
  });

  it('draws linear gradients from the first colour to the second', () => {
    const vertical = createRaster(2, 9);
    fillGradient(vertical, 0, 0, 2, 9, BLACK, WHITE, 'vertical');
    expect(getPixel(vertical, 0, 0)).toBe(BLACK);
    expect(getPixel(vertical, 1, 8)).toBe(WHITE);
    expect(getPixel(vertical, 0, 4)).toBe(getPixel(vertical, 1, 4));
    let previous = -1;
    for (let y = 0; y < 9; y++) {
      const level = redOf(getPixel(vertical, 0, y));
      expect(level).toBeGreaterThanOrEqual(previous);
      previous = level;
    }

    const horizontal = createRaster(9, 2);
    fillGradient(horizontal, 0, 0, 9, 2, RED, BLACK, 'horizontal');
    expect(getPixel(horizontal, 0, 1)).toBe(RED);
    expect(getPixel(horizontal, 8, 0)).toBe(BLACK);

    const single = createRaster(1, 1);
    fillGradient(single, 0, 0, 1, 1, RED, BLACK);
    expect(getPixel(single, 0, 0)).toBe(RED);
  });
});

describe('seeded texture', () => {
  const noisy = (seed: number): Raster => {
    const raster = createRaster(16, 16, 0x808080);
    addNoise(raster, createRng(seed), 0, 0, 16, 16, 20, 0.5);
    return raster;
  };

  it('adds noise that repeats for a seed, differs between seeds and stays within the amount', () => {
    expect(noisy(1).data).toEqual(noisy(1).data);
    expect(noisy(1).data).not.toEqual(noisy(2).data);
    const raster = noisy(1);
    let changed = 0;
    for (const value of raster.data) {
      expect(Math.abs(value - 0x80)).toBeLessThanOrEqual(20);
      if (value !== 0x80) changed++;
    }
    expect(changed).toBeGreaterThan(0);
    expect(changed).toBeLessThan(raster.data.length);
  });

  it('adds nothing for zero density, zero amount or NaN', () => {
    const raster = createRaster(8, 8, 0x808080);
    addNoise(raster, createRng(1), 0, 0, 8, 8, 20, 0);
    addNoise(raster, createRng(1), 0, 0, 8, 8, 0, 1);
    addNoise(raster, createRng(1), 0, 0, 8, 8, Number.NaN, 1);
    addNoise(raster, createRng(1), 0, 0, 8, 8, 20, Number.NaN);
    expect(painted(raster, 0x808080)).toEqual([]);
  });

  it('scatters dots only inside the box, the same way for the same seed', () => {
    const make = (seed: number): Raster => {
      const raster = createRaster(20, 20);
      scatterDots(raster, createRng(seed), 5, 5, 10, 10, 60, [RED], 3);
      return raster;
    };
    const raster = make(4);
    const found = painted(raster);
    expect(found.length).toBeGreaterThan(0);
    for (const spot of found) {
      expect(column(spot)).toBeGreaterThanOrEqual(5);
      expect(column(spot)).toBeLessThan(15);
      expect(row(spot)).toBeGreaterThanOrEqual(5);
      expect(row(spot)).toBeLessThan(15);
    }
    expect(make(4).data).toEqual(raster.data);
    expect(make(5).data).not.toEqual(raster.data);

    const none = createRaster(5, 5);
    scatterDots(none, createRng(1), 0, 0, 5, 5, 20, []);
    scatterDots(none, createRng(1), 0, 0, 5, 5, -3, [RED]);
    expect(painted(none)).toEqual([]);
  });
});

describe('bitmap font', () => {
  it('has A to Z, 0 to 9, space and the label punctuation', () => {
    for (const char of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,:;-_/()#+!?'=%") {
      expect(GLYPH_SOURCE[char], `glyph for "${char}"`).toBeDefined();
    }
  });

  it('gives every glyph seven rows of five columns', () => {
    for (const [char, source] of Object.entries(GLYPH_SOURCE)) {
      const rows = source.split('|');
      expect(rows, `rows of "${char}"`).toHaveLength(GLYPH_HEIGHT);
      for (const line of rows) expect(line, `a row of "${char}"`).toMatch(/^[.#]{5}$/);
    }
  });

  it('folds a to z to capitals and draws a hollow box for anything else', () => {
    expect(glyphRows('a')).toEqual(glyphRows('A'));
    expect(glyphRows('z')).toEqual(glyphRows('Z'));
    const box = [31, 17, 17, 17, 17, 17, 31];
    for (const other of ['~', 'é', 'ı', 'ß', '😀', '']) expect(glyphRows(other)).toEqual(box);
  });

  it('measures text at whole-number scales', () => {
    expect(GLYPH_ADVANCE).toBe(GLYPH_WIDTH + 1);
    expect(measureText('')).toBe(0);
    expect(measureText('A')).toBe(5);
    expect(measureText('AB')).toBe(11);
    expect(measureText('AB', 2)).toBe(22);
    expect(measureText('A', 2.9)).toBe(10);
    expect(measureText('A', 0)).toBe(5);
    expect(measureText('A', Number.NaN)).toBe(5);
    expect(measureText('😀A')).toBe(11);
    expect(textHeight(3)).toBe(21);
  });

  it('picks the largest scale that fits, never below 1', () => {
    expect(fitTextScale('HELLO', 100, 8)).toBe(3);
    expect(fitTextScale('HELLO', 100, 2)).toBe(2);
    expect(fitTextScale('HELLO', 10, 8)).toBe(1);
    expect(fitTextScale('HELLO', 0, 8)).toBe(1);
  });

  it.each([1, 3])('draws a glyph pixel for pixel from its source at scale %i', (scale) => {
    for (const char of ['A', '7', '%', '#', '?']) {
      const raster = createRaster(2 + 5 * scale + 2, 2 + 7 * scale + 2, WHITE);
      drawText(raster, 2, 2, char, BLACK, scale);
      const rows = (GLYPH_SOURCE[char] ?? '').split('|');
      for (let line = 0; line < 7; line++) {
        for (let cell = 0; cell < 5; cell++) {
          const expected = rows[line]?.[cell] === '#' ? BLACK : WHITE;
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              const actual = getPixel(raster, 2 + cell * scale + dx, 2 + line * scale + dy);
              expect(actual, `${char} row ${line} column ${cell}`).toBe(expected);
            }
          }
        }
      }
    }
  });

  it('leaves one blank column between glyphs and returns the width drawn', () => {
    const raster = createRaster(14, 9, WHITE);
    expect(drawText(raster, 1, 1, 'II', BLACK)).toBe(11);
    const columns = [...new Set(painted(raster).map(column))].sort((a, b) => a - b);
    expect(columns).toEqual([2, 3, 4, 8, 9, 10]);
  });

  it('centres text on a position', () => {
    const raster = createRaster(20, 9, WHITE);
    drawTextCentered(raster, 10, 1, 'A', BLACK);
    const columns = painted(raster).map(column);
    expect(Math.min(...columns)).toBe(8);
    expect(Math.max(...columns)).toBe(12);
  });

  it('never throws when text runs off the raster', () => {
    const raster = createRaster(6, 6, WHITE);
    expect(() => {
      drawText(raster, -20, -3, 'OFF THE EDGE', BLACK, 2);
      drawText(raster, 3, 3, 'OFF THE EDGE', BLACK, 64);
      drawText(raster, Number.NaN, 0, 'NAN', BLACK);
    }).not.toThrow();
  });
});

describe('fixed palette and ordered dither', () => {
  it('is a 6 x 6 x 6 colour cube of 216 distinct colours', () => {
    expect(PALETTE_SIZE).toBe(216);
    expect(PALETTE).toHaveLength(648);
    expect(Array.from(PALETTE.slice(0, 3))).toEqual([0, 0, 0]);
    expect(Array.from(PALETTE.slice(215 * 3, 216 * 3))).toEqual([255, 255, 255]);
    const index = 36 + 12 + 3;
    expect(Array.from(PALETTE.slice(index * 3, index * 3 + 3))).toEqual([51, 102, 153]);
    const colours = new Set<string>();
    for (let i = 0; i < PALETTE_SIZE; i++) {
      const entry = Array.from(PALETTE.slice(i * 3, i * 3 + 3));
      for (const channel of entry) expect([...LEVELS]).toContain(channel);
      colours.add(entry.join(','));
    }
    expect(colours.size).toBe(216);
  });

  it('uses the 8 x 8 Bayer matrix: every threshold 0 to 63 once', () => {
    const seen: number[] = [];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) seen.push(ditherThreshold(x, y));
    expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: 64 }, (_, i) => i));
    const firstRow = [0, 1, 2, 3, 4, 5, 6, 7].map((x) => ditherThreshold(x, 0));
    expect(firstRow).toEqual([0, 32, 8, 40, 2, 34, 10, 42]);
    expect(ditherThreshold(8, 8)).toBe(ditherThreshold(0, 0));
  });

  it('rounds to the nearest level without dither', () => {
    const levels = [0, 25, 26, 127, 128, 255].map((value) => levelFor(value, -1));
    expect(levels).toEqual([0, 0, 1, 2, 3, 5]);
    expect(paletteIndex(255, 0, 51)).toBe(36 * 5 + 1);
  });

  it('keeps on-level values at every threshold and splits in-between values by position', () => {
    for (let threshold = 0; threshold < 64; threshold++) {
      LEVELS.forEach((value, level) => expect(levelFor(value, threshold)).toBe(level));
    }
    let upper = 0;
    for (let threshold = 0; threshold < 64; threshold++) {
      if (levelFor(128, threshold) === 3) upper++;
    }
    expect(upper).toBe(33);
  });

  it('quantises cube colours exactly and greys to greys', () => {
    const cube = createRaster(6, 1);
    LEVELS.forEach((value, x) => setPixel(cube, x, 0, rgb(value, 255 - value, value)));
    expect(indexedToRgb(quantize(cube))).toEqual(cube.data);

    const ramp = createRaster(256, 3);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 256; x++) setPixel(ramp, x, y, rgb(x, x, x));
    const decoded = indexedToRgb(quantize(ramp));
    for (let i = 0; i < decoded.length; i += 3) {
      expect(decoded[i]).toBe(decoded[i + 1]);
      expect(decoded[i]).toBe(decoded[i + 2]);
    }
  });

  it('is deterministic and honours the dither switch', () => {
    const raster = createRaster(16, 16, 0x808080);
    expect(quantize(raster).pixels).toEqual(quantize(raster).pixels);
    expect(new Set(quantize(raster).pixels).size).toBe(2);
    expect(new Set(quantize(raster, { dither: false }).pixels).size).toBe(1);
  });
});
