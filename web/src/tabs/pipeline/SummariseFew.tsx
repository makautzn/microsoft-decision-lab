import { useMemo, type ReactElement } from 'react';
import { Button, Field, Input, mergeClasses } from '@fluentui/react-components';
import { PlayRegular, StopRegular } from '@fluentui/react-icons';
import { parsePrice, stateForRecord } from '@shared/index';
import { formatInteger, plural } from '../../format';
import { useSession } from '../../shell/SessionContext';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { SUMMARY_SAMPLE_SIZE, cancelSummaries, summariseQueue, type SummaryJob } from './batchRun';
import {
  screeningReadings,
  type ChainConfig,
  type ChainOutcome,
  type FunnelSummary,
} from './chain';
import { measuredWords, neededWords, projectionRows, queueOrders } from './funnelView';
import { NeedsChat } from './NeedsChat';
import { MAX_TEXT_LENGTH } from './persistence';
import { setLlmPrice, usePipeline } from './pipelineStore';
import type { StagePlan } from './plan';
import { usePipelineStyles } from './styles';
import { bookingTextOf } from './summaryPrompt';
import {
  measureSummaries,
  parseLlmPrices,
  projectSummaries,
  type LlmPriceText,
} from './summaryProjection';

export interface SummariseFewProps {
  chain: ChainConfig;
  plan: StagePlan;
  outcomes: readonly ChainOutcome[];
  summary: FunnelSummary;
  labels: readonly string[];
  announce: (message: string) => void;
}

/**
 * Writes the investigator summary for a few orders of the queue with the chat model, measures what one takes,
 * and projects the whole sample: summaries for the queue only against summaries for every order.
 */
export function SummariseFew({
  chain,
  plan,
  outcomes,
  summary,
  labels,
  announce,
}: SummariseFewProps): ReactElement {
  const styles = usePipelineStyles();
  const { client, info } = useSession();
  const { summaries, stored } = usePipeline();
  const task = plan.tasks[0]?.task ?? null;

  const jobs = useMemo<SummaryJob[]>(() => {
    if (!task) return [];
    return queueOrders(outcomes, SUMMARY_SAMPLE_SIZE).map((outcome) => ({
      id: outcome.id,
      bookingText: bookingTextOf(stateForRecord(task, outcome.record).state),
      readings: screeningReadings(chain, outcome.steps, labels),
    }));
  }, [task, outcomes, chain, labels]);

  if (info.mode === 'recorded') return <NeedsChat reason="recorded" />;
  if (!info.features.hybridLlm) return <NeedsChat reason="no_chat" />;

  const busy = summaries.status === 'running';
  const prices = parseLlmPrices(stored.prices);
  const measure = measureSummaries(summaries.samples);
  const projection = projectSummaries(
    measure,
    { needed: summary.queue.orders, orders: summary.resolved },
    prices,
  );

  async function run(): Promise<void> {
    announce(`Summarising ${plural(jobs.length, 'order')} from the queue.`);
    await summariseQueue({ client, jobs });
    announce('The summaries are ready.');
  }

  return (
    <div className={styles.stack}>
      <h3 className={styles.h3}>Investigator summaries</h3>
      <p className={styles.prose}>
        The chat model writes a case summary only for orders that reach the queue. Summarise a few
        to measure what one summary takes, then see what that means for this sample against
        summarising every order.
      </p>

      <div className={styles.fields}>
        <PriceField
          label="Input price, US dollars per million tokens"
          field="input"
          text={stored.prices}
        />
        <PriceField
          label="Output price, US dollars per million tokens"
          field="output"
          text={stored.prices}
        />
        <p className={mergeClasses(styles.small, styles.fieldWide)}>
          Optional. Enter the prices of your chat deployment to see US dollars. The lab has no
          built-in chat model prices, so without them the projection shows tokens and time only.
        </p>
      </div>

      <div className={styles.buttons}>
        <Button
          appearance="primary"
          icon={<PlayRegular />}
          disabled={busy || jobs.length === 0}
          onClick={() => void run()}
        >
          {jobs.length === 0
            ? 'Summarise a few orders from the queue'
            : `Summarise ${plural(jobs.length, 'order')} from the queue`}
        </Button>
        {busy && (
          <Button icon={<StopRegular />} onClick={cancelSummaries}>
            Cancel
          </Button>
        )}
      </div>
      {jobs.length === 0 && (
        <p className={styles.small}>No order reached the queue, so no summary is needed.</p>
      )}
      {busy && (
        <p className={styles.small} role="status">
          Summarised {formatInteger(summaries.samples.length)} of {formatInteger(summaries.total)}.
        </p>
      )}
      {summaries.error && (
        <ErrorNotice error={summaries.error} title="The chat model did not write a summary" />
      )}
      {summaries.status === 'finished' && summaries.samples.length === 0 && !summaries.error && (
        <p className={styles.small}>The summaries were cancelled before one finished.</p>
      )}

      {projection && (
        <div className={styles.stack}>
          <p className={styles.text}>
            <span className={styles.strong}>{neededWords(projection)}</span>{' '}
            {measuredWords(measure)}
          </p>
          <table className={styles.table}>
            <caption className={styles.caption}>
              Projected from {plural(projection.measuredOn, 'summary', 'summaries')} measured here,
              not from a price list
            </caption>
            <thead>
              <tr>
                <th scope="col" className={styles.th}>
                  <span className={styles.srOnly}>Measure</span>
                </th>
                <th scope="col" className={styles.th}>
                  Queue orders only
                </th>
                <th scope="col" className={styles.th}>
                  Every order
                </th>
                <th scope="col" className={styles.th}>
                  Saved
                </th>
              </tr>
            </thead>
            <tbody>
              {projectionRows(projection).map((row) => (
                <tr key={row.id}>
                  <th scope="row" className={mergeClasses(styles.th, styles.thNormal)}>
                    {row.label}
                  </th>
                  <td className={styles.td}>{row.queueOnly}</td>
                  <td className={styles.td}>{row.everyOrder}</td>
                  <td className={styles.td}>{row.saved}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {summaries.results.map((result) => (
        <details key={result.id} className={styles.details}>
          <summary className={styles.summary}>Summary for {result.id}</summary>
          <div className={styles.detailsBody}>
            <p className={styles.summaryText}>{result.text}</p>
          </div>
        </details>
      ))}
    </div>
  );
}

interface PriceFieldProps {
  label: string;
  field: keyof LlmPriceText;
  text: LlmPriceText;
}

function PriceField({ label, field, text }: PriceFieldProps): ReactElement {
  const value = text[field];
  const invalid = value.trim() !== '' && parsePrice(value) === null;
  return (
    <Field
      label={label}
      validationState={invalid ? 'error' : 'none'}
      validationMessage={invalid ? 'Enter the price as a number of US dollars.' : undefined}
    >
      <Input
        value={value}
        inputMode="decimal"
        maxLength={MAX_TEXT_LENGTH}
        onChange={(_, data) => setLlmPrice(field, data.value)}
      />
    </Field>
  );
}
