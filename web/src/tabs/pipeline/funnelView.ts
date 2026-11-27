import { formatInteger, formatMs, formatPercent, formatUsd, plural } from '../../format';
import { pathText } from './batch';
import {
  QUEUE_OUTCOME,
  type ChainOutcome,
  type FunnelSummary,
  type OrderStatus,
  type QueueSummary,
  type StageBucket,
  type StageFunnel,
} from './chain';
import type { ProjectedPair, SummaryMeasure, SummaryProjection } from './summaryProjection';

/** Words and ordering for the results of a sample run. No React or DOM code. */

/** The most orders the orders table lists. The funnel and the numbers always cover every order. */
export const ORDER_TABLE_LIMIT = 200;

/** "18 of 20 (90%)". */
export function ofText(count: number, total: number): string {
  const base = `${formatInteger(count)} of ${formatInteger(total)}`;
  return total > 0 ? `${base} (${formatPercent(count / total, 0)})` : base;
}

export interface BarShares {
  settled: number;
  passed: number;
  unresolved: number;
}

/** A count as a percentage of the sample, to two decimals so a bar's width stays short and free of rounding noise. */
export function percentOf(count: number, orders: number): number {
  if (orders <= 0) return 0;
  return Math.round(Math.min(100, (count / orders) * 100) * 100) / 100;
}

/** The parts of a stage's bar as a percentage of all the orders of the sample; the rest of the bar stays empty. */
export function barShares(bucket: StageBucket, orders: number): BarShares {
  return {
    settled: percentOf(bucket.settled, orders),
    passed: percentOf(bucket.passedOn, orders),
    unresolved: percentOf(bucket.unresolved, orders),
  };
}

/** The labelled fraud orders of one stage, in words. */
export function stageFraudText(stage: StageFunnel): string {
  const fraud = stage.fraud;
  if (fraud.ordersIn === 0) return 'No labelled fraud orders reached this stage.';
  const tail =
    fraud.unresolved > 0 ? `, ${formatInteger(fraud.unresolved)} with no usable answer` : '';
  return `Labelled fraud orders: ${formatInteger(fraud.ordersIn)} in, ${formatInteger(fraud.settled)} settled here, ${formatInteger(fraud.passedOn)} passed on${tail}.`;
}

/** The queue by priority tag, highest first; null when no stage tagged any order. */
export function queueTagText(queue: QueueSummary): string | null {
  const parts = queue.byTag
    .filter((tag) => tag.orders > 0)
    .map(
      (tag) =>
        `${tag.label} ${formatInteger(tag.orders)}${tag.fraud > 0 ? ` (${formatInteger(tag.fraud)} labelled fraud)` : ''}`,
    );
  if (parts.length === 0) return null;
  if (queue.untagged.orders > 0) parts.push(`not tagged ${formatInteger(queue.untagged.orders)}`);
  return `By priority tag, highest first: ${parts.join(', ')}.`;
}

export const fraudWords = (fraud: boolean | null): string =>
  fraud === null ? 'No label' : fraud ? 'Fraud' : 'Not fraud';

const STATUS_RANK: Record<OrderStatus, number> = { queue: 0, settled: 1, unresolved: 2 };

