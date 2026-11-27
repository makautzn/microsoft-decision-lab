import { LAB_LIMITS, LIMITS } from './limits';
import type { ValidationIssue } from './issues';
import type { DecisionRequest } from './schema';

export const IMAGE_REF_PREFIX = 'image:';
export const ASSET_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/;

const IMAGE_REF_REGEX = /(?<![A-Za-z0-9_])image:([A-Za-z0-9][A-Za-z0-9_.-]*)/g;

export type ImageFormat = 'png' | 'jpeg';

export function assetRef(name: string): string {
  return `${IMAGE_REF_PREFIX}${name}`;
}

/** Every `image:<name>` occurrence in a string, in order (duplicates kept). */
export function findImageRefs(text: string): string[] {
  const refs: string[] = [];
  for (const match of text.matchAll(IMAGE_REF_REGEX)) {
    refs.push((match[1] ?? '').replace(/[._-]+$/, ''));
  }
  return refs;
}

function walkTexts(value: unknown, visit: (text: string, isKey: boolean) => void, depth = 0): void {
  if (depth > 32) return;
  if (typeof value === 'string') visit(value, false);
  else if (Array.isArray(value)) for (const item of value) walkTexts(item, visit, depth + 1);
  else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      visit(key, true);
      walkTexts(item, visit, depth + 1);
    }
  }
}

// Microsoft's launch blog says references belong in string values, not in object keys, so only values count.
function refsIn(value: unknown): string[] {
  const refs: string[] = [];
  walkTexts(value, (text, isKey) => {
    if (!isKey) refs.push(...findImageRefs(text));
  });
  return refs;
}

function refsInKeys(value: unknown): string[] {
  const refs: string[] = [];
  walkTexts(value, (text, isKey) => {
    if (isKey) refs.push(...findImageRefs(text));
  });
  return refs;
}

export function referencedAssetNames(
  request: Pick<DecisionRequest, 'state' | 'questions'>,
): string[] {
  const seen = new Set<string>();
  for (const name of [
    ...refsIn(request.state),
    ...Object.values(request.questions).flatMap(refsIn),
  ]) {
    seen.add(name);
  }
  return [...seen];
}

export interface QuestionImageBudget {
  question: string;
  stateRefs: number;
  questionRefs: number;
  /** Estimated rendered occurrences: question-side references may be rendered twice. */
  rendered: number;
  limit: number;
  over: boolean;
  mayDoubleCount: boolean;
}

export function imageBudget(
  request: Pick<DecisionRequest, 'state' | 'questions'>,
): QuestionImageBudget[] {
  const stateRefs = refsIn(request.state).length;
  return Object.entries(request.questions).map(([question, definition]) => {
    const questionRefs = refsIn(definition).length;
    const rendered = stateRefs + questionRefs * 2;
    const limit = LIMITS.imageOccurrencesPerQuestion;
    return {
      question,
      stateRefs,
      questionRefs,
      rendered,
      limit,
      over: rendered > limit,
      mayDoubleCount: questionRefs > 0,
    };
  });
}

/** Drops assets that nothing references (the service expects only referenced assets). */
export function pruneUnreferencedAssets(request: DecisionRequest): DecisionRequest {
  if (!request.assets) return request;
  const used = new Set(referencedAssetNames(request));
  const assets = Object.fromEntries(
    Object.entries(request.assets).filter(([name]) => used.has(name)),
  );
  const { assets: _dropped, ...rest } = request;
  return Object.keys(assets).length > 0 ? { ...rest, assets } : rest;
}

export function base64ToBytes(base64: string): Uint8Array | null {
  const cleaned = base64.replace(/\s+/g, '');
  if (cleaned.length === 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned) || cleaned.length % 4 === 1)
    return null;
  try {
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function detectImageFormat(bytes: Uint8Array): ImageFormat | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= png.length && png.every((value, index) => bytes[index] === value))
    return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'jpeg';
  return null;
}

export interface ImageSize {
  width: number;
  height: number;
}

export function readImageSize(bytes: Uint8Array, format: ImageFormat): ImageSize | null {
  const byte = (index: number): number => bytes[index] ?? 0;
  if (format === 'png') {
    if (bytes.length < 24 || String.fromCharCode(byte(12), byte(13), byte(14), byte(15)) !== 'IHDR')
      return null;
    const u32 = (at: number): number =>
      ((byte(at) << 24) | (byte(at + 1) << 16) | (byte(at + 2) << 8) | byte(at + 3)) >>> 0;
    return { width: u32(16), height: u32(20) };
  }

  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (byte(offset) !== 0xff) {
      offset++;
      continue;
    }
    const marker = byte(offset + 1);
    if (marker === 0xff) {
      offset++;
      continue;
    }
    if (marker === 0xd9) return null;
    if (marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const isStartOfFrame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isStartOfFrame) {
      return {
        height: (byte(offset + 5) << 8) | byte(offset + 6),
        width: (byte(offset + 7) << 8) | byte(offset + 8),
      };
    }
    offset += 2 + ((byte(offset + 2) << 8) | byte(offset + 3));
  }
  return null;
}

