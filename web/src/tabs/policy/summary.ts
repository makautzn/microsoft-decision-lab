import type { BandPolicy, OptimizedBands } from '@shared/index';
import { countOf, modeName, modeNote, type Noun } from '../../eval/results/text';
import { formatInteger } from '../../format';
import type { CurrentScoreWords } from './baseline';
import { ASSUMED_COSTS_CAVEAT, ILLUSTRATIVE_CAVEAT, NO_AUTO_REJECT } from './defaults';
import { describeValue } from './fields';
import {
  ACTION_MEANING,
  ACTION_NAME,
  bandsText,
  capacitySentence,
  contextSentences,
  costsAreIllustrative,
  outcomeStatements,
  type CapacityInput,
  type CapacityView,
  type CostContext,
  type CostFields,
  type OutcomeView,
  type Workload,
} from './policyModel';
import type { PointCounts } from './scored';
import { CHECK_BEFORE_SETTING, type SliceTable } from './sliceBands';
import { compareCost, formatCost, formatPerThousand, percentWords, scoredCount } from './text';

export interface CapacitySummary {
  input: CapacityInput;
  view: CapacityView;
  workload: Workload;
  cheapest: OptimizedBands | null;
  /** What the current bands cost for every 1,000 orders, to set beside the cost of reviewing only to capacity. */
  bandsCostPerThousand: number;
}

/** Everything the copied summary says, already worked out, so the page and the summary cannot disagree. */
export interface SummaryInput {
  runLabel: string;
  mode: 'live' | 'recorded';
  /** The yes or no question being decided. */
  question: string;
  noun: Noun;
  counts: PointCounts;
  baseRate: number;
  /** Fraud share of the run itself; null when nothing is scored. */
  runShare: number | null;
  /** The share the dataset suggests; null for an uploaded dataset. */
  suggestedRate: number | null;
  costs: CostFields;
  bands: BandPolicy;
  outcome: OutcomeView;
  context: CostContext;
  capacity: CapacitySummary | null;
  currentScore: CurrentScoreWords | null;
  slices: SliceTable | null;
}

function costLines(costs: CostFields): string[] {
  return [
    `- One missed fraud: ${describeValue('missedFraud', costs.missedFraud)}`,
    `- One manual review: ${describeValue('reviewCase', costs.reviewCase)}`,
    `- Holding one legitimate order: ${describeValue('falseHold', costs.falseHold)}`,
    `- Reviewer recall: ${describeValue('reviewerRecall', costs.reviewerRecall)}`,
  ];
}

function outcomeLines(outcome: OutcomeView, noun: Noun): string[] {
  const rows = outcome.rows.map(
    (row) =>
      `- ${ACTION_NAME[row.action]} (${ACTION_MEANING[row.action]}): ${formatPerThousand(row.perThousand)} ${noun.many} (${percentWords(row.share, 1)})`,
  );
  return [
    ...rows,
    ...outcomeStatements(outcome, noun).map(({ term, value }) => `- ${term}: ${value}`),
  ];
}

function contextLines(context: CostContext, noun: Noun): string[] {
  return contextSentences(context, noun).map((sentence) => `- ${sentence}`);
}

/** The capacity section as sentences, written once for the page and for the copied summary. */
export function capacityStatements(capacity: CapacitySummary, noun: Noun): string[] {
  const { input, view, workload } = capacity;
  const lines = [
    `Review capacity: ${formatInteger(input.ordersPerDay)} ${noun.many} a day and ${formatInteger(input.reviewsPerDay)} reviews a day (${percentWords(view.share, 1)} of ${noun.many}).`,
  ];
  if (view.overVolume)
    lines.push(
      `Your team can review more than arrives each day, so every ${noun.one} can be reviewed.`,
    );
  lines.push(capacitySentence(view, capacity.cheapest, noun));
  const atCapacity = view.cost.perCase * 1000;
  lines.push(
    `Reviewing only what your capacity allows (no hold band) costs ${formatCost(atCapacity)} per 1,000 ${noun.many}. Your bands cost ${compareCost(capacity.bandsCostPerThousand, atCapacity, 'that')}.`,
  );
  if (view.suggestedReviewFrom !== null) {
    lines.push(
      `That capacity implies Review from ${describeValue('reviewFrom', view.suggestedReviewFrom)}.`,
    );
  }
  const over =
    workload.overBy > 0
      ? `, ${formatInteger(Math.round(workload.overBy))} a day more than your team can review`
      : `, within the ${formatInteger(workload.capacityPerDay)} a day your team can review`;
  lines.push(
    `Your bands send ${percentWords(workload.personShare, 1)} of ${noun.many} to a person (review and hold), about ${formatInteger(Math.round(workload.perDay))} a day${over}.`,
  );
  return lines;
}

/** Plain text for the clipboard. No markup, so it pastes cleanly into an email or a ticket. */
export function buildSummary(input: SummaryInput): string {
  const { counts, noun } = input;
  const scored = countOf(counts.scored, noun);
  const illustrative = costsAreIllustrative(input.costs);
  const lines: string[] = [
    'Policy summary',
    '',
    `Run: ${input.runLabel} (${modeName(input.mode)})`,
    modeNote(input.mode),
    `Question: ${input.question}`,
    `Scored: ${scored} (${formatInteger(counts.positives)} fraud, ${formatInteger(counts.negatives)} legitimate)`,
    '',
    `Fraud share in production: ${percentWords(input.baseRate, 2)}. This run: ${percentWords(input.runShare, 1)} fraud.${input.suggestedRate === null ? '' : ` The dataset suggests ${percentWords(input.suggestedRate, 2)}.`}`,
    `Everything below is re-weighted to the production share, so it describes 1,000 ${noun.many} at that share rather than the run itself.`,
    '',
    illustrative
      ? 'Costs (illustrative placeholders, replace with your own numbers):'
      : 'Costs (assumptions entered in the Policy tab, not measurements):',
    ...costLines(input.costs),
    '',
    `Bands: ${bandsText(input.bands)}.`,
    NO_AUTO_REJECT,
    '',
    `For every 1,000 ${noun.many} (on these ${scoredCount(counts.scored, noun)} at your costs, re-weighted to ${percentWords(input.baseRate, 2)} fraud):`,
    ...outcomeLines(input.outcome, noun),
    ...contextLines(input.context, noun),
  ];
  if (input.capacity) lines.push('', ...capacityStatements(input.capacity, noun));
  if (input.currentScore) {
    lines.push('', 'Compared with your current score:', input.currentScore.basis);
    if (input.currentScore.recall) lines.push(input.currentScore.recall);
    if (input.currentScore.cost) lines.push(input.currentScore.cost);
    lines.push(...input.currentScore.notes);
  }
  if (input.slices) {
    lines.push(
      '',
      `Who is flagged, by ${input.slices.column}:`,
      ...input.slices.findings,
      CHECK_BEFORE_SETTING,
    );
  }
  lines.push('', illustrative ? ILLUSTRATIVE_CAVEAT : ASSUMED_COSTS_CAVEAT, NO_AUTO_REJECT);
  return lines.join('\n');
}
