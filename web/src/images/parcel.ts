import type { Rng } from '@shared/index';
import { drawText } from './font';
import {
  copyPolygon,
  drawLine,
  drawPolyline,
  fillEllipse,
  fillPolygon,
  fillRect,
  strokeRect,
  type Color,
  type Point,
  type Raster,
} from './raster';

/**
 * A cardboard parcel drawn as a flat illustration in oblique projection: a front face, a top face and a right
 * side, with a strip of tape and a shipping label. Colours are cube colours so flat areas stay crisp.
 */

export interface ParcelBox {
  /** Left edge of the front face. */
  x: number;
  /** Top edge of the front face. */
  y: number;
  w: number;
  h: number;
  /** How far the back of the box sits to the right of the front. */
  dx: number;
  /** How far the back of the box sits above the front. */
  dy: number;
}

interface Tint {
  front: Color;
  top: Color;
  side: Color;
  edge: Color;
}

const TINTS: readonly Tint[] = [
  { front: 0xcc9966, top: 0xffcc99, side: 0x996633, edge: 0x663300 },
  { front: 0xffcc99, top: 0xffffcc, side: 0xcc9966, edge: 0x996633 },
  { front: 0x996633, top: 0xcc9966, side: 0x663300, edge: 0x330000 },
  { front: 0xcc9933, top: 0xffcc66, side: 0x996600, edge: 0x663300 },
];

const TAPES: readonly Color[] = [0xffffcc, 0x663300, 0xffffff];

export interface ParcelLook {
  tint: Tint;
  tape: Color;
  labelOnLeft: boolean;
  digits: string;
  /** Alternating bar and gap widths for the barcode. */
  bars: ReadonlyArray<readonly [bar: number, gap: number]>;
}

/** Draws the seeded choices for a parcel (tint, tape, label side, barcode) from the layout stream. */
export function chooseParcelLook(rng: Rng): ParcelLook {
  const tint = rng.pick(TINTS);
  const tape = rng.pick(TAPES);
  const labelOnLeft = rng.chance(0.5);
  const digits = `${rng.int(1000, 9999)} ${rng.int(1000, 9999)}`;
  const bars: Array<readonly [number, number]> = [];
  for (let i = 0; i < 40; i++) bars.push([rng.int(1, 3), rng.int(1, 2)]);
  return { tint, tape, labelOnLeft, digits, bars };
}

interface Face {
  ox: number;
  oy: number;
  e1x: number;
  e1y: number;
  e2x: number;
  e2y: number;
}

export interface ParcelFaces {
  front: Face;
  top: Face;
  side: Face;
}

export function parcelFaces(box: ParcelBox): ParcelFaces {
  const { x, y, w, h, dx, dy } = box;
  return {
    front: { ox: x, oy: y, e1x: w, e1y: 0, e2x: 0, e2y: h },
    top: { ox: x, oy: y, e1x: w, e1y: 0, e2x: dx, e2y: -dy },
    side: { ox: x + w, oy: y, e1x: dx, e1y: -dy, e2x: 0, e2y: h },
  };
}

/** The point at fraction (u, v) across a face, where u follows its first edge and v its second. */
export function facePoint(face: Face, u: number, v: number): Point {
  return [face.ox + u * face.e1x + v * face.e2x, face.oy + u * face.e1y + v * face.e2y];
}

function facePolygon(face: Face): Point[] {
  return [
    facePoint(face, 0, 0),
    facePoint(face, 1, 0),
    facePoint(face, 1, 1),
    facePoint(face, 0, 1),
  ];
}

export function drawShadow(raster: Raster, box: ParcelBox): void {
  const cx = box.x + (box.w + box.dx) / 2 + 6;
  const cy = box.y + box.h - box.dy / 2 + 4;
  const rx = (box.w + box.dx) / 2 + 12;
  const ry = box.dy / 2 + 10;
  fillEllipse(raster, cx, cy, rx + 10, ry + 7, 0x000000, 22);
  fillEllipse(raster, cx, cy, rx + 5, ry + 3, 0x000000, 28);
  fillEllipse(raster, cx, cy, rx, ry, 0x000000, 36);
}