export function mimeTypeFor(format: ImageFormat): string {
  return format === 'png' ? 'image/png' : 'image/jpeg';
}

export function validateAssets(
  request: Pick<DecisionRequest, 'state' | 'questions' | 'assets'>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const declared = request.assets ?? {};
  const names = Object.keys(declared);
  const referenced = referencedAssetNames(request);

  if (names.length > LAB_LIMITS.maxAssetsPerRequest) {
    issues.push({
      severity: 'warning',
      code: 'asset.count',
      path: 'assets',
      message: `${names.length} images are attached; the lab expects at most ${LAB_LIMITS.maxAssetsPerRequest} per request.`,
    });
  }

  const sent = referenced.filter((name) => name in declared).length;
  if (sent > LIMITS.imagesPerRequest) {
    issues.push({
      severity: 'warning',
      code: 'image.count.exceeded',
      path: 'assets',
      message: `${sent} images are sent; Microsoft's model catalog says up to ${LIMITS.imagesPerRequest} images per API call, so the service may refuse this request.`,
    });
  }

  for (const name of referenced) {
    if (!(name in declared)) {
      issues.push({
        severity: 'error',
        code: 'asset.ref.undeclared',
        path: `assets.${name}`,
        message: `"${assetRef(name)}" is referenced but no asset named "${name}" is attached. The service would read it as plain text and answer without the picture.`,
        fix: 'Attach the image or remove the reference.',
      });
    }
  }

  for (const [name, asset] of Object.entries(declared)) {
    const path = `assets.${name}`;
    if (!ASSET_NAME_PATTERN.test(name)) {
      issues.push({
        severity: 'error',
        code: 'asset.name.invalid',
        path,
        message: `Asset name "${name}" is not usable in an image reference.`,
        fix: 'Use letters, digits, ".", "_" or "-" (no spaces), up to 63 characters.',
      });
    }
    if (!referenced.includes(name)) {
      issues.push({
        severity: 'warning',
        code: 'asset.unreferenced',
        path,
        message: `"${name}" is attached but never referenced as ${assetRef(name)}; it is removed before sending.`,
      });
    }

    const data = asset.data_base64;
    if (/^data:/i.test(data) || /^https?:/i.test(data)) {
      issues.push({
        severity: 'error',
        code: /^data:/i.test(data) ? 'asset.data_uri' : 'asset.url',
        path,
        message: 'Images must be raw base64 bytes, not URLs or data URIs.',
      });
      continue;
    }
    const bytes = base64ToBytes(data);
    if (!bytes) {
      issues.push({
        severity: 'error',
        code: 'asset.base64.invalid',
        path,
        message: `"${name}" is not valid base64.`,
      });
      continue;
    }
    const detected = detectImageFormat(bytes);
    if (!detected) {
      issues.push({
        severity: 'error',
        code: 'asset.format.unsupported',
        path,
        message: `"${name}" is not a PNG or JPEG image.`,
      });
      continue;
    }
    if (detected !== asset.format) {
      issues.push({
        severity: 'error',
        code: 'asset.format.mismatch',
        path,
        message: `"${name}" is declared as ${asset.format} but the bytes are ${detected}.`,
        fix: `Set format to "${detected}".`,
      });
    }
    const size = readImageSize(bytes, detected);
    if (!size) {
      issues.push({
        severity: 'warning',
        code: 'asset.size.unreadable',
        path,
        message: `Could not read the dimensions of "${name}".`,
      });
    } else {
      const { min, max } = LIMITS.imageSidePx;
      const outOfRange = [size.width, size.height].some((side) => side < min || side > max);
      if (outOfRange) {
        issues.push({
          severity: 'warning',
          code: 'asset.size.range',
          path,
          message: `"${name}" is ${size.width}×${size.height} px; the range in Microsoft's launch blog is ${min} to ${max} px per side, so the service will probably reject it.`,
          fix: `Resize each side to between ${min} and ${max} px.`,
        });
      }
    }
  }

  const keyScopes: Array<[string, unknown]> = [
    ['state', request.state],
    ...Object.entries(request.questions).map(([question, definition]): [string, unknown] => [
      `questions.${question}`,
      definition,
    ]),
  ];
  for (const [path, value] of keyScopes) {
    const inKeys = [...new Set(refsInKeys(value))];
    if (inKeys.length === 0) continue;
    issues.push({
      severity: 'warning',
      code: 'image.ref.in_key',
      path,
      message: `${inKeys.map(assetRef).join(', ')} appears in a name (an object key), not in a text value. Microsoft's launch blog says references belong in string values, so the lab does not count it and the service will probably not see the image.`,
      fix: 'Move the reference into the instructions, the state text, or an option description.',
    });
  }

  for (const budget of imageBudget(request)) {
    if (budget.over) {
      issues.push({
        severity: 'warning',
        code: 'image.budget.exceeded',
        path: `questions.${budget.question}`,
        message: `Question "${budget.question}" renders about ${budget.rendered} image occurrences; the limit in Microsoft's launch blog is ${budget.limit}${budget.mayDoubleCount ? ' (references inside a question can count twice)' : ''}.`,
      });
    }
  }
  return issues;
}
