import { formatInteger, formatMs, formatPercent, formatUsd } from '../../format';
import { thresholdText, type ArmReport, type CascadeReport } from './cascade';
import type { TableData } from './DataTable';

export const PRICE_PROMPT = 'Enter prices to see cost';
export const NOT_AVAILABLE = 'Not available';

const armsOf = (report: CascadeReport): readonly ArmReport[] => [
  report.decision,
  report.chat,
  report.cascade,
];

function armName(arm: ArmReport, report: CascadeReport): string {
  switch (arm.id) {
    case 'decision':
      return `Decision alone, flags from ${thresholdText(report.decisionOnlyThreshold)}%`;
    case 'chat':
      return 'Chat model alone';
    case 'cascade':
      return 'Cascade';
  }
}

/** What each arm decided, as counts and as the rates they give. A dash is a rate that cannot be worked out. */
export function decisionsTable(report: CascadeReport): TableData {
  return {
    caption: 'What each arm decided on the orders both runs scored',
    columns: [
      { header: 'Arm' },
      { header: 'True positives', numeric: true },
      { header: 'False positives', numeric: true },
      { header: 'False negatives', numeric: true },
      { header: 'True negatives', numeric: true },
      { header: 'Precision', numeric: true },
      { header: 'Recall', numeric: true },
      { header: 'F1', numeric: true },
    ],
    rows: armsOf(report).map((arm) => ({
      key: arm.id,
      cells: [
        armName(arm, report),
        formatInteger(arm.confusion.tp),
        formatInteger(arm.confusion.fp),
        formatInteger(arm.confusion.fn),
        formatInteger(arm.confusion.tn),
        formatPercent(arm.rates.precision),
        formatPercent(arm.rates.recall),
        formatPercent(arm.rates.f1),
      ],
    })),
  };
}

/** Asks for the prices only when an arm sends orders to the chat model and no price was entered. */
export function costCell(arm: ArmReport, chatPriced: boolean): string {
  if (arm.costPerThousandUsd !== null) return formatUsd(arm.costPerThousandUsd);
  return arm.chatCalls > 0 && !chatPriced ? PRICE_PROMPT : NOT_AVAILABLE;
}

const sentCell = (arm: ArmReport): string =>
  `${formatInteger(arm.chatCalls)} (${formatPercent(arm.chatShare, 0)})`;

const latencyCell = (arm: ArmReport): string =>
  arm.latency.sumMs === null ? NOT_AVAILABLE : formatMs(arm.latency.sumMs);

/** How many orders each arm gives the chat model, what that costs per 1,000 orders, and a rough time per order. */
export function costTable(report: CascadeReport, chatPriced: boolean): TableData {
  return {
    caption: 'Orders sent to the chat model, cost and time of each arm',
    columns: [
      { header: 'Arm' },
      { header: 'Orders sent to the chat model', numeric: true },
      { header: 'Cost per 1,000 orders', numeric: true },
      { header: 'Time per order, sum of medians', numeric: true },
    ],
    rows: armsOf(report).map((arm) => ({
      key: arm.id,
      cells: [armName(arm, report), sentCell(arm), costCell(arm, chatPriced), latencyCell(arm)],
    })),
  };
}
