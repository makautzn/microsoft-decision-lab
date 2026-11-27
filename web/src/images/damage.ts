import type { DamageSeverity } from '@shared/index';
import {
  chooseParcelLook,
  drawMajorDamage,
  drawMinorDamage,
  drawParcel,
  drawScuffs,
  drawShadow,
  type ParcelBox,
} from './parcel';
import { cloneRaster, createRaster, type Raster } from './raster';
import { FLOOR_KINDS, PHOTO_HEIGHT, PHOTO_WIDTH, drawFloor, drawWall, sceneRng } from './scene';

/**
 * A parcel on a floor. The layout stream fixes the parcel, its place, tint and label whatever the severity,
 * and a separate wear stream draws the damage, so the same seed shows the same parcel undamaged, scuffed
 * or crushed.
 */
export function drawDamagePhoto(severity: DamageSeverity, seed: number | undefined): Raster {
  const layout = sceneRng('damage-photo', 'layout', seed);
  const wear = sceneRng('damage-photo', 'wear', seed);
  const raster = createRaster(PHOTO_WIDTH, PHOTO_HEIGHT);

  const wallHeight = layout.int(64, 92);
  drawWall(raster, layout, wallHeight);
  drawFloor(raster, layout, layout.pick(FLOOR_KINDS), wallHeight);

  const w = layout.int(150, 190);
  const h = layout.int(96, 124);
  const dx = layout.int(54, 70);
  const dy = layout.int(34, 46);
  const box: ParcelBox = {
    w,
    h,
    dx,
    dy,
    x: layout.int(36, PHOTO_WIDTH - 36 - w - dx),
    y: layout.int(130, PHOTO_HEIGHT - 34 - h),
  };
  const look = chooseParcelLook(layout);

  drawShadow(raster, box);
  const backdrop = cloneRaster(raster);
  drawParcel(raster, box, look, { tape: severity === 'major' ? 'ragged' : 'full' });

  if (severity === 'minor') {
    drawScuffs(raster, box, look, wear, wear.int(3, 5));
    drawMinorDamage(raster, box, look, wear);
  } else if (severity === 'major') {
    drawScuffs(raster, box, look, wear, wear.int(2, 3));
    drawMajorDamage(raster, backdrop, box, look, wear);
  }
  return raster;
}
