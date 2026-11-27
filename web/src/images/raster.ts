import type { Rng } from '@shared/index';

/**
 * RGB drawing primitives for the sample-image generators.
 *
 * The generated PNGs must be byte-identical in Node and in every browser, because record and replay hash the
 * request body including each image's base64. So this module, and everything built on it, sticks to the
 * arithmetic that every JavaScript engine must agree on: IEEE-754 `+ - * /`, floor, ceil, round, min, max, abs,
 * `Math.imul` and integer bit operations. It never calls sin, cos, atan2, pow, exp, log, sqrt or hypot, whose
 * last bit may differ between engines. All randomness comes from the seeded `createRng` in the shared folder.
 *
 * Every primitive clamps its arguments to the raster and ignores nonsense (NaN, infinities, empty or negative
 * sizes) instead of throwing, so a scene never fails halfway through because of an odd seed.
 */

/** A colour packed as 0xRRGGBB. */
export type Color = number;

export type Point = readonly [x: number, y: number];

export interface Raster {
  readonly width: number;
  readonly height: number;
  /** Row-major RGB bytes, three per pixel. */
  readonly data: Uint8Array;
}

export const MAX_RASTER_SIDE = 4096;

function clampByte(value: number): number {
  if (!(value > 0)) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

/** Rounds to a whole number inside min..max. NaN becomes min and infinities clamp. */
function snap(value: number, min: number, max: number): number {
  if (Number.isNaN(value) || value <= min) return min;
  if (value >= max) return max;
  return Math.round(value);
}

export function rgb(r: number, g: number, b: number): Color {
  return (clampByte(r) << 16) | (clampByte(g) << 8) | clampByte(b);
}

export function redOf(color: Color): number {
  return (color >> 16) & 255;
}

export function greenOf(color: Color): number {
  return (color >> 8) & 255;
}

export function blueOf(color: Color): number {
  return color & 255;
}

/** Blends two colours. `amount` runs from 0 (all `from`) to 256 (all `to`). */
export function mix(from: Color, to: Color, amount: number): Color {
  const t = Number.isNaN(amount) ? 0 : Math.max(0, Math.min(256, Math.round(amount)));
  const channel = (a: number, b: number): number => (a * (256 - t) + b * t) >> 8;
  return (
    (channel(redOf(from), redOf(to)) << 16) |
    (channel(greenOf(from), greenOf(to)) << 8) |
    channel(blueOf(from), blueOf(to))
  );
}

/** Scales every channel: 100 leaves the colour alone, 50 halves it, 150 brightens it. */
export function shade(color: Color, percent: number): Color {
  const p = Number.isNaN(percent) ? 100 : Math.max(0, Math.min(1000, percent));
  return rgb((redOf(color) * p) / 100, (greenOf(color) * p) / 100, (blueOf(color) * p) / 100);
}

export function createRaster(width: number, height: number, fill: Color = 0xffffff): Raster {
  const w = snap(width, 1, MAX_RASTER_SIDE);
  const h = snap(height, 1, MAX_RASTER_SIDE);
  const data = new Uint8Array(w * h * 3);
  const r = redOf(fill);
  const g = greenOf(fill);
  const b = blueOf(fill);
  for (let i = 0; i < data.length; i += 3) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
  return { width: w, height: h, data };
}

/** The colour at a pixel, or black outside the raster. */
export function getPixel(raster: Raster, x: number, y: number): Color {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 0;
  const px = Math.floor(x);
  const py = Math.floor(y);
  if (px < 0 || py < 0 || px >= raster.width || py >= raster.height) return 0;
  const index = (py * raster.width + px) * 3;
  return (
    ((raster.data[index] ?? 0) << 16) |
    ((raster.data[index + 1] ?? 0) << 8) |
    (raster.data[index + 2] ?? 0)
  );
}

/** Writes or blends one channel triple. `a` must already be a whole number from 1 to 255. */
function paintRgb(
  data: Uint8Array,
  index: number,
  r: number,
  g: number,
  b: number,
  a: number,
): void {
  if (a >= 255) {
    data[index] = r;
    data[index + 1] = g;
    data[index + 2] = b;
    return;
  }
  const keep = 255 - a;
  data[index] = (((data[index] ?? 0) * keep + r * a + 127) / 255) | 0;
  data[index + 1] = (((data[index + 1] ?? 0) * keep + g * a + 127) / 255) | 0;
  data[index + 2] = (((data[index + 2] ?? 0) * keep + b * a + 127) / 255) | 0;
}

/** Paints one pixel. `alpha` runs from 0 (nothing) to 255 (opaque). */
export function setPixel(raster: Raster, x: number, y: number, color: Color, alpha = 255): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const a = clampByte(alpha);
  if (a === 0) return;
  const px = Math.floor(x);
  const py = Math.floor(y);
  if (px < 0 || py < 0 || px >= raster.width || py >= raster.height) return;
  paintRgb(
    raster.data,
    (py * raster.width + px) * 3,
    redOf(color),
    greenOf(color),
    blueOf(color),
    a,
  );
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A rectangle clipped to the raster, or null when nothing is left. A negative size extends the other way. */
function clipBox(raster: Raster, x: number, y: number, width: number, height: number): Box | null {
  const x2 = x + width;
  const y2 = y + height;
  if (Number.isNaN(x2) || Number.isNaN(y2) || Number.isNaN(x) || Number.isNaN(y)) return null;
  const left = snap(Math.min(x, x2), 0, raster.width);
  const right = snap(Math.max(x, x2), 0, raster.width);
  const top = snap(Math.min(y, y2), 0, raster.height);
  const bottom = snap(Math.max(y, y2), 0, raster.height);
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

export function fillRect(
  raster: Raster,
  x: number,
  y: number,
  width: number,
  height: number,
  color: Color,
  alpha = 255,
): void {
  const box = clipBox(raster, x, y, width, height);
  const a = clampByte(alpha);
  if (!box || a === 0) return;
  const r = redOf(color);
  const g = greenOf(color);
  const b = blueOf(color);
  for (let py = box.top; py < box.bottom; py++) {
    let index = (py * raster.width + box.left) * 3;
    for (let px = box.left; px < box.right; px++) {
      paintRgb(raster.data, index, r, g, b, a);
      index += 3;
    }
  }
}

/** A rectangle outline drawn inside the given bounds. */
export function strokeRect(
  raster: Raster,
  x: number,
  y: number,
  width: number,
  height: number,
  thickness: number,
  color: Color,
  alpha = 255,
): void {
  if (!Number.isFinite(x + y + width + height + thickness)) return;
  const w = Math.abs(width);
  const h = Math.abs(height);
  const left = Math.min(x, x + width);
  const top = Math.min(y, y + height);
  const t = Math.max(1, Math.min(Math.round(thickness), Math.floor(Math.min(w, h) / 2)));
  fillRect(raster, left, top, w, t, color, alpha);
  fillRect(raster, left, top + h - t, w, t, color, alpha);
  fillRect(raster, left, top + t, t, h - 2 * t, color, alpha);
  fillRect(raster, left + w - t, top + t, t, h - 2 * t, color, alpha);
}

/** A filled ellipse. A pixel is inside when its centre satisfies the ellipse equation. */
export function fillEllipse(
  raster: Raster,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: Color,
  alpha = 255,
): void {
  const a = clampByte(alpha);
  if (!(rx > 0) || !(ry > 0) || Number.isNaN(cx + cy) || a === 0) return;
  const left = snap(Math.floor(cx - rx), 0, raster.width);
  const right = snap(Math.ceil(cx + rx), 0, raster.width);
  const top = snap(Math.floor(cy - ry), 0, raster.height);
  const bottom = snap(Math.ceil(cy + ry), 0, raster.height);
  const rxx = rx * rx;
  const ryy = ry * ry;
  const limit = rxx * ryy;
  const r = redOf(color);
  const g = greenOf(color);
  const b = blueOf(color);
  for (let py = top; py < bottom; py++) {
    const dy = py + 0.5 - cy;
    const rowTerm = dy * dy * rxx;
    for (let px = left; px < right; px++) {
      const dx = px + 0.5 - cx;
      if (dx * dx * ryy + rowTerm <= limit)
        paintRgb(raster.data, (py * raster.width + px) * 3, r, g, b, a);
    }
  }
}

/** An ellipse outline `thickness` wide, drawn inside the given radii. */
export function strokeEllipse(
  raster: Raster,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  thickness: number,
  color: Color,
  alpha = 255,
): void {
  const a = clampByte(alpha);
  if (!(rx > 0) || !(ry > 0) || !(thickness > 0) || Number.isNaN(cx + cy) || a === 0) return;
  const innerX = rx - thickness;
  const innerY = ry - thickness;
  const hasHole = innerX > 0 && innerY > 0;
  const left = snap(Math.floor(cx - rx), 0, raster.width);
  const right = snap(Math.ceil(cx + rx), 0, raster.width);
  const top = snap(Math.floor(cy - ry), 0, raster.height);
  const bottom = snap(Math.ceil(cy + ry), 0, raster.height);
  const outerLimit = rx * rx * ry * ry;
  const innerLimit = innerX * innerX * innerY * innerY;
  const r = redOf(color);
  const g = greenOf(color);
  const b = blueOf(color);
  for (let py = top; py < bottom; py++) {
    const dy = py + 0.5 - cy;
    for (let px = left; px < right; px++) {
      const dx = px + 0.5 - cx;
      if (dx * dx * ry * ry + dy * dy * rx * rx > outerLimit) continue;
      if (hasHole && dx * dx * innerY * innerY + dy * dy * innerX * innerX <= innerLimit) continue;
      paintRgb(raster.data, (py * raster.width + px) * 3, r, g, b, a);
    }
  }
}

/** A thick line with round ends: every pixel centre within thickness / 2 of the segment is painted. */
export function drawLine(
  raster: Raster,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
  color: Color,
  alpha = 255,
): void {
  const a = clampByte(alpha);
  if (!Number.isFinite(x0 + y0 + x1 + y1 + thickness) || a === 0) return;
  const radius = Math.max(thickness, 1) / 2;
  const left = snap(Math.floor(Math.min(x0, x1) - radius), 0, raster.width);
  const right = snap(Math.ceil(Math.max(x0, x1) + radius), 0, raster.width);
  const top = snap(Math.floor(Math.min(y0, y1) - radius), 0, raster.height);
  const bottom = snap(Math.ceil(Math.max(y0, y1) + radius), 0, raster.height);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length2 = dx * dx + dy * dy;
  const limit = radius * radius;
  const r = redOf(color);
  const g = greenOf(color);
  const b = blueOf(color);
  for (let py = top; py < bottom; py++) {
    const cy = py + 0.5;
    for (let px = left; px < right; px++) {
      const cx = px + 0.5;
      let along = length2 > 0 ? ((cx - x0) * dx + (cy - y0) * dy) / length2 : 0;
      along = along < 0 ? 0 : along > 1 ? 1 : along;
      const ex = cx - (x0 + along * dx);
      const ey = cy - (y0 + along * dy);
      if (ex * ex + ey * ey <= limit)
        paintRgb(raster.data, (py * raster.width + px) * 3, r, g, b, a);
    }
  }
}

/** Joins the points with thick lines. */
export function drawPolyline(
  raster: Raster,
  points: readonly Point[],
  thickness: number,
  color: Color,
  closed = false,
  alpha = 255,
): void {
  const last = closed ? points.length : points.length - 1;
  for (let i = 0; i < last; i++) {
    const from = points[i];
    const to = points[(i + 1) % points.length];
    if (from && to) drawLine(raster, from[0], from[1], to[0], to[1], thickness, color, alpha);
  }
}

/** Calls `visit` once per run of pixels inside the polygon (even-odd rule, tested at pixel centres). */
function scanPolygon(
  raster: Raster,
  points: readonly Point[],
  visit: (y: number, start: number, end: number) => void,
): void {
  if (points.length < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) return;
    minY = Math.min(minY, point[1]);
    maxY = Math.max(maxY, point[1]);
  }
  const firstRow = Math.max(0, Math.ceil(minY - 0.5));
  const lastRow = Math.min(raster.height - 1, Math.ceil(maxY - 0.5) - 1);
  const crossings: number[] = [];
  for (let y = firstRow; y <= lastRow; y++) {
    const centre = y + 0.5;
    crossings.length = 0;
    for (let i = 0; i < points.length; i++) {
      const from = points[i];
      const to = points[(i + 1) % points.length];
      if (!from || !to) continue;
      const fromAbove = from[1] <= centre;
      const toAbove = to[1] <= centre;
      if (fromAbove !== toAbove)
        crossings.push(from[0] + ((centre - from[1]) * (to[0] - from[0])) / (to[1] - from[1]));
    }
    crossings.sort((p, q) => p - q);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const start = Math.max(0, Math.ceil((crossings[k] ?? 0) - 0.5));
      const end = Math.min(raster.width, Math.ceil((crossings[k + 1] ?? 0) - 0.5));
      if (end > start) visit(y, start, end);
    }
  }
}

