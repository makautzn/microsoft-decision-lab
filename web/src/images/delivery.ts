import type { DeliveryScene, Rng } from '@shared/index';
import { drawText, drawTextCentered } from './font';
import { chooseParcelLook, drawParcel, drawShadow, type ParcelBox } from './parcel';
import {
  createRaster,
  drawLine,
  fillEllipse,
  fillGradient,
  fillPolygon,
  fillRect,
  scatterDots,
  strokeRect,
  type Color,
  type Raster,
} from './raster';
import { PHOTO_HEIGHT, PHOTO_WIDTH, drawFloor, sceneRng, type FloorKind } from './scene';

/**
 * Flat illustrations of a parcel left at four kinds of place. Each scene draws everything from one seeded
 * stream and uses only whole-number layout and cube colours, so every platform produces the same bytes.
 */

const W = PHOTO_WIDTH;
const H = PHOTO_HEIGHT;

/** Draws a parcel standing with the bottom of its front face on `baseY`. */
function dropParcel(
  raster: Raster,
  rng: Rng,
  centreX: number,
  baseY: number,
  options: { shadow: boolean; scale?: number } = { shadow: true },
): ParcelBox {
  const scale = options.scale ?? 1;
  const w = Math.round(rng.int(58, 72) * scale);
  const h = Math.round(rng.int(38, 46) * scale);
  const dx = Math.round(rng.int(20, 25) * scale);
  const dy = Math.round(rng.int(12, 15) * scale);
  const box: ParcelBox = {
    w,
    h,
    dx,
    dy,
    x: Math.round(centreX - (w + dx) / 2),
    y: Math.round(baseY - h),
  };
  const look = chooseParcelLook(rng);
  if (options.shadow) drawShadow(raster, box);
  drawParcel(raster, box, look, { tape: 'full' });
  return box;
}

const SIDING: readonly Color[] = [0xcccc99, 0x99cccc, 0xffffcc, 0xcc9999];
interface DoorColours {
  base: Color;
  dark: Color;
  light: Color;
}

const DOORS: readonly DoorColours[] = [
  { base: 0x336699, dark: 0x003366, light: 0x6699cc },
  { base: 0x993333, dark: 0x660000, light: 0xcc6666 },
  { base: 0x339966, dark: 0x006633, light: 0x66cc99 },
  { base: 0x666699, dark: 0x333366, light: 0x9999cc },
];

function drawDoorstep(seed: number | undefined): Raster {
  const rng = sceneRng('delivery-photo', 'doorstep', seed);
  const raster = createRaster(W, H);
  fillRect(raster, 0, 0, W, 252, rng.pick(SIDING));
  for (let y = 12; y < 252; y += 14) {
    fillRect(raster, 0, y, W, 1, 0x000000, 46);
    fillRect(raster, 0, y + 1, W, 1, 0xffffff, 40);
  }

  const doorW = 124;
  const doorH = 206;
  const doorX = rng.int(56, W - 56 - doorW);
  const doorY = 30;
  const doorBottom = doorY + doorH;
  const colour = rng.pick(DOORS);
  fillRect(raster, doorX - 10, doorY - 10, doorW + 20, doorH + 10, 0xffffff);
  fillRect(raster, doorX, doorY, doorW, doorH, colour.base);
  const panelW = (doorW - 42) / 2;
  const panels: ReadonlyArray<readonly [number, number]> = [
    [doorY + 16, 62],
    [doorY + 92, 98],
  ];
  for (const [py, ph] of panels) {
    for (let column = 0; column < 2; column++) {
      const px = doorX + 14 + column * (panelW + 14);
      fillRect(raster, px, py, panelW, ph, colour.dark);
      fillRect(raster, px + 3, py + 3, panelW - 6, ph - 6, colour.light);
    }
  }
  fillRect(raster, doorX + doorW / 2 - 20, doorY + 81, 40, 8, 0xcccccc);
  fillRect(raster, doorX + doorW / 2 - 18, doorY + 83, 36, 4, 0x333333);
  fillEllipse(raster, doorX + doorW - 7, doorY + 112, 6, 6, 0xffcc33);

  fillRect(raster, doorX - 18, doorBottom, doorW + 36, 16, 0xcccccc);
  fillRect(raster, doorX - 18, doorBottom, doorW + 36, 2, 0xffffff);
  fillRect(raster, doorX - 18, doorBottom + 12, doorW + 36, 4, 0x000000, 50);
  drawFloor(raster, rng, 'concrete', doorBottom + 16);

  if (rng.chance(0.7)) {
    const side = rng.chance(0.5) ? -1 : 1;
    const cx = side < 0 ? doorX - 46 : doorX + doorW + 46;
    fillEllipse(raster, cx, 264, 26, 6, 0x000000, 44);
    fillPolygon(
      raster,
      [
        [cx - 17, 228],
        [cx + 17, 228],
        [cx + 12, 264],
        [cx - 12, 264],
      ],
      0x996633,
    );
    fillRect(raster, cx - 20, 222, 40, 8, 0xcc9966);
    fillEllipse(raster, cx, 196, 22, 26, 0x339933);
    fillEllipse(raster, cx - 14, 208, 14, 16, 0x669933);
    fillEllipse(raster, cx + 14, 206, 13, 15, 0x339966);
  }

  const matX = doorX - 8;
  const matW = doorW + 16;
  const matY = 268;
  const matH = 44;
  fillRect(raster, matX, matY, matW, matH, 0x663300);
  fillRect(raster, matX + 4, matY + 4, matW - 8, matH - 8, 0x996633);
  for (let stripe = 0; stripe < 3; stripe++) {
    fillRect(raster, matX + 4, matY + 11 + stripe * 11, matW - 8, 2, 0xcc9966);
  }
  dropParcel(raster, rng, matX + matW / 2 + rng.int(-14, 14), matY + matH - 8);
  return raster;
}

