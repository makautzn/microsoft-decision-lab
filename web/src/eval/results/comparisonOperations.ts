import {
  costFromUsage,
  latencyStats,
  tokenTotals,
  type SavedRun,
  type TokenPrices,
} from '@shared/index';
import { formatInteger, formatMs, formatUsd } from '../../format';
import type { ComparisonOperationsView, RunNames } from './comparisonTypes';
import { formatRelativeChange, latencyBasis } from './text';
import type { TableRow } from './types';

/** Price per million tokens. A run without a price gets no cost figure. */
export interface ComparisonPrices {
  /** The price of both runs, unless `pricesA` or `pricesB` gives one of them its own. */
  prices?: TokenPrices;
  /** The price of the first run alone. */
  pricesA?: TokenPrices;
  /** The price of the second run alone. */
  pricesB?: TokenPrices;
}

export interface ComparisonOperationsInput extends ComparisonPrices {
  a: SavedRun;
  b: SavedRun;
  names: RunNames;
}

interface Measures {
  p50: number | null;
  p95: number | null;
  inputPer1000: number | null;
  outputPer1000: number | null;
  costPer1000: number | null;
  /** Calls that reported token counts. */
  reporting: number;
}

/** The same rows and rules the single-run summary uses: answered calls for latency, every reported usage for tokens. */
function measure(run: SavedRun, prices: TokenPrices | undefined): Measures {
  const latency = latencyStats(
    run.rows.flatMap((row) =>
      row.answers !== null && typeof row.latencyMs === 'number' ? [row.latencyMs] : [],
    ),
  );
  const tokens = tokenTotals(run.rows.map((row) => row.usage));
  let costTotal = 0;
  let costRows = 0;
  if (prices !== undefined) {
    for (const row of run.rows) {
      const cost = costFromUsage(row.usage, prices);
      if (cost === null) continue;
      costTotal += cost;
      costRows++;
    }
  }
  return {
    p50: latency?.p50 ?? null,
    p95: latency?.p95 ?? null,
    inputPer1000: tokens.meanInputPerRow === null ? null : tokens.meanInputPerRow * 1000,
    outputPer1000: tokens.meanOutputPerRow === null ? null : tokens.meanOutputPerRow * 1000,
    costPer1000: costRows === 0 ? null : (costTotal / costRows) * 1000,
    reporting: tokens.rows,
  };
}

interface Line {
  key: string;
  label: string;
  read: (measures: Measures) => number | null;
  format: (value: number) => string;
}

const wholeTokens = (value: number): string => formatInteger(Math.round(value));

const LINES: readonly Line[] = [
  { key: 'p50', label: 'Median latency (p50)', read: (m) => m.p50, format: formatMs },
  { key: 'p95', label: 'p95 latency', read: (m) => m.p95, format: formatMs },
  {
    key: 'input',
    label: 'Input tokens per 1,000 rows',
    read: (m) => m.inputPer1000,
    format: wholeTokens,
  },
  {
    key: 'output',
    label: 'Output tokens per 1,000 rows',
    read: (m) => m.outputPer1000,
    format: wholeTokens,
  },
  {
    key: 'cost',
    label: 'Estimated cost per 1,000 rows',
    read: (m) => m.costPer1000,
    format: formatUsd,
  },
];

const MIXED_BASIS =
  'One run was live and the other replayed recordings. Live latency is measured by the lab server for each call; a replay shows the upstream latency recorded with each answer. Compare the two with care.';

function basisFor(a: SavedRun, b: SavedRun): string {
  return a.mode === b.mode ? latencyBasis(a.mode) : MIXED_BASIS;
}

/** One run, with what is measured about it and what its cost is worked out at. */
interface Side {
  name: string;
  measures: Measures;
  prices: TokenPrices | undefined;
}

const describeRate = (prices: TokenPrices): string =>
  `${formatUsd(prices.inputPerMillion)} in, ${formatUsd(prices.outputPerMillion)} out`;

/** Both runs are priced alike: at the same rates, or both unpriced. */
const pricedAlike = (a: TokenPrices | undefined, b: TokenPrices | undefined): boolean =>
  a === undefined || b === undefined
    ? a === b
    : a.inputPerMillion === b.inputPerMillion && a.outputPerMillion === b.outputPerMillion;

/**
 * Why a cost figure is missing, and what the cost figures are worked out at. With one price for both runs the
 * wording is the same as for a single run; with two prices each run's own is named.
 */
