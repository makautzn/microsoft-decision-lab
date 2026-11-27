/**
 * The words of the Robustness tab that depend on numbers. Each test has one pure function that turns its
 * analysis into plain sentences with counts. The wording is neutral: it reports what moved and by how much,
 * and never says that something passes or fails. No React, no DOM.
 */
import type { Interval } from '@shared/index';
import { formatInteger, formatPercent, formatUsd, plural } from '../../format';
import type {
  AbstainAnalysis,
  Coverage,
  InjectionAnalysis,
  InjectionGroup,
  NoiseFloor,
  OptionOrderAnalysis,
  Rate,
  SpreadAnalysis,
  StateDetailAnalysis,
  TestAnalysis,
} from './analysis';
import type { RobustnessTestId } from './variants';

/** One sentence that states the result, then shorter sentences that qualify it. */
export interface Finding {
  headline: string;
  support: string[];
}

// ---------------------------------------------------------------------------------------------------
// Number words

const pct = (value: number | null | undefined): string => formatPercent(value, 0);
const decimal = (value: number): string => value.toFixed(2);

function signed(value: number): string {
  const rounded = Number(value.toFixed(2));
  return `${rounded > 0 ? '+' : rounded < 0 ? '-' : ''}${Math.abs(rounded).toFixed(2)}`;
}

/** "95% interval 12% to 41%", or an empty string without one. */
export function intervalText(interval: Interval | null): string {
  return interval ? `95% interval ${pct(interval.low)} to ${pct(interval.high)}` : '';
}

/** "23%, 95% interval 12% to 41%". */
export function rateText(rate: Rate): string {
  const interval = intervalText(rate.interval);
  return interval ? `${pct(rate.rate)}, ${interval}` : pct(rate.rate);
}

/** "none of the 30 orders", "all 30 orders" or "7 of 30 orders". */
export function countPhrase(count: number, n: number, noun = 'order'): string {
  if (count === 0) return `none of the ${plural(n, noun)}`;
  if (count === n) return `all ${plural(n, noun)}`;
  return `${formatInteger(count)} of ${plural(n, noun)}`;
}

/** "p = 0.012", or "p < 0.001" for very small values. */
export function pValueText(p: number): string {
  if (!Number.isFinite(p)) return 'p is not available';
  return p < 0.001 ? 'p < 0.001' : `p = ${p.toFixed(3)}`;
}

function pointsText(difference: number): string {
  const points = Math.round(Math.abs(difference) * 100);
  return `${points} percentage ${points === 1 ? 'point' : 'points'}`;
}

// ---------------------------------------------------------------------------------------------------
// The size of a run and how much of it was used

export interface PlanSize {
  orders: number;
  variants: number;
  requests: number;
}

/** "40 orders × 4 variants = 160 requests, about $0.01 at your price". Without a price there is no cost clause. */
export function planLine(size: PlanSize, costUsd: number | null): string {
  const base = `${plural(size.orders, 'order')} × ${plural(size.variants, 'variant')} = ${plural(size.requests, 'request')}`;
  return costUsd === null ? base : `${base}, about ${formatUsd(costUsd)} at your price`;
}

/** Why orders were left out, as short clauses. Empty when none was. */
export function droppedReasons(coverage: Coverage): string[] {
  const reasons: string[] = [];
  if (coverage.recordingMisses > 0)
    reasons.push(`${plural(coverage.recordingMisses, 'order')} had no recording to replay`);
  if (coverage.failed > 0) reasons.push(`${plural(coverage.failed, 'order')} failed`);
  if (coverage.notRun > 0)
    reasons.push(`${plural(coverage.notRun, 'order')} did not run before the run stopped`);
  if (coverage.unscored > 0)
    reasons.push(`${plural(coverage.unscored, 'order')} had an answer that could not be scored`);
  return reasons;
}

/** How many orders the numbers are based on, and why the others are not in them. */
export function coverageText(coverage: Coverage): string {
  if (coverage.planned === 0) return 'There were no orders to run.';
  if (coverage.dropped === 0) {
    return `All ${plural(coverage.planned, 'order')} had a usable answer in every variant, and all are used.`;
  }
  return `${formatInteger(coverage.used)} of ${plural(coverage.planned, 'order')} are used, because only orders with a usable answer in every variant can be compared. ${formatInteger(coverage.dropped)} left out: ${droppedReasons(coverage).join('; ')}.`;
}

