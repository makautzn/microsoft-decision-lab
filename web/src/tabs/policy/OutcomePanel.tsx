import { useMemo, type ReactElement } from 'react';
import { mergeClasses } from '@fluentui/react-components';
import type { BandPolicy } from '@shared/index';
import { upperFirst, type Noun } from '../../eval/results/text';
import { CopyButton } from '../../ui/CopyButton';
import { DataTable, type TableData } from './DataTable';
import {
  actionLabel,
  contextSentences,
  liveSummary,
  outcomeStatements,
  totalRow,
  type BandNotice,
  type CostContext,
  type OutcomeView,
} from './policyModel';
import { Section } from './Section';
import { usePolicyStyles } from './styles';
import { formatPerThousand, percentText, percentWords, scoredCount } from './text';
import { useDebouncedValue } from './useDebouncedValue';

/** How long the bands must stay still before a screen reader hears what they now do. */
const SPEAK_AFTER_MS = 800;

export interface OutcomePanelProps {
  outcome: OutcomeView;
  context: CostContext;
  bands: BandPolicy;
  notice: BandNotice;
  baseRate: number;
  scored: number;
  noun: Noun;
  /** Builds the plain text for the clipboard when the button is pressed. */
  summary: () => string;
}

function tableOf(outcome: OutcomeView, noun: Noun): TableData {
  const many = upperFirst(noun.many);
  const total = totalRow(outcome.rows);
  return {
    caption: `What the bands do for every 1,000 ${noun.many}, split into approve, review and hold`,
    columns: [
      { header: 'Decision' },
      { header: `Share of ${noun.many}`, numeric: true },
      { header: `${many} per 1,000`, numeric: true },
      { header: 'Fraud per 1,000', numeric: true },
      { header: 'Legitimate per 1,000', numeric: true },
    ],
    rows: [
      ...outcome.rows.map((row) => ({
        key: row.action,
        cells: [
          actionLabel(row.action),
          percentText(row.share, 1),
          formatPerThousand(row.perThousand),
          formatPerThousand(row.fraudPerThousand),
          formatPerThousand(row.legitimatePerThousand),
        ],
      })),
      {
        key: 'all',
        total: true,
        cells: [
          `All ${noun.many}`,
          percentText(total.share, 1),
          formatPerThousand(total.perThousand),
          formatPerThousand(total.fraudPerThousand),
          formatPerThousand(total.legitimatePerThousand),
        ],
      },
    ],
  };
}

/** What the current bands do to 1,000 orders, as a table and as plain statements, with the cost next to its alternatives. */
export function OutcomePanel({
  outcome,
  context,
  bands,
  notice,
  baseRate,
  scored,
  noun,
  summary,
}: OutcomePanelProps): ReactElement {
  const styles = usePolicyStyles();
  const table = useMemo(() => tableOf(outcome, noun), [outcome, noun]);
  const statements = useMemo(() => outcomeStatements(outcome, noun), [outcome, noun]);
  const sentences = useMemo(() => contextSentences(context, noun), [context, noun]);
  const spoken = useDebouncedValue(
    [notice.message, liveSummary(bands, outcome, noun)].filter((part) => part !== null).join(' '),
    SPEAK_AFTER_MS,
  );
  return (
    <Section title={`What happens to 1,000 ${noun.many}`}>
      <p className={styles.prose}>
        On these <span className="num">{scoredCount(scored, noun)}</span> at your costs, re-weighted
        to <span className="num">{percentWords(baseRate, 2)}</span> fraud, your bands do this for
        every 1,000 {noun.many}.
      </p>
      <DataTable table={table} />
      <h3 className={styles.subhead}>What the bands catch and miss</h3>
      <dl className={styles.statList}>
        {statements.map((statement) => (
          <div key={statement.term} className={styles.stat}>
            <dt className={styles.statTerm}>{statement.term}</dt>
            <dd className={mergeClasses(styles.statValue, 'num')}>{statement.value}</dd>
          </div>
        ))}
      </dl>
      <h3 className={styles.subhead}>Against the alternatives</h3>
      <ul className={styles.list}>
        {sentences.map((sentence) => (
          <li key={sentence}>{sentence}</li>
        ))}
      </ul>
      <div className={styles.controls}>
        <CopyButton label="Copy summary" text={summary} />
      </div>
      <div className={styles.hidden} role="status" aria-live="polite" aria-atomic="true">
        {spoken}
      </div>
    </Section>
  );
}