const LOCKER_DOORS: readonly Color[] = [0xffcc00, 0xff9933, 0x3399cc, 0x66cc66];

function drawParcelLocker(seed: number | undefined): Raster {
  const rng = sceneRng('delivery-photo', 'parcel-locker', seed);
  const raster = createRaster(W, H);
  fillRect(raster, 0, 0, W, H, rng.pick([0xcccccc, 0xffffcc, 0x99cccc]));
  fillGradient(raster, 0, 276, W, H - 276, 0x999999, 0x666666);
  fillRect(raster, 0, 274, W, 3, 0x000000, 60);

  const cols = 4;
  const rows = 3;
  const cellW = 66;
  const cellH = 70;
  const bankX = 36;
  const bankY = 66;
  const bankW = cols * cellW;
  const bankH = rows * cellH;
  fillRect(raster, bankX - 4, 18, bankW + 8, 38, 0x333366);
  drawTextCentered(raster, bankX + bankW / 2, 29, 'PARCEL LOCKERS', 0xffffff, 2);
  fillRect(raster, bankX - 6, bankY - 6, bankW + 12, bankH + 12, 0x666666);
  fillEllipse(raster, bankX + bankW / 2 + 10, bankY + bankH + 8, bankW / 2 + 16, 7, 0x000000, 50);

  const door = rng.pick(LOCKER_DOORS);
  const openColumn = rng.int(0, cols - 1);
  const openRow = rng.int(0, rows - 1);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < cols; column++) {
      const x = bankX + column * cellW + 2;
      const y = bankY + row * cellH + 2;
      const w = cellW - 4;
      const h = cellH - 4;
      if (row === openRow && column === openColumn) {
        fillRect(raster, x, y, w, h, 0x333333);
        fillRect(raster, x, y, 6, h, 0x000000, 90);
        fillRect(raster, x, y + h - 7, w, 7, 0x666666);
        const box: ParcelBox = {
          w: 38,
          h: 26,
          dx: 12,
          dy: 9,
          x: x + 8 + rng.int(0, 8),
          y: y + h - 7 - 26,
        };
        drawParcel(raster, box, chooseParcelLook(rng), { tape: 'full' });
        fillPolygon(
          raster,
          [
            [x - 22, y + 8],
            [x, y],
            [x, y + h],
            [x - 22, y + h - 8],
          ],
          0xffffff,
          110,
        );
        strokeRect(raster, x - 22, y + 4, 22, h - 8, 1, 0x333333, 120);
      } else {
        fillRect(raster, x, y, w, h, door);
        strokeRect(raster, x, y, w, h, 2, 0x000000, 60);
        drawText(raster, x + 5, y + 5, String(row * cols + column + 1), 0x000000);
        fillRect(raster, x + w / 2 - 8, y + h - 18, 16, 5, 0x333333);
        fillRect(raster, x + w / 2 - 2, y + h - 30, 4, 4, 0x333333);
      }
    }
  }

  const panelX = bankX + bankW + 26;
  fillRect(raster, panelX, bankY - 6, 88, 170, 0x333333);
  fillRect(raster, panelX + 8, bankY + 4, 72, 40, 0x99ccff);
  fillRect(raster, panelX + 8, bankY + 4, 72, 3, 0xffffff, 120);
  drawTextCentered(raster, panelX + 44, bankY + 12, 'ENTER', 0x003366);
  drawTextCentered(raster, panelX + 44, bankY + 26, 'CODE', 0x003366);
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '+', '0', '#'];
  keys.forEach((key, index) => {
    const kx = panelX + 8 + (index % 3) * 25;
    const ky = bankY + 56 + Math.floor(index / 3) * 26;
    fillRect(raster, kx, ky, 22, 20, 0xcccccc);
    fillRect(raster, kx, ky + 17, 22, 3, 0x000000, 70);
    drawTextCentered(raster, kx + 11, ky + 6, key, 0x000000);
  });
  return raster;
}