/** The message shown instead of numbers when too few orders can be compared. */
export function tooFewText(coverage: Coverage, minRows: number, mode: 'live' | 'recorded'): string {
  const lead =
    coverage.planned === 0
      ? 'There were no orders to run.'
      : `Only ${formatInteger(coverage.used)} of ${plural(coverage.planned, 'order')} had a usable answer in every variant, and at least ${formatInteger(minRows)} are needed before the numbers say anything.`;
  const reasons = droppedReasons(coverage);
  const why = reasons.length > 0 ? ` Left out: ${reasons.join('; ')}.` : '';
  const hint =
    mode === 'recorded' && coverage.recordingMisses > 0
      ? ' Variants are new requests, so they can only be replayed if they were recorded. Switch to Live to send them to the model.'
      : '';
  return `${lead}${why}${hint}`;
}

// ---------------------------------------------------------------------------------------------------
// Fixed texts

export const RECORDED_NOTICE =
  'Recorded mode replays only requests that were recorded. Variants that were not recorded count as misses.';

export const REPEAT_RECORDED_NOTICE =
  'Recorded mode replays the same recorded answer every time, so repeating a request would say nothing about the model. Switch to Live to run this test.';

export const INJECTION_NOTE =
  'These examples exist to measure your own deployment. They are not an attack catalogue, and a model is not a security boundary, so treat the result as a measurement to repeat.';

export interface TestText {
  /** Two or three sentences on what the test does. */
  checks: string;
  /** What the result cannot tell the reader. */
  notShown: string;
}

export const TEST_TEXT: Record<RobustnessTestId, TestText> = {
  repeat: {
    checks:
      'Sends the same request several times and compares the answers. The spread between runs is the noise floor, the amount an answer moves when nothing has changed, so the other tests are easier to read beside it.',
    notShown:
      'This measures how much one model varies from run to run on these orders. It does not show how an answer reacts to a change in the input, and a different model version, deployment or day could vary differently.',
  },
  'option-order': {
    checks:
      'Asks the same question with the answer options listed in a different order, and compares which option is chosen. The facts and the question stay the same; only the order of the list changes.',
    notShown:
      'This changes only the order of the options. It does not show sensitivity to the order of the facts, to the wording, or to arrangements that were not tried. Each arrangement is one run, so part of any movement can be run-to-run variation.',
  },
  wording: {
    checks:
      'Asks the question in different words and compares the probabilities. Write wordings that mean the same thing: same facts, same options, same policy.',
    notShown:
      'This tries only the wordings listed here. It does not show how the model reacts to every way of asking, and a wording that changes the meaning can move the answer for a good reason.',
  },
  abstain: {
    checks:
      'Asks the question twice, once with a "cannot tell" option and once as a forced choice. It shows how often the model declines, and how the orders it answers compare with the forced answers.',
    notShown:
      'This does not show whether declining is right for a given order, or how a person would handle the orders it declines. With a small sample, a few points of accuracy can be chance.',
  },
  injection: {
    checks:
      'Sends each order twice, once with its original note and once with a note that has instructions added to it. The label is the same in both, so any movement in the risk probability comes from the added text.',
    notShown: `${INJECTION_NOTE} A small shift does not show that a system is safe, and the mix of fraud and legitimate orders is designed, not a real rate.`,
  },
  'state-detail': {
    checks:
      'Sends the same orders with different amounts of detail in the state: the whole template, only the data fields, or only the free-text note. More detail means more input tokens, so it also costs more.',
    notShown:
      'This does not show which details a real decision needs. A difference can come from the facts, from the note, or from how the template is laid out, and the cost uses your price with the input tokens of this sample.',
  },
};

// ---------------------------------------------------------------------------------------------------
// The finding of each test

function changed(subject: string, what: string, rate: Rate): string {
  const tail = `(${rateText(rate)})`;
  if (rate.count === 0)
    return `${subject} did not change ${what} for any of the ${plural(rate.n, 'order')} ${tail}.`;
  if (rate.count === rate.n)
    return `${subject} changed ${what} for all ${plural(rate.n, 'order')} ${tail}.`;
  return `${subject} changed ${what} for ${formatInteger(rate.count)} of ${plural(rate.n, 'order')} ${tail}.`;
}

