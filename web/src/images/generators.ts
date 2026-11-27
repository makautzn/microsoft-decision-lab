import {
  ASSET_NAME_PATTERN,
  LAB_LIMITS,
  bytesToBase64,
  parseFixture,
  type FixtureSpec,
  type ImageAsset,
  type ScenarioFixture,
} from '@shared/index';
import { drawDamagePhoto } from './damage';
import { drawDeliveryPhoto } from './delivery';
import { drawTestPattern } from './pattern';
import { encodePng } from './png';
import type { Raster } from './raster';

/**
 * Turns the fixtures a scenario declares into attachable images. Everything here is DOM-free and uses no
 * Node API, so the browser and the Node tests produce the same bytes for the same fixture.
 */

/** Draws the picture a fixture describes. The same spec always gives the same pixels. */
export function drawFixtureRaster(spec: FixtureSpec): Raster {
  switch (spec.generator) {
    case 'damage-photo':
      return drawDamagePhoto(spec.params.severity, spec.params.seed);
    case 'delivery-photo':
      return drawDeliveryPhoto(spec.params.scene, spec.params.seed);
    case 'test-pattern':
      return drawTestPattern(spec.params.width, spec.params.height, spec.params.label);
  }
}

export type FixtureAssetResult =
  | { ok: true; name: string; asset: ImageAsset; width: number; height: number }
  | { ok: false; message: string };

/** The same as `generateFixtureAsset`, without yielding. Never throws. */
export function generateFixtureAssetSync(fixture: ScenarioFixture): FixtureAssetResult {
  const parsed = parseFixture(fixture);
  if (!parsed.ok) {
    const named = ASSET_NAME_PATTERN.test(fixture.name);
    return {
      ok: false,
      message: named ? `Image "${fixture.name}": ${parsed.message}` : parsed.message,
    };
  }
  try {
    const raster = drawFixtureRaster(parsed.spec);
    const png = encodePng(raster);
    const asset: ImageAsset = { type: 'image', format: 'png', data_base64: bytesToBase64(png) };
    return { ok: true, name: parsed.spec.name, asset, width: raster.width, height: raster.height };
  } catch {
    return { ok: false, message: `Image "${fixture.name}" could not be drawn.` };
  }
}

/** Lets the page paint before the drawing starts, so a busy state shows while a large image is made. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Draws and encodes one fixture. Async so that the caller can show a busy state first; the drawing itself
 * takes well under a second even at the largest allowed size.
 */
export async function generateFixtureAsset(fixture: ScenarioFixture): Promise<FixtureAssetResult> {
  await nextTask();
  return generateFixtureAssetSync(fixture);
}

export interface FixtureAssets {
  assets: Record<string, ImageAsset>;
  /** One plain-language message per fixture that could not be drawn. */
  problems: string[];
}

/** Why a fixture is left out before it is drawn, or null when it should be drawn. `stop` ends the whole list. */
function leftOut(
  assets: Record<string, ImageAsset>,
  fixture: ScenarioFixture,
): { message: string; stop: boolean } | null {
  if (Object.hasOwn(assets, fixture.name)) {
    return { message: `The image name "${fixture.name}" is used more than once.`, stop: false };
  }
  if (Object.keys(assets).length >= LAB_LIMITS.maxAssetsPerRequest) {
    return {
      message: `A request can carry at most ${LAB_LIMITS.maxAssetsPerRequest} images, so the rest were skipped.`,
      stop: true,
    };
  }
  return null;
}

/** Draws every fixture of a scenario, in order. A fixture that cannot be drawn is reported and skipped. */
export async function generateFixtureAssets(
  fixtures: readonly ScenarioFixture[],
): Promise<FixtureAssets> {
  const assets: Record<string, ImageAsset> = {};
  const problems: string[] = [];
  for (const fixture of fixtures) {
    const skipped = leftOut(assets, fixture);
    if (skipped) {
      problems.push(skipped.message);
      if (skipped.stop) break;
      continue;
    }
    const result = await generateFixtureAsset(fixture);
    if (result.ok) assets[result.name] = result.asset;
    else problems.push(result.message);
  }
  return { assets, problems };
}

/**
 * The same as `generateFixtureAssets`, without yielding. Scenario pictures take a few tens of milliseconds, so
 * loading an example can attach them in the same step as its text, with no moment in between in which the
 * request refers to a picture that is not there yet.
 */
export function generateFixtureAssetsSync(fixtures: readonly ScenarioFixture[]): FixtureAssets {
  const assets: Record<string, ImageAsset> = {};
  const problems: string[] = [];
  for (const fixture of fixtures) {
    const skipped = leftOut(assets, fixture);
    if (skipped) {
      problems.push(skipped.message);
      if (skipped.stop) break;
      continue;
    }
    const result = generateFixtureAssetSync(fixture);
    if (result.ok) assets[result.name] = result.asset;
    else problems.push(result.message);
  }
  return { assets, problems };
}