function drawBarcode(
  raster: Raster,
  look: ParcelLook,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  let cursor = x;
  for (const [bar, gap] of look.bars) {
    if (cursor + bar > x + width) break;
    fillRect(raster, cursor, y, bar, height, 0x000000);
    cursor += bar + gap;
  }
}

/** The label rectangle on the front face: bottom left or bottom right. */
export function labelRect(
  box: ParcelBox,
  look: ParcelLook,
): { x: number; y: number; w: number; h: number } {
  const w = Math.round(box.w * 0.46);
  const h = Math.round(box.h * 0.46);
  const margin = Math.round(box.w * 0.06);
  return {
    x: look.labelOnLeft ? box.x + margin : box.x + box.w - margin - w,
    y: box.y + box.h - Math.round(box.h * 0.08) - h,
    w,
    h,
  };
}

function drawLabel(raster: Raster, box: ParcelBox, look: ParcelLook): void {
  const { x, y, w, h } = labelRect(box, look);
  fillRect(raster, x, y, w, h, 0xffffff);
  strokeRect(raster, x, y, w, h, 1, 0x999999);
  if (h >= 48) {
    fillRect(raster, x + 1, y + 1, w - 2, 9, 0x000000);
    drawText(raster, x + 4, y + 2, 'PARCEL', 0xffffff);
    fillRect(raster, x + 4, y + 14, Math.round(w * 0.6), 3, 0xcccccc);
    fillRect(raster, x + 4, y + 20, Math.round(w * 0.42), 3, 0xcccccc);
    strokeRect(raster, x + w - 18, y + 13, 12, 12, 1, 0x993333);
    drawBarcode(raster, look, x + 4, y + h - 24, w - 8, 12);
    drawText(raster, x + 4, y + h - 10, look.digits, 0x333333);
  } else {
    fillRect(raster, x + 1, y + 1, w - 2, 4, 0x000000);
    drawBarcode(raster, look, x + 3, y + 8, w - 6, Math.max(4, h - 16));
    fillRect(raster, x + 3, y + h - 6, Math.round(w * 0.5), 2, 0xcccccc);
  }
}

export interface ParcelOptions {
  /** 'full' runs the tape the whole way across the top; 'ragged' stops it half way with a torn end. */
  tape: 'full' | 'ragged';
}

function drawTape(raster: Raster, box: ParcelBox, look: ParcelLook, ragged: boolean): void {
  const { x, y, w, h, dx, dy } = box;
  const half = Math.max(3, Math.round(w * 0.055));
  const mx = x + w / 2;
  const reach = ragged ? 0.5 : 1;
  const far: Point[] = ragged
    ? [
        [mx + half + dx * reach, y - dy * reach],
        [mx + dx * (reach - 0.12), y - dy * (reach - 0.12)],
        [mx - half + dx * reach, y - dy * reach],
      ]
    : [
        [mx + half + dx, y - dy],
        [mx - half + dx, y - dy],
      ];
  fillPolygon(raster, [[mx - half, y], [mx + half, y], ...far], look.tape);
  fillRect(raster, mx - half, y, half * 2, Math.round(h * (ragged ? 0.26 : 0.34)), look.tape);
}

/** Draws the box: shadow is the caller's job. The tape and label are drawn on top of the faces. */
export function drawParcel(
  raster: Raster,
  box: ParcelBox,
  look: ParcelLook,
  options: ParcelOptions,
): void {
  const { x, y, w, h, dx, dy } = box;
  const faces = parcelFaces(box);
  const { tint } = look;
  fillPolygon(raster, facePolygon(faces.top), tint.top);
  fillPolygon(raster, facePolygon(faces.side), tint.side);
  fillRect(raster, x, y, w, h, tint.front);
  const line = 1.5;
  drawPolyline(raster, facePolygon(faces.front), line, tint.edge, true);
  drawPolyline(raster, facePolygon(faces.top), line, tint.edge, true);
  drawPolyline(raster, facePolygon(faces.side), line, tint.edge, true);
  drawLine(raster, x + w / 2, y, x + w / 2 + dx, y - dy, 1, tint.edge, 150);
  drawTape(raster, box, look, options.tape === 'ragged');
  drawLabel(raster, box, look);
}