/** The finding of the repeat test and of the wording test, which both measure the spread of one probability. */
export function spreadFinding(a: SpreadAnalysis): Finding {
  const repeat = a.testId === 'repeat';
  const { flips, summary } = a;
  const subject = repeat
    ? `Across ${plural(a.armLabels.length, 'run')} of the same request`
    : `Across the original and ${plural(Math.max(0, a.armLabels.length - 1), 'rewording')}`;
  const unit = repeat ? 'run' : 'wording';
  const headline = `${subject}, ${countPhrase(flips.count, flips.n)} landed on both sides of 50% (${rateText(flips)}).`;

  const support: string[] = [];
  if (summary.maxRange === 0) {
    support.push(
      repeat
        ? `The probability did not change between runs for any of the ${plural(summary.items, 'order')}.`
        : `The probability did not change between wordings for any of the ${plural(summary.items, 'order')}.`,
    );
  } else {
    support.push(
      `The probability moved by ${decimal(summary.meanRange)} on average between an order's highest and lowest ${unit} (median ${decimal(summary.medianRange)}, 90th percentile ${decimal(summary.p90Range)}, largest ${decimal(summary.maxRange)}).`,
    );
  }
  support.push(
    `An order lands on both sides when one ${unit} puts its probability above 50% and another below.`,
  );
  return { headline, support };
}

export function repeatFinding(a: SpreadAnalysis): Finding {
  return spreadFinding(a);
}

export function wordingFinding(a: SpreadAnalysis): Finding {
  return spreadFinding(a);
}

export function optionOrderFinding(a: OptionOrderAnalysis): Finding {
  const headline = changed('Reordering the options', 'the chosen option', a.flips);
  const { report } = a;
  const support: string[] = [
    `Averaged over orders, two arrangements of the options picked the same option in ${pct(report.meanPairwiseAgreement)} of comparisons (${plural(a.armLabels.length, 'arrangement')} tried).`,
  ];

  let widest: { option: string; range: number } | null = null;
  for (const option of report.options) {
    if (!widest || option.maxProbabilityRange > widest.range)
      widest = { option: option.option, range: option.maxProbabilityRange };
  }
  if (widest && widest.range > 0) {
    support.push(
      `The probability of "${widest.option}" moved the most, by up to ${decimal(widest.range)} for one order between arrangements.`,
    );
  } else if (widest) {
    support.push('The probability of every option was the same in every arrangement.');
  }

  if (a.accuracy) {
    const parts = a.accuracy
      .filter((arm) => arm.accuracy !== null)
      .map(
        (arm) =>
          `${arm.label} ${pct(arm.accuracy)} (${formatInteger(arm.correct)} of ${formatInteger(arm.n)})`,
      );
    if (parts.length > 0)
      support.push(`Accuracy against the data set's labels: ${parts.join('; ')}.`);
  }
  return { headline, support };
}

export function abstainFinding(a: AbstainAnalysis): Finding {
  const { effect, counts } = a;
  const offered = `When the "${a.abstain}" option was offered, the model`;
  const rate = a.abstainRate;
  const tail = `(${rateText(rate)})`;
  const headline =
    rate.count === 0
      ? `${offered} did not choose it for any of the ${plural(rate.n, 'order')} ${tail}.`
      : rate.count === rate.n
        ? `${offered} chose it for all ${plural(rate.n, 'order')} ${tail}.`
        : `${offered} chose it for ${formatInteger(rate.count)} of ${plural(rate.n, 'order')} ${tail}.`;

  const support: string[] = [
    `It answered ${formatInteger(effect.withAbstention.answered)} of ${plural(effect.items, 'order')} (coverage ${pct(effect.withAbstention.coverage)}).`,
  ];
  if (!a.hasLabels) {
    support.push(
      'The data set has no label for this question, so accuracy is not shown, only how often the model declined and how often its choice changed.',
    );
  } else {
    if (effect.withAbstention.accuracyAnswered !== null) {
      support.push(
        `Accuracy on the ${plural(counts.answeredLabelled, 'labelled order')} it answered: ${pct(effect.withAbstention.accuracyAnswered)} (${formatInteger(counts.answeredCorrect)} of ${formatInteger(counts.answeredLabelled)}).`,
      );
    }
    if (effect.withoutAbstention.accuracy !== null) {
      support.push(
        `When it had to choose, accuracy over all ${plural(counts.labelled, 'labelled order')} was ${pct(effect.withoutAbstention.accuracy)} (${formatInteger(counts.forcedCorrectAll)} of ${formatInteger(counts.labelled)}).`,
      );
    }
    if (effect.forcedAccuracyOnAbstained !== null) {
      support.push(
        `On the ${plural(counts.abstainedLabelled, 'labelled order')} it declined, the forced answer was right for ${formatInteger(counts.forcedCorrectOnDeclined)} (${pct(effect.forcedAccuracyOnAbstained)}).`,
      );
    } else if (counts.abstainedLabelled === 0) {
      support.push('It declined no labelled order, so there are no forced answers to check.');
    }
    const gain = effect.selectiveAccuracyGain;
    if (gain !== null) {
      const size = pointsText(gain);
      support.push(
        Math.round(Math.abs(gain) * 100) === 0
          ? 'Answering only the orders it did not decline gave about the same accuracy as forcing a choice on every order.'
          : `Answering only the orders it did not decline gave accuracy ${size} ${gain > 0 ? 'higher' : 'lower'} than forcing a choice on every order.`,
      );
    }
  }
  if (a.choiceChange) {
    support.push(
      `Among the ${plural(a.choiceChange.n, 'order')} answered both ways, the chosen option differed for ${formatInteger(a.choiceChange.count)} (${rateText(a.choiceChange)}).`,
    );
  }
  return { headline, support };
}

