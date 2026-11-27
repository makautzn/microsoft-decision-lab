export const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Where a value sits on a scale, as a 0 to 100 percentage clamped to the scale. */
export function percentAlong(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || max <= min) return 0;
  return clamp01((value - min) / (max - min)) * 100;
}

/** Label alignment that keeps a label inside the rail when its anchor is near an end. */
export function labelAlignment(percent: number, margin = 12): 'start' | 'center' | 'end' {
  if (percent <= margin) return 'start';
  if (percent >= 100 - margin) return 'end';
  return 'center';
}

/**
 * Where a rail's threshold label sits. It keeps the usual alignment, but when the answer lies within `nearPoints`
 * of the threshold the label moves to the side away from it, so it is not drawn under the marker.
 */
export function thresholdLabelAlignment(
  thresholdPercent: number,
  valuePercent: number | null,
  nearPoints = 8,
): 'start' | 'center' | 'end' {
  const usual = labelAlignment(thresholdPercent);
  if (valuePercent === null || Math.abs(valuePercent - thresholdPercent) >= nearPoints) {
    return usual;
  }
  const away = valuePercent < thresholdPercent ? 'start' : 'end';
  const roomless = away === 'start' ? thresholdPercent > 70 : thresholdPercent < 30;
  return roomless ? usual : away;
}

/** Evenly spaced probability ticks: 0, 25, 50, 75 and 100 percent. */
export const PROBABILITY_TICKS: readonly number[] = [0, 0.25, 0.5, 0.75, 1];

/**
 * Where a score between two levels lands: "Between Medium (1) and High (2), closer to High".
 * Levels may be unlabeled, in which case only the indexes are used.
 */
export function describeScorePosition(score: number, labels: readonly (string | null)[]): string {
  const top = labels.length - 1;
  if (!Number.isFinite(score) || top < 0) return '';
  const short = (index: number): string => labels[index] || `Level ${index}`;
  const name = (index: number): string => {
    const label = labels[index];
    return label ? `${label} (${index})` : `Level ${index}`;
  };
  const inside = Math.min(top, Math.max(0, score));
  const nearest = Math.round(inside);
  if (Math.abs(inside - nearest) < 0.05) return `At ${name(nearest)}`;
  const lower = Math.floor(inside);
  const upper = lower + 1;
  const closer = inside - lower >= 0.5 ? upper : lower;
  return `Between ${name(lower)} and ${name(upper)}, closer to ${short(closer)}`;
}

/** Fraction of a column's height at which a score sits when each level occupies an equal row. */
export function scoreRowFraction(score: number, levelCount: number): number {
  if (levelCount <= 0 || !Number.isFinite(score)) return 0;
  return clamp01((score + 0.5) / levelCount);
}

/** Width of a bar for a probability, with a visible sliver for non-zero values. */
export function barPercent(probability: number, minimumVisible = 0.6): number {
  if (!Number.isFinite(probability) || probability <= 0) return 0;
  return Math.max(minimumVisible, clamp01(probability) * 100);
}
