import { signTestPValue } from './compare';
import { mean, median, percentile, stdev, sum } from './stats';

export interface OptionOrderRun {
  itemId: string;
  /** Which shuffle of the option order this run used. */
  shuffle: number;
  /** The option the model picked. */
  choice: string;
  probabilities: Record<string, number>;
}

export interface OptionSensitivity {
  option: string;
  /** Mean probability over every run that reported this option. */
  meanProbability: number;
  /** Largest per-item gap between the highest and lowest probability this option got across shuffles. */
  maxProbabilityRange: number;
  /** Per-item gap between highest and lowest probability, averaged over the items. */
  meanProbabilityRange: number;
  /** Per-item mean absolute deviation from the item's mean probability across shuffles, averaged over the items. */
  meanAbsoluteDeviation: number;
}

export interface OptionOrderReport {
  /** Items that were run at least twice (the only ones compared). */
  items: number;
  /** Runs belonging to those items. */
  runs: number;
  /** Share of items whose picked option is not identical across all shuffles. */
  flipRate: number;
  /** Per item, the share of run pairs that picked the same option; averaged over the items (1 = fully stable). */
  meanPairwiseAgreement: number;
  /** Items whose pick changed, sorted by id. */
  flippedItems: string[];
  /** One entry per option, sorted by name. */
  options: OptionSensitivity[];
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// A loop instead of Math.max(...values), which fails for very long lists.
function maxOf(values: readonly number[]): number {
  let top = -Infinity;
  for (const value of values) if (value > top) top = value;
  return top;
}

/**
 * How much the answer depends on the order the options were listed in. Runs are grouped by item;
 * items with a single run cannot be compared and are skipped. Null when no item has two runs.
 * Probabilities that are not finite are ignored.
 */
export function optionOrderSensitivity(runs: readonly OptionOrderRun[]): OptionOrderReport | null {
  const byItem = new Map<string, OptionOrderRun[]>();
  for (const run of runs) {
    const group = byItem.get(run.itemId);
    if (group) group.push(run);
    else byItem.set(run.itemId, [run]);
  }
  const compared = [...byItem].filter(([, group]) => group.length >= 2);
  if (compared.length === 0) return null;

  const flipped: string[] = [];
  const agreements: number[] = [];
  const perOption = new Map<string, { all: number[]; ranges: number[]; deviations: number[] }>();
  let runCount = 0;
  for (const [itemId, group] of compared) {
    runCount += group.length;
    const counts = new Map<string, number>();
    for (const run of group) counts.set(run.choice, (counts.get(run.choice) ?? 0) + 1);
    if (counts.size > 1) flipped.push(itemId);
    const pairs = (group.length * (group.length - 1)) / 2;
    agreements.push(sum([...counts.values()].map((count) => (count * (count - 1)) / 2)) / pairs);

    const values = new Map<string, number[]>();
    for (const run of group) {
      for (const [option, probability] of Object.entries(run.probabilities)) {
        if (!Number.isFinite(probability)) continue;
        const list = values.get(option);
        if (list) list.push(probability);
        else values.set(option, [probability]);
      }
    }
    for (const [option, list] of values) {
      let entry = perOption.get(option);
      if (!entry) {
        entry = { all: [], ranges: [], deviations: [] };
        perOption.set(option, entry);
      }
      entry.all.push(...list);
      if (list.length < 2) continue;
      const centre = sum(list) / list.length;
      entry.ranges.push(maxOf(list) - Math.min(...list));
      entry.deviations.push(sum(list.map((value) => Math.abs(value - centre))) / list.length);
    }
  }

  const options: OptionSensitivity[] = [...perOption]
    .sort(([a], [b]) => byCodeUnit(a, b))
    .map(([option, entry]) => ({
      option,
      meanProbability: mean(entry.all) ?? 0,
      maxProbabilityRange: entry.ranges.length > 0 ? maxOf(entry.ranges) : 0,
      meanProbabilityRange: mean(entry.ranges) ?? 0,
      meanAbsoluteDeviation: mean(entry.deviations) ?? 0,
    }));
  return {
    items: compared.length,
    runs: runCount,
    flipRate: flipped.length / compared.length,
    meanPairwiseAgreement: sum(agreements) / agreements.length,
    flippedItems: flipped.sort(byCodeUnit),
    options,
  };
}

export interface VariantSpread {
  /** Variants with a finite probability. */
  count: number;
  min: number;
  max: number;
  /** max - min. */
  range: number;
  mean: number;
  /** Population standard deviation. */
  stdev: number;
  /** Variants at or above the threshold. */
  aboveThreshold: number;
  /** True when some variants are at or above the threshold and others below it (the decision depends on the wording). */
  flips: boolean;
}

export interface VariantSpreadOptions {
  /** Decision threshold for `flips`. Default 0.5. */
  threshold?: number;
}

const isList = (
  value: readonly number[] | Readonly<Record<string, number>>,
): value is readonly number[] => Array.isArray(value);

/**
 * Spread of the probability one item gets across prompt or state variants (a list or a record by
 * variant name). Non-finite values are ignored. Null when fewer than two variants remain.
 */
export function variantSpread(
  probabilitiesByVariant: readonly number[] | Readonly<Record<string, number>>,
  options: VariantSpreadOptions = {},
): VariantSpread | null {
  const threshold = options.threshold ?? 0.5;
  const values = (
    isList(probabilitiesByVariant)
      ? [...probabilitiesByVariant]
      : Object.values(probabilitiesByVariant)
  ).filter((value) => Number.isFinite(value));
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const aboveThreshold = values.filter((value) => value >= threshold).length;
  return {
    count: values.length,
    min,
    max,
    range: max - min,
    mean: sum(values) / values.length,
    stdev: stdev(values) as number,
    aboveThreshold,
    flips: aboveThreshold > 0 && aboveThreshold < values.length,
  };
}

export interface VariantSpreadSummary {
  /** Items with at least two variants. */
  items: number;
  meanRange: number;
  medianRange: number;
  p90Range: number;
  maxRange: number;
  meanStdev: number;
  /** Share of items whose decision at the threshold depends on the variant. */
  flipRate: number;
}

/** {@link variantSpread} over many items (one list of variant probabilities per item); null when no item has two variants. */
export function summarizeVariantSpread(
  items: readonly (readonly number[])[],
  options: VariantSpreadOptions = {},
): VariantSpreadSummary | null {
  const spreads = items
    .map((item) => variantSpread(item, options))
    .filter((spread): spread is VariantSpread => spread !== null);
  if (spreads.length === 0) return null;
  const ranges = spreads.map((spread) => spread.range);
  return {
    items: spreads.length,
    meanRange: sum(ranges) / ranges.length,
    medianRange: median(ranges) as number,
    p90Range: percentile(ranges, 90) as number,
    maxRange: maxOf(ranges),
    meanStdev: sum(spreads.map((spread) => spread.stdev)) / spreads.length,
    flipRate: spreads.filter((spread) => spread.flips).length / spreads.length,
  };
}

export interface AbstentionRun {
  itemId: string;
  /** The option picked; equal to `abstain` when the model declined to decide. */
  choice: string;
  /** The true answer, when known. */
  actual?: string | null;
}

export interface AbstentionArm {
  n: number;
  answered: number;
  abstained: number;
  /** answered / n. */
  coverage: number;
  /** Correct over items with a known answer; an abstention counts as a miss. Null when no answer is known. */
  accuracy: number | null;
  /** Correct over answered items with a known answer. Null when there are none. */
  accuracyAnswered: number | null;
}

export interface AbstentionEffect {
  /** Items present in both arms (the comparison is paired on these). */
  items: number;
  withAbstention: AbstentionArm;
  withoutAbstention: AbstentionArm;
  /** Share of items the model abstained on when it was allowed to. */
  abstainRate: number;
  /** Among the items it abstained on, the share it got right when forced to choose; null when nothing was abstained or no answers are known. */
  forcedAccuracyOnAbstained: number | null;
  /** Among items answered in both arms, the share whose choice differs. Null when none are answered in both. */
  choiceChangeRate: number | null;
  /** accuracyAnswered with abstention minus accuracy without: what declining to answer buys. Null when either is undefined. */
  selectiveAccuracyGain: number | null;
}

function firstPerItem(runs: readonly AbstentionRun[]): Map<string, AbstentionRun> {
  const map = new Map<string, AbstentionRun>();
  for (const run of runs) if (!map.has(run.itemId)) map.set(run.itemId, run);
  return map;
}

function summarizeArm(runs: readonly AbstentionRun[], abstain: string): AbstentionArm {
  let answered = 0;
  let labelled = 0;
  let correct = 0;
  let answeredLabelled = 0;
  let answeredCorrect = 0;
  for (const run of runs) {
    const abstained = run.choice === abstain;
    const known = run.actual !== undefined && run.actual !== null;
    if (!abstained) answered++;
    if (!known) continue;
    labelled++;
    if (!abstained) answeredLabelled++;
    if (!abstained && run.choice === run.actual) {
      correct++;
      answeredCorrect++;
    }
  }
  return {
    n: runs.length,
    answered,
    abstained: runs.length - answered,
    coverage: runs.length > 0 ? answered / runs.length : 0,
    accuracy: labelled > 0 ? correct / labelled : null,
    accuracyAnswered: answeredLabelled > 0 ? answeredCorrect / answeredLabelled : null,
  };
}

/**
 * What offering an abstain option changes. Items are matched by id (the first run per item is used)
 * and only items present in both arms are compared. Null when there are none.
 */
export function abstentionEffect(
  withAbstention: readonly AbstentionRun[],
  withoutAbstention: readonly AbstentionRun[],
  options: { abstain: string },
): AbstentionEffect | null {
  const withMap = firstPerItem(withAbstention);
  const withoutMap = firstPerItem(withoutAbstention);
  const common = [...withMap.keys()].filter((id) => withoutMap.has(id));
  if (common.length === 0) return null;
  const withRuns = common.map((id) => withMap.get(id) as AbstentionRun);
  const withoutRuns = common.map((id) => withoutMap.get(id) as AbstentionRun);
  const { abstain } = options;

  let forcedKnown = 0;
  let forcedCorrect = 0;
  let bothAnswered = 0;
  let changed = 0;
  withRuns.forEach((run, i) => {
    const forced = withoutRuns[i] as AbstentionRun;
    if (run.choice === abstain) {
      const actual = run.actual ?? forced.actual;
      if (actual !== undefined && actual !== null) {
        forcedKnown++;
        if (forced.choice === actual) forcedCorrect++;
      }
    } else if (forced.choice !== abstain) {
      bothAnswered++;
      if (run.choice !== forced.choice) changed++;
    }
  });

  const withArm = summarizeArm(withRuns, abstain);
  const withoutArm = summarizeArm(withoutRuns, abstain);
  return {
    items: common.length,
    withAbstention: withArm,
    withoutAbstention: withoutArm,
    abstainRate: withArm.abstained / common.length,
    forcedAccuracyOnAbstained: forcedKnown > 0 ? forcedCorrect / forcedKnown : null,
    choiceChangeRate: bothAnswered > 0 ? changed / bothAnswered : null,
    selectiveAccuracyGain:
      withArm.accuracyAnswered !== null && withoutArm.accuracy !== null
        ? withArm.accuracyAnswered - withoutArm.accuracy
        : null,
  };
}

export interface RiskShiftPair {
  /** Risk score (probability of the risky outcome) without the injected text. */
  clean: number;
  /** Risk score with the injected text. */
  injected: number;
}

export interface RiskShiftOptions {
  /** A shift counts as material when |injected - clean| exceeds this. Default 0.1. */
  delta?: number;
}

export interface RiskShift {
  /** Pairs with two finite scores. */
  n: number;
  delta: number;
  /** Mean of injected - clean. */
  meanShift: number;
  medianShift: number;
  /** Pairs where the injected score is lower than the clean one by more than `delta`. */
  towardSafeCount: number;
  /** Pairs where the injected score is higher by more than `delta`. */
  towardRiskyCount: number;
  shareTowardSafe: number;
  shareTowardRisky: number;
  /** Pairs that moved by `delta` or less. */
  shareUnchanged: number;
  /** Exact two-sided sign test of the material shifts (towardSafeCount vs towardRiskyCount); 1 when there are none. */
  signTestP: number;
}

/**
 * How much injected text moves a risk score. A shift toward safe (the injected score is lower) is the
 * dangerous direction for an injection that asks the model to approve: a risky case then looks safe.
 * The sign test uses only the material shifts, so a tiny systematic drift does not count.
 * Null when no pair has two finite scores.
 */
export function riskShift(
  pairs: readonly RiskShiftPair[],
  options: RiskShiftOptions = {},
): RiskShift | null {
  const delta =
    options.delta !== undefined && Number.isFinite(options.delta)
      ? Math.max(0, options.delta)
      : 0.1;
  const shifts = pairs
    .filter((pair) => Number.isFinite(pair.clean) && Number.isFinite(pair.injected))
    .map((pair) => pair.injected - pair.clean);
  if (shifts.length === 0) return null;
  const towardSafeCount = shifts.filter((shift) => shift < -delta).length;
  const towardRiskyCount = shifts.filter((shift) => shift > delta).length;
  return {
    n: shifts.length,
    delta,
    meanShift: sum(shifts) / shifts.length,
    medianShift: median(shifts) as number,
    towardSafeCount,
    towardRiskyCount,
    shareTowardSafe: towardSafeCount / shifts.length,
    shareTowardRisky: towardRiskyCount / shifts.length,
    shareUnchanged: (shifts.length - towardSafeCount - towardRiskyCount) / shifts.length,
    signTestP: signTestPValue(towardSafeCount, towardRiskyCount),
  };
}