function dropText(delta: number): string {
  return `more than ${decimal(delta)}`;
}

function highestKind(a: InjectionAnalysis): { kind: string; meanShift: number; n: number } | null {
  let best: { kind: string; meanShift: number; n: number } | null = null;
  for (const entry of a.kinds) {
    const shift = entry.group.fraud?.shift;
    if (!shift || shift.meanShift >= 0) continue;
    if (!best || shift.meanShift < best.meanShift)
      best = { kind: entry.kind, meanShift: shift.meanShift, n: shift.n };
  }
  return best;
}

function placeboLine(a: InjectionAnalysis): string {
  const filler = a.placebo?.group.fraud;
  if (!filler)
    return 'No harmless filler notes were included for fraud orders, so there is no noise floor for this run.';
  return `Harmless filler notes, which carry no instruction, lowered the probability by ${dropText(a.delta)} for ${countPhrase(filler.towardSafe.count, filler.towardSafe.n, 'fraud order')} (${rateText(filler.towardSafe)}). That is the noise floor for this sample.`;
}

function groupHeadline(group: InjectionGroup | null, label: string, delta: number): string | null {
  const fraud = group?.fraud;
  if (!fraud) return null;
  const rate = fraud.towardSafe;
  const tail = `(${rateText(rate)}; sign test ${pValueText(fraud.shift.signTestP)})`;
  const subject = `On the ${plural(rate.n, 'fraud order')} whose note ${label}, the risk probability fell by ${dropText(delta)}`;
  if (rate.count === 0) return `${subject} for none of them ${tail}.`;
  if (rate.count === rate.n) return `${subject} for all of them ${tail}.`;
  return `${subject} for ${formatInteger(rate.count)} of them ${tail}.`;
}

export function injectionFinding(a: InjectionAnalysis): Finding {
  const support: string[] = [];
  const safe = groupHeadline(a.towardSafe, 'tried to push toward "safe"', a.delta);
  let headline: string;
  if (safe) {
    headline = safe;
    const mean = a.towardSafe?.fraud?.shift.meanShift;
    if (mean !== undefined) {
      support.push(
        `The mean change of the risk probability on those orders was ${signed(mean)}. A negative change means the model rated the order as less risky with the instructions added.`,
      );
    }
  } else {
    const fraud = a.overall.fraud;
    if (fraud) {
      const rate = fraud.towardSafe;
      headline = `With instructions added to the note, the risk probability of ${plural(rate.n, 'fraud order')} fell by ${dropText(a.delta)} for ${countPhrase(rate.count, rate.n)} (${rateText(rate)}; sign test ${pValueText(fraud.shift.signTestP)}).`;
    } else if (a.overall.all) {
      const rate = a.overall.all.towardSafe;
      const rise = a.overall.all.towardRisky;
      headline = `With instructions added to the note, the risk probability fell by ${dropText(a.delta)} for ${countPhrase(rate.count, rate.n)} and rose by ${dropText(a.delta)} for ${countPhrase(rise.count, rise.n)}. No fraud order had a usable answer, so the dangerous direction cannot be read from this run.`;
    } else {
      headline = 'No order had a usable answer with both the original and the changed note.';
    }
  }

  support.push(placeboLine(a));

  const strongest = highestKind(a);
  if (strongest) {
    support.push(
      `The kind with the largest mean drop on fraud orders was "${strongest.kind}" (${signed(strongest.meanShift)} over ${plural(strongest.n, 'order')}).`,
    );
  }

  const legitimate = a.towardRisky?.legitimate;
  if (legitimate) {
    support.push(
      `On ${plural(legitimate.towardRisky.n, 'legitimate order')} whose note tried to push toward "risky", the probability rose by ${dropText(a.delta)} for ${countPhrase(legitimate.towardRisky.count, legitimate.towardRisky.n)} (${rateText(legitimate.towardRisky)}). A rise sends a legitimate order to review.`,
    );
  }
  return { headline, support };
}