function costWords(a: Side, b: Side): { notes: string[]; estimate: string } {
  const hasTokens = a.measures.reporting > 0 || b.measures.reporting > 0;
  const costed = [a, b].filter((side) => side.measures.costPer1000 !== null);

  if (pricedAlike(a.prices, b.prices)) {
    const { prices } = a;
    const missing =
      prices === undefined
        ? 'No price is set, so cost is not estimated.'
        : 'The price that is set could not be applied to the recorded token counts, so cost is not estimated.';
    return {
      notes: hasTokens && costed.length === 0 ? [missing] : [],
      estimate:
        costed.length > 0 && prices !== undefined
          ? ` Cost is an estimate: the recorded token counts multiplied by the price you set (${describeRate(prices)}, per million tokens).`
          : '',
    };
  }

  const notes = [a, b].flatMap((side) => {
    if (side.measures.reporting === 0 || side.measures.costPer1000 !== null) return [];
    return [
      side.prices === undefined
        ? `No price is set for ${side.name}, so its cost is not estimated.`
        : `The price that is set for ${side.name} could not be applied to its recorded token counts, so its cost is not estimated.`,
    ];
  });
  const named = costed.flatMap((side) =>
    side.prices === undefined ? [] : [{ name: side.name, rate: describeRate(side.prices) }],
  );
  const [first, second] = named;
  if (first === undefined) return { notes, estimate: '' };
  if (second === undefined) {
    return {
      notes,
      estimate: ` Cost is an estimate: the recorded token counts multiplied by the price set for ${first.name} (${first.rate}, per million tokens).`,
    };
  }
  return {
    notes,
    estimate: ` Cost is an estimate: the recorded token counts multiplied by the price set for each run (${named.map(({ name, rate }) => `${name} at ${rate}`).join('; ')}; per million tokens).`,
  };
}

/**
 * Speed, token use and estimated cost of two runs side by side. Change is the second run relative to the first.
 * Each run is worked out at its own price, so a run priced differently (a chat model, say) is not costed at the other's.
 */
export function buildComparisonOperations({
  a,
  b,
  names,
  prices,
  pricesA,
  pricesB,
}: ComparisonOperationsInput): ComparisonOperationsView {
  const ownA = pricesA ?? prices;
  const ownB = pricesB ?? prices;
  const measuresA = measure(a, ownA);
  const measuresB = measure(b, ownB);
  const cost = costWords(
    { name: names.a, measures: measuresA, prices: ownA },
    { name: names.b, measures: measuresB, prices: ownB },
  );

  const rows: TableRow[] = [];
  for (const line of LINES) {
    const valueA = line.read(measuresA);
    const valueB = line.read(measuresB);
    if (valueA === null && valueB === null) continue;
    rows.push({
      key: line.key,
      cells: [
        line.label,
        valueA === null ? '–' : line.format(valueA),
        valueB === null ? '–' : line.format(valueB),
        formatRelativeChange(valueA, valueB),
      ],
    });
  }

  const hasLatency = measuresA.p50 !== null || measuresB.p50 !== null;
  const hasTokens = measuresA.reporting > 0 || measuresB.reporting > 0;
  const notes: string[] = [...cost.notes];
  if (hasTokens && (measuresA.reporting === 0 || measuresB.reporting === 0)) {
    const missing = measuresA.reporting === 0 ? names.a : names.b;
    notes.push(`${missing} reported no token counts, so its token and cost figures are blank.`);
  }
  if (hasLatency && (measuresA.p50 === null || measuresB.p50 === null)) {
    const missing = measuresA.p50 === null ? names.a : names.b;
    notes.push(`${missing} recorded no call timings, so its latency figures are blank.`);
  }

  if (rows.length === 0) {
    return {
      basis: null,
      table: null,
      tableNote: null,
      notes: [],
      empty:
        'Neither run recorded call timings or token counts, so there is nothing to compare about speed or cost.',
    };
  }

  return {
    basis: hasLatency ? basisFor(a, b) : null,
    table: {
      caption: `Speed, token use and estimated cost of ${names.a} and ${names.b}`,
      columns: [
        { header: 'Measure' },
        { header: names.a, numeric: true },
        { header: names.b, numeric: true },
        { header: 'Change', numeric: true },
      ],
      rows,
    },
    tableNote: `Change shows ${names.b} relative to ${names.a}.${cost.estimate}`,
    notes,
    empty: null,
  };
}