/** Queue orders first, the highest priority tag first among them, then settled orders, then unresolved ones; ties by id. */
function queueFirst(a: ChainOutcome, b: ChainOutcome): number {
  const status = STATUS_RANK[a.status] - STATUS_RANK[b.status];
  if (status !== 0) return status;
  if (a.status === 'queue') {
    const tag = (b.tag?.index ?? -1) - (a.tag?.index ?? -1);
    if (tag !== 0) return tag;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Up to `limit` orders from the queue, the highest priority first. */
export function queueOrders(outcomes: readonly ChainOutcome[], limit: number): ChainOutcome[] {
  return outcomes
    .filter((outcome) => outcome.status === 'queue')
    .sort(queueFirst)
    .slice(0, Math.max(0, limit));
}

export interface OrderRow {
  id: string;
  path: string;
  outcome: string;
  label: string;
  chainMs: number | null;
}

/** The rows of the orders table, in the order of {@link queueFirst}. `total` counts every order, not only the rows shown. */
export function orderRows(
  outcomes: readonly ChainOutcome[],
  labels: readonly string[],
  limit: number = ORDER_TABLE_LIMIT,
): { rows: OrderRow[]; total: number } {
  const sorted = [...outcomes].sort(queueFirst);
  return {
    total: sorted.length,
    rows: sorted.slice(0, Math.max(0, limit)).map((outcome) => ({
      id: outcome.id,
      path: pathText(outcome, labels),
      outcome:
        outcome.status === 'unresolved' ? 'Not resolved' : (outcome.outcome ?? QUEUE_OUTCOME),
      label: fraudWords(outcome.fraud),
      chainMs: outcome.chainMs,
    })),
  };
}

export interface DerivedRow {
  id: string;
  label: string;
  value: string;
  note: string | null;
}

/**
 * The short table under the funnel: what reaches the queue, what is missed, and what the chain costs in calls, time and tokens.
 * `replayed` is true for a run from recordings: the times and tokens were saved when the answers were recorded, and nothing was sent.
 */
export function derivedRows(summary: FunnelSummary, replayed = false): DerivedRow[] {
  const { queue, fraud, calls, chainMs, tokens, costUsd } = summary;
  const rows: DerivedRow[] = [
    {
      id: 'queue',
      label: 'Orders reaching the investigator queue',
      value: ofText(queue.orders, summary.resolved),
      note: null,
    },
  ];

  if (fraud.labelled === 0) {
    rows.push({
      id: 'fraud',
      label: 'Labelled fraud orders',
      value: 'The orders carry no fraud label, so missed fraud cannot be counted.',
      note: null,
    });
  } else if (fraud.total === 0) {
    rows.push({
      id: 'fraud',
      label: 'Labelled fraud orders',
      value: `None of the ${plural(fraud.labelled, 'labelled order')} is fraud.`,
      note: null,
    });
  } else {
    const interval = fraud.releasedEarlyInterval;
    rows.push(
      {
        id: 'caught',
        label: 'Labelled fraud orders that reached the queue',
        value: ofText(fraud.caught, fraud.total),
        note: null,
      },
      {
        id: 'missed',
        label: 'Labelled fraud orders released before the queue',
        value: ofText(fraud.releasedEarly, fraud.total),
        note: interval
          ? `95% Wilson interval for this share: ${formatPercent(interval.low, 0)} to ${formatPercent(interval.high, 0)}. A small sample gives a wide interval.`
          : null,
      },
    );
  }

  rows.push({
    id: 'calls',
    label: 'Decision calls the chain makes',
    value: `${formatInteger(calls.made)} of ${formatInteger(calls.allStages)} if every stage were asked for every order`,
    note: `${plural(calls.avoided, 'call')} not made.`,
  });

  rows.push({
    id: 'time',
    label: 'Chain time per order',
    value: chainMs
      ? `mean ${formatMs(chainMs.mean)}, median ${formatMs(chainMs.p50)}, 95th percentile ${formatMs(chainMs.p95)}`
      : 'Not measured',
    note: replayed
      ? 'The times saved with the recording, added up to where each order stopped. They were measured when the answers were recorded, not on this laptop.'
      : 'The measured times of the stages asked, added up to where each order stopped. They include the network round trip from this laptop.',
  });

  rows.push({
    id: 'tokens',
    label: replayed ? 'Tokens in the recorded answers' : 'Tokens sent to Decision',
    value:
      tokens.rows > 0
        ? `${plural(tokens.input, 'input token')}, ${plural(tokens.output, 'output token')}`
        : 'Not reported',
    note: null,
  });

  rows.push({
    id: 'cost',
    label: 'Cost at the current price',
    value: costUsd === null ? 'Not available' : formatUsd(costUsd),
    note:
      costUsd === null
        ? 'Needs token usage from the answers and a price.'
        : replayed
          ? 'Nothing was charged for this run. This is what the same calls would cost live.'
          : null,
  });

  return rows;
}

/** What "Summarise a few" measured, in one sentence: "Measured on 5 summaries: mean 640 input and 210 output tokens, 2.30 s of model time per summary." */
export function measuredWords(measure: SummaryMeasure): string {
  const parts: string[] = [];
  if (measure.meanInputTokens !== null && measure.meanOutputTokens !== null) {
    parts.push(
      `${formatInteger(Math.round(measure.meanInputTokens))} input and ${formatInteger(Math.round(measure.meanOutputTokens))} output tokens`,
    );
  }
  if (measure.meanMs !== null) parts.push(`${formatMs(measure.meanMs)} of model time`);
  const head = `Measured on ${plural(measure.count, 'summary', 'summaries')}`;
  return parts.length > 0
    ? `${head}: mean ${parts.join(', ')} per summary.`
    : `${head}. The chat model reported no tokens or time.`;
}

/** "Summaries needed: 46 of 100 orders (46%)." */
export function neededWords(projection: SummaryProjection): string {
  const share = projection.share === null ? '' : ` (${formatPercent(projection.share, 0)})`;
  return `Summaries needed: ${formatInteger(projection.needed)} of ${plural(projection.orders, 'order')}${share}.`;
}

export interface ProjectionRow {
  id: string;
  label: string;
  queueOnly: string;
  everyOrder: string;
  saved: string;
}

/** The projection as table rows: summaries, tokens, model time and, only with typed prices, US dollars. */
export function projectionRows(projection: SummaryProjection): ProjectionRow[] {
  const rows: ProjectionRow[] = [
    {
      id: 'summaries',
      label: 'Summaries',
      queueOnly: formatInteger(projection.needed),
      everyOrder: formatInteger(projection.orders),
      saved: formatInteger(Math.max(0, projection.orders - projection.needed)),
    },
  ];
  const add = (
    id: string,
    label: string,
    pair: ProjectedPair | null,
    format: (value: number) => string,
  ): void => {
    if (pair)
      rows.push({
        id,
        label,
        queueOnly: format(pair.queueOnly),
        everyOrder: format(pair.everyOrder),
        saved: format(pair.saved),
      });
  };
  add('tokens', 'Tokens', projection.tokens, (value) => formatInteger(Math.round(value)));
  add('time', 'Model time, one summary after another', projection.modelMs, formatMs);
  add('usd', 'US dollars at the prices you entered', projection.usd, formatUsd);
  return rows;
}