function drawReceptionDesk(seed: number | undefined): Raster {
  const rng = sceneRng('delivery-photo', 'reception-desk', seed);
  const raster = createRaster(W, H);
  const floorTop = 284;
  fillRect(raster, 0, 0, W, floorTop, rng.pick([0xffffcc, 0x99cccc, 0xcccc99]));
  fillRect(raster, 0, floorTop - 12, W, 12, 0xffffff);
  fillRect(raster, 0, floorTop - 12, W, 2, 0x999999, 150);
  const kind: FloorKind = rng.pick(['tile', 'wood', 'concrete'] as const);
  drawFloor(raster, rng, kind, floorTop);

  fillRect(raster, W / 2 - 104, 28, 208, 48, 0x333366);
  strokeRect(raster, W / 2 - 100, 32, 200, 40, 1, 0xffffff, 140);
  drawTextCentered(raster, W / 2, 42, 'RECEPTION', 0xffffff, 3);

  // A monitor and a bell on the counter.
  const monitorX = rng.int(40, 120);
  fillRect(raster, monitorX, 112, 76, 50, 0x333333);
  fillRect(raster, monitorX + 5, 117, 66, 38, 0x99ccff);
  fillRect(raster, monitorX + 5, 117, 66, 3, 0xffffff, 120);
  fillRect(raster, monitorX + 32, 162, 12, 12, 0x333333);
  fillRect(raster, monitorX + 20, 172, 36, 4, 0x333333);

  const top = 176;
  const topDepth = 38;
  const left = 18;
  const width = W - 36;
  fillRect(raster, left, top, width, topDepth, 0xcc9966);
  fillRect(raster, left, top + topDepth - 6, width, 6, 0x996633);
  fillRect(raster, left, top, width, 2, 0xffffcc);
  const panel = rng.pick([0x336666, 0x663333, 0x333366]);
  fillRect(raster, left + 6, top + topDepth, width - 12, 70, panel);
  for (let x = left + 6; x < left + width - 6; x += 30) {
    fillRect(raster, x, top + topDepth, 2, 70, 0x000000, 50);
    fillRect(raster, x + 2, top + topDepth, 1, 70, 0xffffff, 30);
  }
  fillRect(raster, left + 6, top + topDepth + 70, width - 12, 8, 0x333333);
  fillRect(raster, left + 6, top + topDepth, width - 12, 4, 0x000000, 60);

  const bellX = rng.int(330, 392);
  fillEllipse(raster, bellX, top + topDepth - 12, 18, 5, 0x000000, 50);
  fillEllipse(raster, bellX, top + topDepth - 16, 16, 5, 0x999999);
  fillEllipse(raster, bellX, top + topDepth - 24, 12, 11, 0xffcc33);
  fillEllipse(raster, bellX - 4, top + topDepth - 28, 3, 4, 0xffffcc);
  fillRect(raster, bellX - 2, top + topDepth - 38, 4, 5, 0x996600);

  dropParcel(raster, rng, rng.int(170, 270), top + topDepth - 12, { shadow: true, scale: 1.15 });
  return raster;
}

