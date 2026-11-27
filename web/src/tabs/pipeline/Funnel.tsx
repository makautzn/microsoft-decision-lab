import { useMemo, type ReactElement } from 'react';
import { mergeClasses } from '@fluentui/react-components';
import { formatInteger, formatMs, formatPercent, plural } from '../../format';
import {
  describeRule,
  enabledStages,
  type ChainConfig,
  type ChainOutcome,
  type FunnelSummary,
  type StageFunnel,
} from './chain';
import {
  ORDER_TABLE_LIMIT,
  barShares,
  derivedRows,
  orderRows,
  percentOf,
  queueTagText,
  stageFraudText,
} from './funnelView';
import { STAGE_DEFINITIONS } from './presets';
import { usePipelineStyles } from './styles';

export interface FunnelProps {
  chain: ChainConfig;
  outcomes: readonly ChainOutcome[];
  summary: FunnelSummary;
  labels: readonly string[];
  /** True when the answers are recordings, so the times and tokens were saved with them and nothing was sent. */
  replayed?: boolean;
}

/** What the chain does with the sampled orders: a row per stage, the investigator queue, a few derived numbers and the orders. */
export function Funnel({
  chain,
  outcomes,
  summary,
  labels,
  replayed = false,
}: FunnelProps): ReactElement {
  const styles = usePipelineStyles();
  const table = useMemo(() => orderRows(outcomes, labels), [outcomes, labels]);
  const numbers = useMemo(() => derivedRows(summary, replayed), [summary, replayed]);
  const queue = summary.queue;
  const queueShares = percentOf(queue.orders, summary.orders);
  const tags = queueTagText(queue);
  const stagesOn = enabledStages(chain).length;

  return (
    <div className={styles.stack}>
      <h3 className={styles.h3}>Funnel</h3>
      <p className={styles.prose}>
        Each row shows how many orders the stage was asked about and what happened to them. Each bar
        is drawn against all {plural(summary.orders, 'order')} of the sample, so the part left empty
        is the orders that never reached that stage.
      </p>
      {stagesOn === 0 && (
        <p className={styles.prose}>
          No stage is switched on, so every order reaches the investigator queue.
        </p>
      )}

      <ol className={styles.funnel} aria-label="Stages in chain order, then the investigator queue">
        {summary.stages.map((stage, index) => (
          <StageRow
            key={stage.kind}
            stage={stage}
            number={index + 1}
            chain={chain}
            orders={summary.orders}
          />
        ))}
        <li className={styles.funnelRow}>
          <div className={styles.funnelHead}>
            <span className={styles.stageName}>Investigator queue</span>
            <span className={styles.small}>
              The expensive step. It receives the orders no stage settled.
            </span>
          </div>
          <div className={styles.counts}>
            <span>Reached {formatInteger(queue.orders)}</span>
            {queue.share !== null && (
              <span>{formatPercent(queue.share, 0)} of resolved orders</span>
            )}
          </div>
          <div className={styles.track} aria-hidden="true">
            {queueShares > 0 && (
              <div className={styles.barQueue} style={{ width: `${queueShares}%` }} />
            )}
          </div>
          {queue.orders === 0 ? (
            <p className={styles.small}>
              No order reached the investigator queue under these rules.
            </p>
          ) : (
            <>
              <p className={styles.small}>
                Labelled fraud orders in the queue: {formatInteger(queue.fraud)}.
              </p>
              {tags && <p className={styles.small}>{tags}</p>}
            </>
          )}
        </li>
      </ol>

      <div className={styles.legend}>
        <span className={styles.legendItem}>
          <span className={mergeClasses(styles.swatch, styles.swatchSettled)} aria-hidden="true" />
          Settled here
        </span>
        <span className={styles.legendItem}>
          <span className={mergeClasses(styles.swatch, styles.swatchPassed)} aria-hidden="true" />
          Passed on
        </span>
        <span className={styles.legendItem}>
          <span
            className={mergeClasses(styles.swatch, styles.swatchUnresolved)}
            aria-hidden="true"
          />
          No usable answer
        </span>
        <span className={styles.legendItem}>
          <span className={mergeClasses(styles.swatch, styles.swatchQueue)} aria-hidden="true" />
          Reached the queue
        </span>
      </div>

      {summary.unresolved > 0 && (
        <p className={styles.prose}>
          {plural(summary.unresolved, 'order')} could not be followed to the end because a stage the
          walk needed returned no usable answer. They are counted as neither released nor queued,
          and they are left out of the numbers below.
        </p>
      )}

      <h3 className={styles.h3}>Numbers from this run</h3>
      <table className={styles.table}>
        <caption className={styles.caption}>
          Figures for the {plural(summary.resolved, 'order')} that were followed to the end
        </caption>
        <tbody>
          {numbers.map((row) => (
            <tr key={row.id}>
              <th scope="row" className={mergeClasses(styles.th, styles.thNormal)}>
                {row.label}
              </th>
              <td className={styles.td}>
                <div>{row.value}</div>
                {row.note && <div className={styles.small}>{row.note}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <details className={styles.details}>
        <summary className={styles.summary}>
          Orders and their paths ({formatInteger(table.total)})
        </summary>
        <div className={styles.detailsBody}>
          <p className={styles.small}>
            Queue orders come first, the highest priority tag first.
            {table.total > ORDER_TABLE_LIMIT
              ? ` Showing the first ${formatInteger(ORDER_TABLE_LIMIT)} of ${formatInteger(table.total)}.`
              : ''}
          </p>
          <div
            className={styles.region}
            role="region"
            aria-label="Orders and their paths"
            tabIndex={0}
          >
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col" className={styles.th}>
                    Order
                  </th>
                  <th scope="col" className={styles.th}>
                    Path
                  </th>
                  <th scope="col" className={styles.th}>
                    Outcome
                  </th>
                  <th scope="col" className={styles.th}>
                    Fraud label
                  </th>
                  <th scope="col" className={styles.th}>
                    Chain time
                  </th>
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row) => (
                  <tr key={row.id}>
                    <th scope="row" className={mergeClasses(styles.th, styles.thNormal)}>
                      {row.id}
                    </th>
                    <td className={mergeClasses(styles.td, styles.tdWide)}>{row.path}</td>
                    <td className={styles.td}>{row.outcome}</td>
                    <td className={styles.td}>{row.label}</td>
                    <td className={styles.td}>
                      {row.chainMs === null ? 'Not measured' : formatMs(row.chainMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </div>
  );
}

interface StageRowProps {
  stage: StageFunnel;
  number: number;
  chain: ChainConfig;
  orders: number;
}

function StageRow({ stage, number, chain, orders }: StageRowProps): ReactElement {
  const styles = usePipelineStyles();
  const rule = chain.stages.find((entry) => entry.kind === stage.kind)?.rule ?? null;
  const shares = barShares(stage, orders);
  return (
    <li className={styles.funnelRow}>
      <div className={styles.funnelHead}>
        <span className={styles.stageName}>
          {number}. {STAGE_DEFINITIONS[stage.kind].name}
        </span>
        <span className={styles.small}>{describeRule(stage.kind, rule)}</span>
      </div>
      <div className={styles.counts}>
        <span>In {formatInteger(stage.ordersIn)}</span>
        <span>Settled here {formatInteger(stage.settled)}</span>
        <span>Passed on {formatInteger(stage.passedOn)}</span>
        <span>No usable answer {formatInteger(stage.unresolved)}</span>
      </div>
      <div className={styles.track} aria-hidden="true">
        {shares.settled > 0 && (
          <div className={styles.barSettled} style={{ width: `${shares.settled}%` }} />
        )}
        {shares.passed > 0 && (
          <div className={styles.barPassed} style={{ width: `${shares.passed}%` }} />
        )}
        {shares.unresolved > 0 && (
          <div className={styles.barUnresolved} style={{ width: `${shares.unresolved}%` }} />
        )}
      </div>
      <p className={styles.small}>{stageFraudText(stage)}</p>
    </li>
  );
}
