import { LIMITS } from '@shared/index';
import { drawTextCentered, fitTextScale, measureText, textHeight } from './font';
import {
  createRaster,
  fillGradient,
  fillRect,
  strokeEllipse,
  strokeRect,
  type Color,
  type Raster,
} from './raster';

/**
 * A labelled test pattern: colour bars, a grey ramp, a grid, a ring, the pixel size and an optional label.
 * It is for trying the image size limits and for tests, so it needs no randomness at all.
 */

/** Grid spacing in pixels, so a viewer can count squares to read off a size. */
export const GRID_PITCH = 40;

const BACKGROUND: Color = 0x333333;
const GRID_MINOR: Color = 0x666666;
const GRID_MAJOR: Color = 0x999999;
const WHITE: Color = 0xffffff;
const BARS: readonly Color[] = [
  0xffffff, 0xffff00, 0x00ffff, 0x00ff00, 0xff00ff, 0xff0000, 0x0000ff, 0x000000,
];
const CORNERS: readonly Color[] = [0xff6600, 0x66ff00, 0x0066ff, 0xff0066];

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

interface TextLine {
  text: string;
  scale: number;
  color: Color;
}

export function drawTestPattern(width: number, height: number, label?: string): Raster {
  const raster = createRaster(width, height, BACKGROUND);
  const w = raster.width;
  const h = raster.height;
  const margin = clampInt(Math.floor(Math.min(w, h) / 40), 6, 20);
  const left = margin;
  const top = margin;
  const innerW = w - 2 * margin;
  const innerH = h - 2 * margin;

  // Eight colour bars, then a black to white ramp.
  const barsH = Math.floor((innerH * 46) / 100);
  for (let i = 0; i < BARS.length; i++) {
    const x0 = left + Math.floor((i * innerW) / BARS.length);
    const x1 = left + Math.floor(((i + 1) * innerW) / BARS.length);
    fillRect(raster, x0, top, x1 - x0, barsH, BARS[i] ?? 0);
  }
  const rampTop = top + barsH;
  const rampH = clampInt(Math.floor(innerH / 14), 10, 60);
  fillGradient(raster, left, rampTop, innerW, rampH, 0x000000, WHITE, 'horizontal');

  // A grid whose lines sit at multiples of the pitch from the image corner; every fifth line is brighter.
  const lowerTop = rampTop + rampH;
  const lowerH = top + innerH - lowerTop;
  for (let x = GRID_PITCH; x < w; x += GRID_PITCH) {
    if (x <= left || x >= left + innerW) continue;
    fillRect(raster, x, lowerTop, 1, lowerH, x % (GRID_PITCH * 5) === 0 ? GRID_MAJOR : GRID_MINOR);
  }
  for (let y = GRID_PITCH; y < h; y += GRID_PITCH) {
    if (y < lowerTop || y >= lowerTop + lowerH) continue;
    fillRect(raster, left, y, innerW, 1, y % (GRID_PITCH * 5) === 0 ? GRID_MAJOR : GRID_MINOR);
  }

  // A ring touching the inner edges, black under white so that it shows on every bar.
  const ring = Math.floor(Math.min(innerW, innerH) / 2) - 2;
  const ringWidth = clampInt(Math.floor(Math.min(w, h) / 200), 2, 8);
  strokeEllipse(raster, w / 2, h / 2, ring, ring, ringWidth + 2, 0x000000);
  strokeEllipse(raster, w / 2, h / 2, ring - 1, ring - 1, ringWidth, WHITE);

  // The pixel size, the label and a caption on a dark panel in the middle of the grid.
  const caption = `GRID ${GRID_PITCH} PX / LIMITS ${LIMITS.imageSidePx.min} TO ${LIMITS.imageSidePx.max} PX`;
  const textWidth = Math.max(1, innerW - 24);
  const sizeText = `${w} X ${h} PX`;
  const sizeScale = fitTextScale(sizeText, textWidth, clampInt(Math.floor(lowerH / 40), 1, 8));
  const lines: TextLine[] = [{ text: sizeText, scale: sizeScale, color: WHITE }];
  const labelText = (label ?? '').trim();
  if (labelText) {
    const labelScale = fitTextScale(labelText, textWidth, clampInt(sizeScale - 1, 1, 4));
    lines.push({ text: labelText, scale: labelScale, color: 0xffff00 });
  }
  lines.push({
    text: caption,
    scale: fitTextScale(caption, textWidth, lowerH >= 160 ? 2 : 1),
    color: 0xcccccc,
  });

  const gap = Math.max(4, sizeScale * 2);
  const padding = 8;
  const contentH =
    lines.reduce((sum, line) => sum + textHeight(line.scale), 0) + gap * (lines.length - 1);
  const contentW = lines.reduce(
    (widest, line) => Math.max(widest, measureText(line.text, line.scale)),
    0,
  );
  const panelW = Math.min(innerW, contentW + 2 * padding);
  const panelH = contentH + 2 * padding;
  const panelX = Math.floor((w - panelW) / 2);
  const panelY = lowerTop + Math.floor((lowerH - panelH) / 2);
  fillRect(raster, panelX, panelY, panelW, panelH, 0x000000);
  strokeRect(raster, panelX, panelY, panelW, panelH, 1, 0xcccccc);
  let y = panelY + padding;
  for (const line of lines) {
    drawTextCentered(raster, w / 2, y, line.text, line.color, line.scale);
    y += textHeight(line.scale) + gap;
  }

  // A frame on the very edge shows any cropping; the corner squares show the orientation.
  strokeRect(raster, 0, 0, w, h, 2, WHITE);
  const corner = margin;
  fillRect(raster, 0, 0, corner, corner, CORNERS[0] ?? 0);
  fillRect(raster, w - corner, 0, corner, corner, CORNERS[1] ?? 0);
  fillRect(raster, 0, h - corner, corner, corner, CORNERS[2] ?? 0);
  fillRect(raster, w - corner, h - corner, corner, corner, CORNERS[3] ?? 0);
  return raster;
}