// Twelve evenly spaced unit directions, in thousandths, so no trigonometry is needed.
const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [1000, 0],
  [866, 500],
  [500, 866],
  [0, 1000],
  [-500, 866],
  [-866, 500],
  [-1000, 0],
  [-866, -500],
  [-500, -866],
  [0, -1000],
  [500, -866],
  [866, -500],
];

function around(cx: number, cy: number, radius: number, index: number): Point {
  const [ux, uy] = DIRECTIONS[index % DIRECTIONS.length] ?? [1000, 0];
  return [cx + (ux * radius) / 1000, cy + (uy * radius) / 1000];
}

/** A few seeded scratches on the three faces, kept clear of the label. */
export function drawScuffs(
  raster: Raster,
  box: ParcelBox,
  look: ParcelLook,
  wear: Rng,
  count: number,
): void {
  const faces = parcelFaces(box);
  const label = labelRect(box, look);
  const inside = (p: Point): boolean =>
    p[0] >= label.x - 3 &&
    p[0] <= label.x + label.w + 3 &&
    p[1] >= label.y - 3 &&
    p[1] <= label.y + label.h + 3;
  for (let i = 0; i < count; i++) {
    const roll = wear.int(0, 8);
    const face = roll < 5 ? faces.front : roll < 7 ? faces.side : faces.top;
    const u1 = wear.int(8, 92) / 100;
    const v1 = wear.int(8, 92) / 100;
    const u2 = Math.max(0.04, Math.min(0.96, u1 + wear.int(-18, 18) / 100));
    const v2 = Math.max(0.04, Math.min(0.96, v1 + wear.int(-10, 10) / 100));
    const from = facePoint(face, u1, v1);
    const to = facePoint(face, u2, v2);
    if (face === faces.front && (inside(from) || inside(to))) continue;
    drawLine(raster, from[0], from[1], to[0], to[1], 3, 0x663300, 140);
    drawLine(raster, from[0], from[1] - 2, to[0], to[1] - 2, 1, 0xffffcc, 220);
    drawLine(raster, from[0] + 2, from[1] + 2, to[0] + 2, to[1] + 2, 1, 0xffffcc, 170);
  }
}

/** One dent in the bottom corner opposite the label, or a crease across the side face. */
export function drawMinorDamage(raster: Raster, box: ParcelBox, look: ParcelLook, wear: Rng): void {
  const { x, y, w, h } = box;
  if (wear.chance(0.5)) {
    const size = wear.int(26, 34);
    const cornerX = look.labelOnLeft ? x + w : x;
    const sign = look.labelOnLeft ? -1 : 1;
    const bottom = y + h;
    const dent: Point[] = [
      [cornerX, bottom - size],
      [cornerX, bottom],
      [cornerX + sign * size, bottom],
    ];
    fillPolygon(raster, dent, 0x330000, 110);
    drawLine(raster, cornerX + sign * size, bottom - 1, cornerX, bottom - size, 2.5, 0x330000, 210);
    drawLine(
      raster,
      cornerX + sign * (size - 7),
      bottom - 1,
      cornerX,
      bottom - size + 7,
      2,
      0xffffcc,
      170,
    );
    drawLine(
      raster,
      cornerX + sign * (size - 14),
      bottom - 1,
      cornerX,
      bottom - size + 14,
      1.5,
      0x330000,
      120,
    );
  } else {
    const side = parcelFaces(box).side;
    const start = facePoint(side, 0.1, wear.int(55, 80) / 100);
    const end = facePoint(side, 0.9, wear.int(25, 50) / 100);
    drawLine(raster, start[0], start[1], end[0], end[1], 3, 0x330000, 190);
    drawLine(raster, start[0], start[1] + 4, end[0], end[1] + 4, 2, 0xffffcc, 170);
    drawLine(raster, start[0], start[1] - 4, end[0], end[1] - 4, 1.5, 0x330000, 90);
  }
}

