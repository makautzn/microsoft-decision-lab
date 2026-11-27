import { useId, type ReactElement } from 'react';
import { formatInteger, formatMs, formatPercent, formatUsd, plural } from '../../format';
import { DataTable, type TableData } from './DataTable';
import { Facts } from './Facts';
import { costPerThousand, validReplyRate, type LlmHealth } from './llmRun';
import { useHybridStyles } from './styles';

export interface HealthBlockProps {
  health: LlmHealth;
  /** Whether the person has typed the chat model's prices. */
  priced: boolean;
  /** The orders that were compared, to say when the run covers fewer of them. */
  orders: number;
}

function repliesTable(health: LlmHealth): TableData {
  const row = (key: string, label: string, count: number) => ({
    key,
    cells: [label, formatInteger(count)],
  });
  return {
    caption: "How the chat model's replies ended",
    columns: [{ header: 'Outcome' }, { header: 'Orders', numeric: true }],
    rows: [
      row('ok', 'Valid answer', health.ok),
      row('invalid', 'Reply not valid for the format', health.invalid),
      row('refused', 'Refused or filtered', health.refused),
      row('truncated', 'Cut off at the reply limit', health.truncated),
      row('failed', 'No reply', health.failed),
    ],
  };
}

function costText(health: LlmHealth, priced: boolean): string {
  if (!priced) return 'Enter prices to see cost';
  const cost = costPerThousand(health);
  return cost === null ? 'Not available, no call reported token counts' : formatUsd(cost);
}

/** Whether the chat model's replies could be used, and what each call took and cost. */
export function HealthBlock({ health, priced, orders }: HealthBlockProps): ReactElement {
  const styles = useHybridStyles();
  const headingId = useId();
  const replies = health.rows - health.failed;
  const rate = validReplyRate(health);
  const partialUsage = health.usageRows < replies;
  return (
    <div className={styles.stack} role="group" aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.subhead}>
        Chat model health
      </h3>
      <p className={styles.prose}>
        A reply can only be scored if it is valid JSON in the requested format. Nothing here is
        dropped or filled in: a reply that cannot be used counts as a failed order.
      </p>
      {health.rows < orders && (
        <p className={styles.note}>
          The run covers {formatInteger(health.rows)} of the {plural(orders, 'order')}, because it
          stopped early.
        </p>
      )}
      <DataTable table={repliesTable(health)} />
      <Facts
        facts={[
          {
            term: 'Valid answers',
            value:
              rate === null
                ? 'No reply to read'
                : `${formatPercent(rate)} of ${plural(replies, 'reply', 'replies')}`,
            numeric: true,
          },
          {
            term: 'Input tokens per call',
            value: formatInteger(health.inputPerCall),
            numeric: true,
          },
          {
            term: 'Output tokens per call',
            value: formatInteger(health.outputPerCall),
            numeric: true,
          },
          { term: 'Latency, median', value: formatMs(health.latencyP50Ms), numeric: true },
          { term: 'Latency, 95th percentile', value: formatMs(health.latencyP95Ms), numeric: true },
          { term: 'Cost per 1,000 orders', value: costText(health, priced), numeric: priced },
        ]}
      />
      {partialUsage && health.usageRows > 0 && (
        <p className={styles.note}>
          Token counts and cost come from the {plural(health.usageRows, 'call')} that reported them,
          out of {plural(replies, 'reply', 'replies')}.
        </p>
      )}
    </div>
  );
}
