import { BAND_OFF, BASE_RATE_MAX, BASE_RATE_MIN, DEFAULT_BASE_RATE } from './defaults';

/** Every number the person can type on this tab. */
export type FieldName =
  | 'missedFraud'
  | 'reviewCase'
  | 'falseHold'
  | 'reviewerRecall'
  | 'baseRate'
  | 'reviewFrom'
  | 'holdFrom'
  | 'ordersPerDay'
  | 'reviewsPerDay';

export const FIELD_NAMES: readonly FieldName[] = [
  'missedFraud',
  'reviewCase',
  'falseHold',
  'reviewerRecall',
  'baseRate',
  'reviewFrom',
  'holdFrom',
  'ordersPerDay',
  'reviewsPerDay',
];

export type FieldResult = { ok: true; value: number } | { ok: false; message: string };

const MONEY_MAX = 1e9;
const COUNT_MAX = 1e9;
const THOUSANDS = /^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/;
const PLAIN = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const NOTHING_TYPED = 'Enter a number.';

/**
 * Reads a plain number: an optional leading "$" or trailing "%", and commas only as thousands
 * separators. `example` is what the "digits only" message suggests, so it fits the field.
 */
function readNumber(text: string, example: string): FieldResult {
  let cleaned = text.trim();
  if (cleaned.startsWith('$')) cleaned = cleaned.slice(1).trim();
  if (cleaned.endsWith('%')) cleaned = cleaned.slice(0, -1).trim();
  if (cleaned === '' || cleaned === '-' || cleaned === '+' || cleaned === '.') {
    return { ok: false, message: NOTHING_TYPED };
  }
  const candidate = THOUSANDS.test(cleaned) ? cleaned.replace(/,/g, '') : cleaned;
  if (!PLAIN.test(candidate))
    return { ok: false, message: `Use digits only, for example ${example}.` };
  const value = Number(candidate);
  return Number.isFinite(value)
    ? { ok: true, value }
    : { ok: false, message: 'Enter a smaller number.' };
}

function parseMoney(text: string): FieldResult {
  const read = readNumber(text, '250');
  if (!read.ok) return read;
  if (read.value < 0) return { ok: false, message: 'Use 0 or more.' };
  if (read.value > MONEY_MAX) return { ok: false, message: 'Use 1 billion or less.' };
  return read;
}

/** A percentage typed as 0 to 100, stored as a share. */
function parseShare(text: string, min: number, max: number, example: string): FieldResult {
  const read = readNumber(text, example);
  if (!read.ok) return read;
  if (read.value < min || read.value > max) {
    return { ok: false, message: `Use a number from ${min} to ${max}.` };
  }
  return { ok: true, value: Number((read.value / 100).toPrecision(12)) };
}

function parseThreshold(text: string): FieldResult {
  if (/^off$/i.test(text.trim())) return { ok: true, value: BAND_OFF };
  const read = readNumber(text, '30, or Off');
  if (!read.ok) {
    const message =
      read.message === NOTHING_TYPED ? 'Enter a number from 0 to 100, or Off.' : read.message;
    return { ok: false, message };
  }
  if (read.value < 0 || read.value > 100) {
    return { ok: false, message: 'Use a number from 0 to 100, or Off.' };
  }
  return { ok: true, value: Number((read.value / 100).toPrecision(12)) };
}

function parseCount(text: string, min: number, example: string): FieldResult {
  const read = readNumber(text, example);
  if (!read.ok) return read;
  if (!Number.isInteger(read.value)) {
    return { ok: false, message: `Use a whole number, for example ${example}.` };
  }
  if (read.value < min) return { ok: false, message: `Use ${min} or more.` };
  if (read.value > COUNT_MAX) return { ok: false, message: 'Use 1 billion or less.' };
  return read;
}