/**
 * A crushed corner, a torn flap with a split in the tape, and a puncture. `backdrop` is the picture before the
 * box was drawn, used to cut the crushed corner away.
 */
export function drawMajorDamage(
  raster: Raster,
  backdrop: Raster,
  box: ParcelBox,
  look: ParcelLook,
  wear: Rng,
): void {
  const { x, y, w, dx, dy } = box;
  const { tint } = look;
  const mx = x + w / 2;

  // Torn flap: the right half of the lid is open, with the flap standing up behind it.
  fillPolygon(
    raster,
    [
      [mx, y],
      [x + w, y],
      [x + w + dx, y - dy],
      [mx + dx, y - dy],
    ],
    0x330000,
  );
  fillPolygon(
    raster,
    [
      [mx + dx, y - dy],
      [x + w + dx, y - dy],
      [x + w + dx - 5, y - dy + 9],
      [mx + dx + 6, y - dy + 9],
    ],
    0x663300,
  );
  const flap: Point[] = [
    [mx + dx + 2, y - dy],
    [x + w + dx, y - dy],
    [x + w + dx + 10, y - dy - 26],
    [mx + dx + 18, y - dy - 31],
  ];
  fillPolygon(raster, flap, tint.top);
  drawPolyline(raster, flap, 1.5, tint.edge, true);
  const tear: Point[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    tear.push([
      mx + dx * t + (i % 2 === 0 ? 0 : wear.int(2, 6)),
      y - dy * t + (i % 2 === 0 ? 0 : wear.int(1, 3)),
    ]);
  }
  drawPolyline(raster, tear, 2, tint.front);
  drawPolyline(raster, tear, 1, tint.edge);
  drawLine(
    raster,
    mx + dx * 0.55,
    y - dy * 0.55,
    mx + dx * 0.55 + 30,
    y - dy * 0.55 - 16,
    4,
    look.tape,
  );

  // Puncture on the front face, clear of the tape and the label.
  const centre = facePoint(parcelFaces(box).front, wear.int(68, 82) / 100, wear.int(16, 30) / 100);
  const radius = wear.int(9, 12);
  const rim: Point[] = [];
  for (let i = 0; i < 12; i++)
    rim.push(around(centre[0], centre[1], i % 2 === 0 ? radius * 1.7 : radius, i));
  fillPolygon(raster, rim, tint.top);
  drawPolyline(raster, rim, 1, tint.edge, true);
  fillEllipse(raster, centre[0], centre[1], radius * 0.7, radius * 0.55, 0x330000);
  for (let i = 1; i < 12; i += 4) {
    const a = around(centre[0], centre[1], radius * 0.7, i);
    const b = around(centre[0], centre[1], radius * 1.5, i);
    drawLine(raster, a[0], a[1], b[0], b[1], 1, tint.edge, 160);
  }

  // Crushed corner: the top left of the front face is cut away and creased.
  const k = wear.int(26, 34);
  const bite: Point[] = [
    [x - 14, y - 14],
    [x + k, y - 14],
    [x + k * 0.55, y + k * 0.1],
    [x + k * 0.8, y + k * 0.3],
    [x + k * 0.35, y + k * 0.42],
    [x + k * 0.5, y + k * 0.7],
    [x + k * 0.1, y + k * 0.62],
    [x - 14, y + k * 0.95],
  ];
  copyPolygon(raster, backdrop, bite);
  drawPolyline(raster, bite.slice(1, 7), 2, tint.edge);
  const crumple: ReadonlyArray<readonly [Point, Point]> = [
    [
      [x + k * 0.8, y + k * 0.3],
      [x + k * 1.5, y + k * 0.55],
    ],
    [
      [x + k * 0.5, y + k * 0.7],
      [x + k * 0.9, y + k * 1.4],
    ],
    [
      [x + k * 0.35, y + k * 0.42],
      [x + k * 1.0, y + k * 0.85],
    ],
  ];
  for (const [from, to] of crumple) {
    drawLine(raster, from[0], from[1], to[0], to[1], 1.5, 0x330000, 150);
    drawLine(raster, from[0], from[1] + 2, to[0], to[1] + 2, 1, 0xffffff, 110);
  }
}
