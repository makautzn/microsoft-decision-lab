const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** A probability as a percentage. Tiny and near-certain values keep their meaning instead of rounding to 0% or 100%. */
export function formatPercent(probability: number | null | undefined, digits = 1): string {
  if (probability === null || probability === undefined || !Number.isFinite(probability))
    return '–';
  const percent = probability * 100;
  const step = 10 ** -digits;
  if (percent > 0 && percent < step / 2) return `<${step.toFixed(digits)}%`;
  if (percent < 100 && percent > 100 - step / 2) return `>${(100 - step).toFixed(digits)}%`;
  return `${percent.toFixed(digits)}%`;
}

/** Milliseconds as a short duration. */
export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '–';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatInteger(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  return integer.format(value);
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  return decimal.format(value);
}

/** Money with enough precision to show very small per-call amounts. */
export function formatUsd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '–';
  const magnitude = Math.abs(amount);
  if (magnitude > 0 && magnitude < 1e-9) return '~$0';
  // Below a cent, keep two significant digits so a fraction of a cent never reads as zero.
  const digits =
    magnitude === 0 || magnitude >= 1
      ? 2
      : magnitude >= 0.01
        ? 3
        : Math.min(10, Math.ceil(-Math.log10(magnitude)) + 1);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Math.min(digits, 2),
    maximumFractionDigits: digits,
  }).format(amount);
}

const dateTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** An ISO timestamp in the reader's local time, for example "12 Mar 2026, 14:03". */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '–';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '–' : dateTime.format(date);
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${formatInteger(count)} ${count === 1 ? singular : pluralForm}`;
}
