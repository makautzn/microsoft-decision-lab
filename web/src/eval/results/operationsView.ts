import type { RunSummary, SavedRun } from '@shared/index';
import { formatInteger, formatMs, formatUsd, plural } from '../../format';
import { latencyBasis } from './text';
import type { Fact, OperationsView } from './types';

export interface OperationsViewInput {
  summary: RunSummary;
  mode: SavedRun['mode'];
  /** Whether a price was supplied for the cost estimate. */
  hasPrice: boolean;
}

const fact = (term: string, value: string, note?: string): Fact =>
  note === undefined ? { term, value } : { term, value, note };

const perCall = (mean: number | null): string | undefined =>
  mean === null ? undefined : `${formatInteger(Math.round(mean))} per call on average`;

/** Speed, token use and estimated cost, all worked out from the numbers the run recorded. */
export function buildOperationsView({
  summary,
  mode,
  hasPrice,
}: OperationsViewInput): OperationsView {
  const { latency, tokens: totals, cost } = summary;
  const notes: string[] = [];

  const latencyView =
    latency === null
      ? null
      : {
          basis: latencyBasis(mode),
          facts: [
            fact('Median (p50)', formatMs(latency.p50), 'Half of the calls were quicker'),
            fact('p95', formatMs(latency.p95), 'One call in 20 was slower'),
            fact(
              'Slowest',
              formatMs(latency.max),
              `Out of ${plural(latency.count, 'answered call')} timed`,
            ),
          ],
        };

  const tokens =
    totals.rows === 0
      ? null
      : [
          fact('Tokens in', formatInteger(totals.input), perCall(totals.meanInputPerRow)),
          fact('Tokens out', formatInteger(totals.output), perCall(totals.meanOutputPerRow)),
        ];

  let costView: OperationsView['cost'] = null;
  if (cost !== null && cost.perRow !== null) {
    costView = {
      facts: [
        fact(
          'Per 1,000 rows',
          formatUsd(cost.perRow * 1000),
          `The average over ${plural(cost.rows, 'call')} that reported token counts`,
        ),
        fact('This run', formatUsd(cost.total)),
        fact(
          'Price used',
          `${formatUsd(cost.prices.inputPerMillion)} in, ${formatUsd(cost.prices.outputPerMillion)} out`,
          'Per million tokens',
        ),
      ],
      note: 'An estimate: the token counts this run recorded, multiplied by the price you set. It is not a bill.',
    };
  } else if (tokens !== null) {
    notes.push(
      hasPrice
        ? 'The price that is set could not be applied to the recorded token counts, so cost is not estimated.'
        : 'No price is set, so cost is not estimated.',
    );
  }

  if (latency === null && tokens !== null) notes.push('No answered call recorded its latency.');
  if (tokens === null && latency !== null) {
    notes.push('No call reported token counts, so token use and cost are not shown.');
  }

  return {
    latency: latencyView,
    tokens,
    cost: costView,
    empty:
      latency === null && tokens === null
        ? 'This run recorded neither call timings nor token counts, so there is nothing to show about speed or cost.'
        : null,
    notes,
  };
}