/** Turns what the person typed into the number the calculation uses, or says what is wrong. */
export function parseField(name: FieldName, text: string): FieldResult {
  switch (name) {
    case 'missedFraud':
    case 'reviewCase':
    case 'falseHold':
      return parseMoney(text);
    case 'reviewerRecall':
      return parseShare(text, 0, 100, '90');
    case 'baseRate':
      return parseShare(text, 0.01, 99.9, '1');
    case 'reviewFrom':
    case 'holdFrom':
      return parseThreshold(text);
    case 'ordersPerDay':
      return parseCount(text, 1, '5000');
    case 'reviewsPerDay':
      return parseCount(text, 0, '150');
  }
}

/** The text that parses back to `value`. */
export function formatField(name: FieldName, value: number): string {
  switch (name) {
    case 'missedFraud':
    case 'reviewCase':
    case 'falseHold':
      return String(Number(value.toFixed(2)));
    case 'reviewerRecall':
      return String(Number((value * 100).toFixed(1)));
    case 'baseRate':
      return String(Number((value * 100).toPrecision(3)));
    case 'reviewFrom':
    case 'holdFrom':
      return value > 1 ? 'Off' : String(Number((value * 100).toFixed(1)));
    case 'ordersPerDay':
    case 'reviewsPerDay':
      return String(Math.round(value));
  }
}

/** The value with its unit, for sentences such as "Using $250". */
export function describeValue(name: FieldName, value: number): string {
  const text = formatField(name, value);
  switch (name) {
    case 'missedFraud':
    case 'reviewCase':
    case 'falseHold':
      return `$${text}`;
    case 'reviewerRecall':
    case 'baseRate':
      return `${text} percent`;
    case 'reviewFrom':
    case 'holdFrom':
      return value > 1 ? 'Off' : `${text} percent`;
    case 'ordersPerDay':
    case 'reviewsPerDay':
      return text;
  }
}

/** The problem to show next to a field, or null when the text is fine. */
export function fieldProblem(name: FieldName, text: string, lastValid: number): string | null {
  const parsed = parseField(name, text);
  if (parsed.ok) return null;
  return `${parsed.message} The calculation still uses ${describeValue(name, lastValid)}.`;
}

/** A base rate the calculation can use: finite, and inside the range the model accepts. */
export function clampBaseRate(rate: number): number {
  if (!Number.isFinite(rate)) return DEFAULT_BASE_RATE;
  return Math.min(BASE_RATE_MAX, Math.max(BASE_RATE_MIN, rate));
}

/** Rounds a threshold down to the 0.1 percent the inputs show, so rounding never drops the lowest reviewed order. */
export function floorThreshold(value: number): number {
  return Math.floor(value * 1000 + 1e-9) / 1000;
}

/** The base-rate slider is logarithmic: 0.01 percent to 99.9 percent in 400 steps, 1 percent in the middle. */
export const RATE_SLIDER_MAX = 400;

const LOG_SPAN = Math.log(BASE_RATE_MAX / BASE_RATE_MIN);

export function rateToPosition(rate: number): number {
  const clamped = clampBaseRate(rate);
  const position = (RATE_SLIDER_MAX * Math.log(clamped / BASE_RATE_MIN)) / LOG_SPAN;
  return Math.min(RATE_SLIDER_MAX, Math.max(0, Math.round(position)));
}

export function positionToRate(position: number): number {
  const clamped = Math.min(RATE_SLIDER_MAX, Math.max(0, Number.isFinite(position) ? position : 0));
  const rate = BASE_RATE_MIN * Math.exp((LOG_SPAN * clamped) / RATE_SLIDER_MAX);
  return clampBaseRate(Number(rate.toPrecision(3)));
}

/** Threshold sliders run 0 to 100 percent; one step further is "Off". */
export const THRESHOLD_SLIDER_MAX = 101;

export function thresholdToPosition(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(
    THRESHOLD_SLIDER_MAX,
    Math.max(0, value > 1 ? THRESHOLD_SLIDER_MAX : value * 100),
  );
}

export function positionToThreshold(position: number): number {
  if (!Number.isFinite(position)) return 0;
  if (position >= THRESHOLD_SLIDER_MAX) return BAND_OFF;
  return Math.min(100, Math.max(0, Math.round(position))) / 100;
}
