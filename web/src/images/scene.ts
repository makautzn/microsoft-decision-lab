import { createRng, hashSeed, type Rng } from '@shared/index';
import {
  addNoise,
  drawLine,
  fillGradient,
  fillRect,
  scatterDots,
  type Color,
  type Raster,
} from './raster';

export const PHOTO_WIDTH = 448;
export const PHOTO_HEIGHT = 336;

/** Used when a fixture gives no seed, so that leaving the seed out is still reproducible. */
export const DEFAULT_SEED = 7;

/**
 * One seeded stream for one purpose in one scene. Streams for different purposes never shift each other's
 * draws, so changing the damage does not move the parcel and the parcel does not move the wear.
 */
export function sceneRng(generator: string, stream: string, seed: number | undefined): Rng {
  return createRng(hashSeed(`${generator}:${stream}:${seed ?? DEFAULT_SEED}`));
}

export type FloorKind = 'concrete' | 'tile' | 'wood';

export const FLOOR_KINDS: readonly FloorKind[] = ['concrete', 'tile', 'wood'];

const WALLS: readonly Color[] = [0xffffcc, 0xcccccc, 0x99cccc, 0xcccc99];

const TILE_PAIRS: ReadonlyArray<readonly [Color, Color]> = [
  [0xffffcc, 0xcccc99],
  [0xcccccc, 0x999999],
  [0xcccc99, 0x999966],
];

// Pale, slightly green planks, so that brown cardboard stands out against them.
const PLANKS: readonly Color[] = [0xcccc99, 0xcccc66, 0xffffcc];

/** A wall across the top, with a skirting board along its foot. */
export function drawWall(raster: Raster, rng: Rng, wallHeight: number): void {
  const wall = rng.pick(WALLS);
  fillRect(raster, 0, 0, raster.width, wallHeight, wall);
  fillRect(raster, 0, 0, raster.width, 6, 0x000000, 24);
  const board = 14;
  fillRect(raster, 0, wallHeight - board, raster.width, board, 0xffffff);
  fillRect(raster, 0, wallHeight - board, raster.width, 2, 0x999999, 150);
  fillRect(raster, 0, wallHeight - 2, raster.width, 2, 0x000000, 50);
}

/** The floor from `top` to the bottom edge: poured concrete with joints, tiles with grout, or wooden planks. */
export function drawFloor(raster: Raster, rng: Rng, kind: FloorKind, top: number): void {
  const { width, height } = raster;
  const rows = height - top;
  if (kind === 'concrete') {
    fillGradient(raster, 0, top, width, rows, 0xcccccc, 0x999999);
    const joints = rng.int(1, 2);
    for (let i = 0; i < joints; i++) {
      const x = rng.int(60, width - 60);
      drawLine(raster, x, top, x + rng.int(-30, 30), height, 1, 0x666666, 150);
    }
    drawLine(raster, 0, top + rng.int(60, 110), width, top + rng.int(60, 110), 1, 0x666666, 140);
    scatterDots(raster, rng, 0, top, width, rows, 260, [0x666666, 0xffffff, 0x999999], 2, 110);
    return;
  }
  if (kind === 'tile') {
    const [light, dark] = rng.pick(TILE_PAIRS);
    const size = 56;
    const offsetX = rng.int(0, size - 1);
    const offsetY = rng.int(0, size - 1);
    for (let row = -1; row * size < rows + size; row++) {
      for (let column = -1; column * size < width + size; column++) {
        const color = (row + column) % 2 === 0 ? light : dark;
        fillRect(raster, column * size - offsetX, top + row * size - offsetY, size, size, color);
      }
    }
    for (let x = -offsetX; x < width; x += size) fillRect(raster, x, top, 2, rows, 0x999999);
    for (let y = top - offsetY; y < height; y += size) fillRect(raster, 0, y, width, 2, 0x999999);
    // The tile rows start below the skirting board, so square off the join with a thin shadow.
    fillRect(raster, 0, top, width, 5, 0x000000, 40);
    addNoise(raster, rng, 0, top, width, rows, 14, 0.03);
    return;
  }
  const plank = 30;
  for (let y = top, row = 0; y < height; y += plank, row++) {
    const color = rng.pick(PLANKS);
    fillRect(raster, 0, y, width, plank, color);
    fillRect(raster, 0, y, width, 1, 0x666633, 190);
    for (let grain = 0; grain < 3; grain++) {
      const gy = y + rng.int(5, plank - 6);
      const gx = rng.int(0, width - 120);
      drawLine(raster, gx, gy, gx + rng.int(60, 200), gy, 1, 0x666633, 50);
    }
    const joint = rng.int(40, width - 40) + (row % 2) * 17;
    fillRect(raster, joint, y, 2, plank, 0x666633, 200);
  }
  fillRect(raster, 0, top, width, 5, 0x000000, 40);
}
