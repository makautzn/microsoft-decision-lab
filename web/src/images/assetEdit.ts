import {
  LAB_LIMITS,
  LIMITS,
  base64ToBytes,
  bytesToBase64,
  detectImageFormat,
  findImageRefs,
  isReservedKey,
  mimeTypeFor,
  readImageSize,
  type ImageAsset,
  type ImageFormat,
} from '@shared/index';
import { activeStateText, type Draft, type DraftQuestion } from '../questions/draft';
import { assetNameFromFile, uniqueAssetName } from './names';

export { assetNameFromFile, sanitizeAssetName, uniqueAssetName } from './names';

/**
 * Editing the images of a draft. Everything here is pure: a function that changes a draft returns a new one and
 * leaves its argument alone, and one that cannot change it returns the draft it was given.
 */

/** The largest file the lab reads for one upload. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const ASSET_LIMIT_MESSAGE = `A request can carry at most ${LAB_LIMITS.maxAssetsPerRequest} images. Remove one to add another.`;

const FORMAT_LABELS: Record<ImageFormat, string> = { png: 'PNG', jpeg: 'JPEG' };

export function formatLabel(format: ImageFormat): string {
  return FORMAT_LABELS[format];
}

/** A file size for people: "812 B", "4.3 KB", "312 KB", "1.2 MB". Never locale dependent. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kilobytes = bytes / 1024;
  // The limits keep the rounded figure from reaching "10.0 KB" or "1024 KB".
  if (kilobytes < 9.95) return `${kilobytes.toFixed(1)} KB`;
  if (kilobytes < 1023.5) return `${Math.round(kilobytes)} KB`;
  return `${(kilobytes / 1024).toFixed(1)} MB`;
}

/** How many more images the draft can take before it reaches the lab's limit. */
export function assetRoom(draft: Draft): number {
  return Math.max(0, LAB_LIMITS.maxAssetsPerRequest - Object.keys(draft.assets).length);
}

/**
 * Attaches an image. The name is made valid and unique, so `uniqueAssetName(Object.keys(draft.assets), wanted)`
 * is the name it will have. A draft that is already at the limit is returned as it was.
 */
export function addAsset(draft: Draft, wanted: string, asset: ImageAsset): Draft {
  if (assetRoom(draft) === 0) return draft;
  const name = uniqueAssetName(Object.keys(draft.assets), wanted);
  return { ...draft, assets: { ...draft.assets, [name]: asset } };
}

/** Detaches an image. References to it in the text are left alone, so the person can see what now points nowhere. */
export function removeAsset(draft: Draft, name: string): Draft {
  if (!Object.hasOwn(draft.assets, name)) return draft;
  return {
    ...draft,
    assets: Object.fromEntries(Object.entries(draft.assets).filter(([key]) => key !== name)),
  };
}

/** The texts of a question that are sent to the model, and so may refer to an image. */
function sentTexts(question: DraftQuestion): string[] {
  const texts = [question.instructions];
  switch (question.type) {
    case 'noul':
      texts.push(question.whenTrue, question.whenFalse);
      break;
    case 'choice': {
      // Options are sent under their trimmed name; a repeated or reserved name is left out. The name is an object key,
      // and references only count in text values, so only the description is read.
      const seen = new Set<string>();
      for (const option of question.options) {
        const name = option.name.trim();
        if (seen.has(name) || isReservedKey(name)) continue;
        seen.add(name);
        texts.push(option.description);
      }
      break;
    }
    case 'score':
      for (const level of question.levels) texts.push(level.text);
      break;
  }
  return texts;
}

/** How often each image name is referred to as `image:<name>` in the parts of the draft that are sent. */
export function countImageRefs(draft: Draft): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  const scan = (text: string): void => {
    for (const name of findImageRefs(text)) counts.set(name, (counts.get(name) ?? 0) + 1);
  };
  scan(activeStateText(draft));
  for (const question of draft.questions) sentTexts(question).forEach(scan);
  return counts;
}

interface AssetFacts {
  bytes: number;
  width: number | null;
  height: number | null;
  problem: string | null;
  dataUrl: string | null;
}

// Decoding a large image on every render would be wasteful. Assets are never changed in place, so each one is
// decoded once for as long as it is attached.
const factsCache = new WeakMap<ImageAsset, AssetFacts>();