export function fillPolygon(
  raster: Raster,
  points: readonly Point[],
  color: Color,
  alpha = 255,
): void {
  const a = clampByte(alpha);
  if (a === 0) return;
  const r = redOf(color);
  const g = greenOf(color);
  const b = blueOf(color);
  scanPolygon(raster, points, (y, start, end) => {
    for (let x = start; x < end; x++) paintRgb(raster.data, (y * raster.width + x) * 3, r, g, b, a);
  });
}

/** Copies the pixels inside a polygon from another raster of the same size, to cut a hole in a drawing. */
export function copyPolygon(target: Raster, source: Raster, points: readonly Point[]): void {
  if (target.width !== source.width || target.height !== source.height) return;
  scanPolygon(target, points, (y, start, end) => {
    const from = (y * target.width + start) * 3;
    target.data.set(source.data.subarray(from, from + (end - start) * 3), from);
  });
}

export function cloneRaster(raster: Raster): Raster {
  return { width: raster.width, height: raster.height, data: raster.data.slice() };
}

export type GradientDirection = 'vertical' | 'horizontal';

/** A two-colour gradient: 'vertical' runs top to bottom and 'horizontal' left to right. */
export function fillGradient(
  raster: Raster,
  x: number,
  y: number,
  width: number,
  height: number,
  from: Color,
  to: Color,
  direction: GradientDirection = 'vertical',
): void {
  const box = clipBox(raster, x, y, width, height);
  if (!box) return;
  const steps = (direction === 'vertical' ? box.bottom - box.top : box.right - box.left) - 1;
  for (let py = box.top; py < box.bottom; py++) {
    for (let px = box.left; px < box.right; px++) {
      const position = direction === 'vertical' ? py - box.top : px - box.left;
      const amount = steps > 0 ? Math.floor((position * 256) / steps) : 0;
      const color = mix(from, to, amount);
      paintRgb(
        raster.data,
        (py * raster.width + px) * 3,
        redOf(color),
        greenOf(color),
        blueOf(color),
        255,
      );
    }
  }
}