function drawBricks(raster: Raster, rng: Rng, height: number, base: Color): void {
  fillRect(raster, 0, 0, raster.width, height, base);
  scatterDots(raster, rng, 0, 0, raster.width, height, 120, [0xcc6666, 0x663333], 6, 70);
  for (let y = 0, row = 0; y < height; y += 10, row++) {
    fillRect(raster, 0, y, raster.width, 1, 0xcc9999, 120);
    for (let x = (row % 2) * 12; x < raster.width; x += 24)
      fillRect(raster, x, y, 1, 10, 0xcc9999, 120);
  }
}

function drawStreet(seed: number | undefined): Raster {
  const rng = sceneRng('delivery-photo', 'street', seed);
  const raster = createRaster(W, H);
  const wallHeight = 174;
  drawBricks(raster, rng, wallHeight, rng.pick([0x993333, 0x996633, 0x996666]));

  // A window, a door and the house number.
  fillRect(raster, 34, 34, 100, 88, 0xffffff);
  fillRect(raster, 40, 40, 88, 76, 0x99ccff);
  fillRect(raster, 40, 40, 88, 5, 0xffffff, 110);
  fillRect(raster, 82, 40, 4, 76, 0xffffff);
  fillRect(raster, 40, 76, 88, 4, 0xffffff);
  fillRect(raster, 28, 122, 112, 7, 0xcccccc);
  const doorColour = rng.pick(DOORS);
  fillRect(raster, 322, 40, 92, wallHeight - 40, 0xffffff);
  fillRect(raster, 328, 46, 80, wallHeight - 46, doorColour.base);
  fillRect(raster, 336, 56, 64, 44, doorColour.light);
  fillRect(raster, 336, 108, 64, 50, doorColour.light);
  fillEllipse(raster, 398, 128, 4, 4, 0xffcc33);
  fillRect(raster, 190, 58, 78, 50, 0xffffff);
  strokeRect(raster, 190, 58, 78, 50, 3, 0x003366);
  drawTextCentered(raster, 229, 70, String(rng.int(1, 99)), 0x000000, 5);

  // Pavement slabs, the kerb and the road.
  const pavementTop = wallHeight;
  const kerbTop = 268;
  fillGradient(raster, 0, pavementTop, W, kerbTop - pavementTop, 0xcccccc, 0x999999);
  const slab = 64;
  for (let x = rng.int(0, slab - 1) - slab; x < W; x += slab) {
    fillRect(raster, x, pavementTop, 2, kerbTop - pavementTop, 0x666666, 150);
  }
  for (let y = pavementTop + 36; y < kerbTop; y += 46) fillRect(raster, 0, y, W, 2, 0x666666, 150);
  fillRect(raster, 0, pavementTop, W, 6, 0x000000, 50);
  scatterDots(
    raster,
    rng,
    0,
    pavementTop,
    W,
    kerbTop - pavementTop,
    200,
    [0x666666, 0xffffff],
    2,
    100,
  );
  fillRect(raster, 0, kerbTop, W, 9, 0xffffff);
  fillRect(raster, 0, kerbTop + 9, W, 12, 0x999999);
  fillRect(raster, 0, kerbTop + 21, W, 2, 0x000000, 80);
  fillRect(raster, 0, kerbTop + 23, W, H - kerbTop - 23, 0x666666);
  scatterDots(raster, rng, 0, kerbTop + 23, W, H - kerbTop - 23, 160, [0x999999, 0x333333], 2, 120);
  drawLine(raster, 0, 322, W, 322, 3, 0xffffcc, 200);

  dropParcel(raster, rng, rng.int(120, 330), rng.int(236, 258), { shadow: true, scale: 1.2 });
  return raster;
}

export function drawDeliveryPhoto(scene: DeliveryScene, seed: number | undefined): Raster {
  switch (scene) {
    case 'doorstep':
      return drawDoorstep(seed);
    case 'parcel-locker':
      return drawParcelLocker(seed);
    case 'reception-desk':
      return drawReceptionDesk(seed);
    case 'street':
      return drawStreet(seed);
  }
}