function readFacts(asset: ImageAsset): AssetFacts {
  const bytes = base64ToBytes(asset.data_base64);
  if (bytes === null) {
    return {
      bytes: 0,
      width: null,
      height: null,
      problem: 'The image data is not valid base64.',
      dataUrl: null,
    };
  }
  const detected = detectImageFormat(bytes);
  if (detected === null) {
    return {
      bytes: bytes.length,
      width: null,
      height: null,
      problem: 'The data is not a PNG or JPEG image.',
      dataUrl: null,
    };
  }
  const dataUrl = `data:${mimeTypeFor(detected)};base64,${asset.data_base64}`;
  const size = readImageSize(bytes, detected);
  if (size === null) {
    return {
      bytes: bytes.length,
      width: null,
      height: null,
      problem: 'The image size could not be read.',
      dataUrl,
    };
  }
  const { min, max } = LIMITS.imageSidePx;
  let problem: string | null = null;
  if (detected !== asset.format) {
    problem = `The data is a ${formatLabel(detected)} image, but it is labelled ${formatLabel(asset.format)}.`;
  } else if (Math.min(size.width, size.height) < min || Math.max(size.width, size.height) > max) {
    problem = `${size.width} × ${size.height} px is outside the supported range of ${min} to ${max} px per side.`;
  }
  return { bytes: bytes.length, width: size.width, height: size.height, problem, dataUrl };
}

function factsFor(asset: ImageAsset): AssetFacts {
  const known = factsCache.get(asset);
  if (known) return known;
  const facts = readFacts(asset);
  factsCache.set(asset, facts);
  return facts;
}

export interface AssetSummary {
  name: string;
  /** The format the request declares for the image. */
  format: ImageFormat;
  formatLabel: string;
  /** Pixels, or null when the data is not an image whose size can be read. */
  width: number | null;
  height: number | null;
  bytes: number;
  kilobytes: number;
  /** How many times the draft refers to the image. */
  references: number;
  referenced: boolean;
  /** Plain-language problem with the image itself, or null. */
  problem: string | null;
  /** The image as a data URL for a thumbnail, or null when it cannot be shown. */
  dataUrl: string | null;
}

function summarise(
  name: string,
  asset: ImageAsset,
  counts: ReadonlyMap<string, number>,
): AssetSummary {
  const facts = factsFor(asset);
  const references = counts.get(name) ?? 0;
  return {
    name,
    format: asset.format,
    formatLabel: formatLabel(asset.format),
    width: facts.width,
    height: facts.height,
    bytes: facts.bytes,
    kilobytes: Math.round((facts.bytes / 1024) * 10) / 10,
    references,
    referenced: references > 0,
    problem: facts.problem,
    dataUrl: facts.dataUrl,
  };
}

/** What to show about every attached image, in the order they were attached. */
export function assetSummaries(draft: Draft): AssetSummary[] {
  const counts = countImageRefs(draft);
  return Object.entries(draft.assets).map(([name, asset]) => summarise(name, asset, counts));
}

export function assetSummary(draft: Draft, name: string): AssetSummary | null {
  const asset = Object.hasOwn(draft.assets, name) ? draft.assets[name] : undefined;
  return asset ? summarise(name, asset, countImageRefs(draft)) : null;
}

/** "photo.png" with its quotes, or "This file" when the name is not known. Long names are shortened. */
function fileLabel(fileName: string | undefined): string {
  const leaf = (fileName ?? '').split(/[\\/]/).pop()?.trim() ?? '';
  if (leaf === '') return 'This file';
  return `"${leaf.length > 60 ? `${leaf.slice(0, 57)}…` : leaf}"`;
}

/** The problem with a file before it is read, from its size alone, or null. */
export function uploadSizeProblem(size: number, fileName?: string): string | null {
  if (size <= 0) return `${fileLabel(fileName)} is empty.`;
  if (size > MAX_UPLOAD_BYTES) {
    return `${fileLabel(fileName)} is ${formatFileSize(size)}. The limit is ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.`;
  }
  return null;
}

export type UploadCheck =
  | { ok: true; asset: ImageAsset; format: ImageFormat; width: number; height: number }
  | { ok: false; message: string };

/** Makes the asset for an image file's bytes. */
export function makeAsset(format: ImageFormat, bytes: Uint8Array): ImageAsset {
  return { type: 'image', format, data_base64: bytesToBase64(bytes) };
}

/**
 * Checks the bytes of an uploaded file the way the server will check the request: PNG or JPEG, a size that can be
 * read, each side within the published range, and no more than 10 MB. A problem is a sentence for the person who
 * chose the file; nothing is thrown.
 */
