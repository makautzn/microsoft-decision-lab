/**
 * Image names. A request refers to an image as `image:<name>`, and the server only accepts names that match
 * `ASSET_NAME_PATTERN`. These helpers turn whatever a person or a file name provides into a name that is valid,
 * that can be found again in running text, and that is not already taken.
 */

/** The longest name `ASSET_NAME_PATTERN` allows. */
export const MAX_ASSET_NAME_LENGTH = 63;

/** Used when nothing usable is left of a wanted name. */
export const FALLBACK_ASSET_NAME = 'image';

/**
 * A valid asset name that stays close to `wanted`: runs of characters outside letters, digits, ".", "_" and "-"
 * become one "_", the name starts with a letter or digit, and it never ends in a separator, because a trailing
 * "." "_" or "-" is read as punctuation when the reference is found in text.
 */
export function sanitizeAssetName(wanted: string): string {
  const cleaned = wanted
    .trim()
    .replace(/[^A-Za-z0-9_.-]+/g, '_')
    .replace(/^[^A-Za-z0-9]+/, '')
    .slice(0, MAX_ASSET_NAME_LENGTH)
    .replace(/[._-]+$/, '');
  return cleaned === '' ? FALLBACK_ASSET_NAME : cleaned;
}

function withSuffix(base: string, count: number): string {
  const suffix = `_${count}`;
  const stem = base.slice(0, MAX_ASSET_NAME_LENGTH - suffix.length).replace(/[._-]+$/, '');
  return `${stem === '' ? FALLBACK_ASSET_NAME : stem}${suffix}`;
}

/** `wanted` as a valid name that is not in `existing`: the name itself, then `name_2`, `name_3` and so on. */
export function uniqueAssetName(existing: Iterable<string>, wanted: string): string {
  const taken = new Set(existing);
  const base = sanitizeAssetName(wanted);
  if (!taken.has(base)) return base;
  let count = 2;
  let candidate = withSuffix(base, count);
  while (taken.has(candidate)) {
    count += 1;
    candidate = withSuffix(base, count);
  }
  return candidate;
}

/** A name for an uploaded file: the folder and the image extension are dropped, so "My Photo (1).JPG" is "My_Photo_1". */
export function assetNameFromFile(fileName: string): string {
  const leaf = fileName.split(/[\\/]/).pop() ?? '';
  return sanitizeAssetName(leaf.replace(/\.(png|jpe?g)$/i, ''));
}