/**
 * Sparse seeded noise: each pixel in the rectangle changes with probability `density`, by a random amount up
 * to `amount` in every channel. Sparse rather than dense so that the PNG still compresses well.
 */
export function addNoise(
  raster: Raster,
  rng: Rng,
  x: number,
  y: number,
  width: number,
  height: number,
  amount: number,
  density: number,
): void {
  const box = clipBox(raster, x, y, width, height);
  const spread = snap(amount, 0, 255);
  if (!box || spread === 0 || !(density > 0)) return;
  for (let py = box.top; py < box.bottom; py++) {
    for (let px = box.left; px < box.right; px++) {
      if (rng.next() >= density) continue;
      const delta = rng.int(-spread, spread);
      const index = (py * raster.width + px) * 3;
      for (let c = 0; c < 3; c++)
        raster.data[index + c] = clampByte((raster.data[index + c] ?? 0) + delta);
    }
  }
}

/** Scatters small seeded dots: `count` dots up to `maxSize` pixels wide, in colours picked from the list. */
export function scatterDots(
  raster: Raster,
  rng: Rng,
  x: number,
  y: number,
  width: number,
  height: number,
  count: number,
  colors: readonly Color[],
  maxSize = 2,
  alpha = 255,
): void {
  const box = clipBox(raster, x, y, width, height);
  if (!box || colors.length === 0 || !(count > 0)) return;
  const size = Math.max(1, snap(maxSize, 1, 64));
  const dots = Math.min(Math.floor(count), 100000);
  for (let i = 0; i < dots; i++) {
    const px = rng.int(box.left, box.right - 1);
    const py = rng.int(box.top, box.bottom - 1);
    const color = colors[rng.int(0, colors.length - 1)] ?? 0;
    const w = rng.int(1, size);
    const h = rng.int(1, size);
    fillRect(
      raster,
      px,
      py,
      Math.min(w, box.right - px),
      Math.min(h, box.bottom - py),
      color,
      alpha,
    );
  }
}