export function checkUploadedImage(bytes: Uint8Array, fileName?: string): UploadCheck {
  const label = fileLabel(fileName);
  const early = uploadSizeProblem(bytes.length, fileName);
  if (early !== null) return { ok: false, message: early };
  const format = detectImageFormat(bytes);
  if (format === null) {
    return {
      ok: false,
      message: `${label} is not a PNG or JPEG image. Convert it to one of those formats and try again.`,
    };
  }
  const size = readImageSize(bytes, format);
  if (size === null) {
    return {
      ok: false,
      message: `${label} could not be read as a ${formatLabel(format)} image. It may be damaged.`,
    };
  }
  const { min, max } = LIMITS.imageSidePx;
  if (Math.min(size.width, size.height) < min || Math.max(size.width, size.height) > max) {
    return {
      ok: false,
      message: `${label} is ${size.width} × ${size.height} px. Each side must be between ${min} and ${max} px.`,
    };
  }
  return {
    ok: true,
    asset: makeAsset(format, bytes),
    format,
    width: size.width,
    height: size.height,
  };
}

/** The part of a browser `File` that is read, so the logic needs no DOM types. */
export interface UploadSource {
  readonly name: string;
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface UploadedImage {
  /** The name the image will have: from the file name, made valid and unique. */
  name: string;
  fileName: string;
  asset: ImageAsset;
  width: number;
  height: number;
}

export interface UploadResult {
  accepted: UploadedImage[];
  /** One plain-language sentence per file that was not added. */
  problems: string[];
}

/**
 * Reads and checks the files a person chose, in order. A file that is too large is not read at all. Files that
 * would take the request past the lab's limit are left out and reported together. Never throws.
 */
export async function readUploads(
  files: readonly UploadSource[],
  existing: readonly string[],
): Promise<UploadResult> {
  const accepted: UploadedImage[] = [];
  const problems: string[] = [];
  const taken = [...existing];
  const leftOut: string[] = [];
  for (const file of files) {
    const early = uploadSizeProblem(file.size, file.name);
    if (early !== null) {
      problems.push(early);
      continue;
    }
    if (taken.length >= LAB_LIMITS.maxAssetsPerRequest) {
      leftOut.push(fileLabel(file.name));
      continue;
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      problems.push(`${fileLabel(file.name)} could not be read.`);
      continue;
    }
    const checked = checkUploadedImage(bytes, file.name);
    if (!checked.ok) {
      problems.push(checked.message);
      continue;
    }
    const name = uniqueAssetName(taken, assetNameFromFile(file.name));
    taken.push(name);
    accepted.push({
      name,
      fileName: file.name,
      asset: checked.asset,
      width: checked.width,
      height: checked.height,
    });
  }
  if (leftOut.length > 0) {
    const subject = leftOut.length === 1 ? `${leftOut[0]} was` : `${leftOut.length} files were`;
    problems.push(`${subject} not added. ${ASSET_LIMIT_MESSAGE}`);
  }
  return { accepted, problems };
}

/** The sentence announced after images were attached. */
export function describeAdded(names: readonly string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return `Added image ${names.join('')}.`;
  if (names.length <= 3) return `Added ${names.length} images: ${names.join(', ')}.`;
  return `Added ${names.length} images.`;
}

/** The sentence announced after an image was detached. */
export function describeRemoved(name: string, stillReferenced: boolean): string {
  return stillReferenced
    ? `Removed ${name}. The request still refers to image:${name}.`
    : `Removed ${name}.`;
}

/** "PNG, 448 × 336 px, 4.3 KB": what an image row says about the picture itself. */
export function assetMeta(summary: AssetSummary): string {
  const size =
    summary.width === null || summary.height === null
      ? 'size unknown'
      : `${summary.width} × ${summary.height} px`;
  return `${summary.formatLabel}, ${size}, ${formatFileSize(summary.bytes)}`;
}

/** Whether, and how often, the draft refers to the image. */
export function assetUsage(summary: AssetSummary): string {
  if (summary.references === 0) return 'Not used yet';
  return summary.references === 1 ? 'Used once' : `Used ${summary.references} times`;
}

/** "3 of 16 attached". */
export function assetCountLabel(count: number): string {
  return `${count} of ${LAB_LIMITS.maxAssetsPerRequest} attached`;
}

/** Focus ids of the controls that stay on the page, so that removing an image can leave focus where it is useful. */
export const assetFocusId = {
  upload: 'images:upload',
  remove: (name: string): string => `images:remove:${name}`,
} as const;

/** Where focus goes once `name` is removed: the next image's Remove button, else the previous one's, else Upload. */
export function focusAfterRemoval(names: readonly string[], name: string): string {
  const index = names.indexOf(name);
  const neighbour = index < 0 ? undefined : (names[index + 1] ?? names[index - 1]);
  return neighbour === undefined ? assetFocusId.upload : assetFocusId.remove(neighbour);
}