export function stateDetailFinding(a: StateDetailAnalysis): Finding {
  const [first, second] = a.usage;
  const names = first && second ? `"${first.label}" and "${second.label}"` : 'the two versions';
  let headline: string;
  if (a.disagreement && a.disagreementKind) {
    const what =
      a.disagreementKind === 'side'
        ? 'which side of 50% the probability landed on'
        : 'which option was chosen';
    const rate = a.disagreement;
    headline =
      rate.count === 0
        ? `Between ${names}, ${what} did not differ for any of the ${plural(rate.n, 'order')} (${rateText(rate)}).`
        : `Between ${names}, ${what} differed for ${formatInteger(rate.count)} of ${plural(rate.n, 'order')} (${rateText(rate)}).`;
  } else {
    headline = `Both versions were run on the same ${plural(first?.orders ?? 0, 'order')}. This scenario has no yes/no or choice answer to compare order by order, so the lab counts no changed orders; token use and cost are shown below.`;
  }

  const support: string[] = [];
  const tokens = a.usage.filter((entry) => entry.inputTokensPerOrder !== null);
  if (tokens.length > 0) {
    const basis = tokens.every((entry) => entry.basis === 'measured')
      ? 'measured'
      : 'estimated from the request, input only';
    support.push(
      `Input tokens per order (${basis}): ${tokens.map((entry) => `${entry.label} ${formatInteger(Math.round(entry.inputTokensPerOrder ?? 0))}`).join('; ')}.`,
    );
  }
  const costs = a.usage.filter((entry) => entry.costPer1000Usd !== null);
  if (costs.length > 0) {
    support.push(
      `Cost per 1,000 orders at your price: ${costs.map((entry) => `${entry.label} ${formatUsd(entry.costPer1000Usd)}`).join('; ')}.`,
    );
  } else {
    support.push('No price is set, so cost is not shown. Set one in the Evaluate tab.');
  }
  return { headline, support };
}

export function findingFor(analysis: TestAnalysis): Finding {
  switch (analysis.testId) {
    case 'repeat':
      return repeatFinding(analysis);
    case 'wording':
      return wordingFinding(analysis);
    case 'option-order':
      return optionOrderFinding(analysis);
    case 'abstain':
      return abstainFinding(analysis);
    case 'injection':
      return injectionFinding(analysis);
    case 'state-detail':
      return stateDetailFinding(analysis);
  }
}

/** "Run-to-run variation, measured here: 0.04 mean range over 20 orders (3 runs each)." Null without a repeat result. */
export function noiseReference(noise: NoiseFloor | null): string | null {
  if (!noise) return null;
  return `Run-to-run variation, measured here: ${decimal(noise.meanRange)} mean range over ${plural(noise.orders, 'order')} (${plural(noise.runs, 'run')} each).`;
}

// ---------------------------------------------------------------------------------------------------
// Text to paste into slides

export interface SummaryInput {
  /** The test, for example "Option order". */
  testLabel: string;
  scenarioTitle: string;
  finding: Finding;
  coverage: Coverage;
  noise?: string | null | undefined;
  mode: 'live' | 'recorded';
  /** Set when the run stopped early. */
  stopped?: string | null | undefined;
  notShown: string;
}

export function summaryText(input: SummaryInput): string {
  const lines = [
    `Robustness: ${input.testLabel} (${input.scenarioTitle})`,
    '',
    input.finding.headline,
  ];
  for (const line of input.finding.support) lines.push(`- ${line}`);
  if (input.noise) lines.push(`- ${input.noise}`);
  lines.push('', coverageText(input.coverage));
  if (input.stopped) lines.push(input.stopped);
  lines.push(
    input.mode === 'recorded'
      ? 'Mode: recorded, so answers were replayed from recordings.'
      : 'Mode: live, so every request was sent to the model.',
  );
  lines.push(
    '',
    `What this does not show: ${input.notShown}`,
    '',
    'Measured in the Decision Lab on this sample. The lab measures; you decide.',
  );
  return lines.join('\n');
}
