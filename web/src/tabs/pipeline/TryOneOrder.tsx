import { useEffect, useMemo, type ReactElement } from 'react';
import { Button, Field, Select, Skeleton, SkeletonItem } from '@fluentui/react-components';
import { PlayRegular, StopRegular } from '@fluentui/react-icons';
import { formatMs } from '../../format';
import { useSession } from '../../shell/SessionContext';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { chainSignature, enabledStages, type ChainConfig } from './chain';
import { NeedsChat } from './NeedsChat';
import { nextOrderId, orderChoices, pickOrder, type OrderState } from './orders';
import { loadPipelineDataset, selectOrder, usePipeline } from './pipelineStore';
import type { StagePlan } from './plan';
import type { PipelinePreset } from './presets';
import { outcomeSentence } from './runView';
import { SingleRunView } from './SingleRunView';
import { cancelSingle, runSingle } from './singleRun';
import { bookingTextOf } from './summaryPrompt';
import { usePipelineStyles } from './styles';

export interface TryOneOrderProps {
  preset: PipelinePreset;
  chain: ChainConfig;
  plan: StagePlan;
  levelLabels: readonly string[];
  /** The booking of the example order in the scenario catalog. */
  exampleState: OrderState | null;
  announce: (message: string) => void;
}

/** Runs the real chain on one order: each enabled stage is a Decision call, and the first stage that settles ends the walk. */
export function TryOneOrder({
  preset,
  chain,
  plan,
  levelLabels,
  exampleState,
  announce,
}: TryOneOrderProps): ReactElement {
  const styles = usePipelineStyles();
  const { client, info } = useSession();
  const mode = info.mode;
  const chatModel = info.features.hybridLlm;
  const { dataset, orderId, single, history } = usePipeline();

  useEffect(() => {
    void loadPipelineDataset(client, preset.datasetId);
  }, [client, preset.datasetId, mode]);

  const task = plan.tasks[0]?.task ?? null;
  const records = dataset.status === 'ready' ? dataset.dataset.records : null;
  const choices = useMemo(
    () => (task ? orderChoices({ task, records: records ?? [], mode, exampleState }) : []),
    [task, records, mode, exampleState],
  );
  const current = pickOrder(choices, orderId);
  const signature = chainSignature(chain);
  const stagesOn = enabledStages(chain).length;
  const busy = single?.status === 'running';
  const blocked = plan.problems.length > 0 || plan.tasks.length === 0;
  const summaryReady = mode === 'live' && chatModel;
  const bookingText = current ? bookingTextOf(current.state) : '';

  async function run(): Promise<void> {
    if (!current) return;
    announce(`Running the chain on order ${current.id}.`);
    const finished = await runSingle({
      client,
      mode,
      chatModel,
      preset,
      plan,
      chain,
      labels: levelLabels,
      order: current,
    });
    if (finished)
      announce(`Order ${finished.orderId}. ${outcomeSentence(finished) ?? 'The run ended.'}`);
  }

  if (blocked) {
    return (
      <p className={styles.small}>
        Running the chain needs every stage question. Fix the problems listed above first.
      </p>
    );
  }

  return (
    <div className={styles.stack}>
      <p className={styles.prose}>
        Pick a booking and run the chain on it. Each stage asks Decision one question about the
        order, in the order shown, and the chain stops asking at the first stage that settles it.
      </p>

      <div className={styles.fields}>
        <Field
          label="Order"
          hint={
            mode === 'recorded'
              ? 'Recorded mode offers the example order and the orders of the default sample. Switch to Live to pick any order.'
              : 'The example order comes first. The rest come from the logistics orders dataset.'
          }
          className={styles.fieldWide}
        >
          <Select
            value={current?.id ?? ''}
            disabled={busy || choices.length === 0}
            onChange={(_, data) => selectOrder(data.value)}
          >
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.example ? `${choice.id} (the example order)` : choice.id}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {dataset.status === 'loading' && (
        <Skeleton animation="pulse" aria-label="Loading the orders of the dataset">
          <SkeletonItem size={16} />
        </Skeleton>
      )}
      {dataset.status === 'failed' && (
        <ErrorNotice
          error={dataset.error}
          title="The orders of the dataset did not load"
          onRetry={() => void loadPipelineDataset(client, preset.datasetId)}
        />
      )}

      {bookingText !== '' && (
        <details className={styles.details}>
          <summary className={styles.summary}>Booking text of {current?.id}</summary>
          <div className={styles.detailsBody}>
            <p className={styles.summaryText}>{bookingText}</p>
          </div>
        </details>
      )}

      <div className={styles.buttons}>
        <Button
          appearance="primary"
          icon={<PlayRegular />}
          disabled={busy || current === null || stagesOn === 0}
          onClick={() => void run()}
        >
          Run chain on this order
        </Button>
        <Button
          disabled={busy || choices.length < 2}
          onClick={() => selectOrder(nextOrderId(choices, current?.id ?? null))}
        >
          Next order
        </Button>
        {busy && (
          <Button icon={<StopRegular />} onClick={cancelSingle}>
            Cancel
          </Button>
        )}
      </div>
      {stagesOn === 0 && (
        <p className={styles.small}>Switch on at least one stage in the chain to run it.</p>
      )}

      {chain.llmSummary && !summaryReady && single?.summary.status !== 'unavailable' && (
        <NeedsChat reason={mode === 'recorded' ? 'recorded' : 'no_chat'} />
      )}

      {single ? (
        <SingleRunView
          key={single.id}
          run={single}
          plan={plan}
          levelLabels={levelLabels}
          currentSignature={signature}
        />
      ) : (
        <p className={styles.small}>
          No order has been run yet. The stages, their readings and the time each took appear here.
        </p>
      )}

      {history.length > 0 && (
        <div className={styles.stack}>
          <h3 className={styles.h3}>
            Last {history.length === 1 ? 'run' : `${history.length} runs`}
          </h3>
          <ul className={styles.history}>
            {history.map((entry) => (
              <li key={entry.id} className={styles.historyItem}>
                <span className={styles.strong}>
                  {entry.orderId}
                  {entry.signature === signature ? '' : ' (earlier chain)'}
                </span>
                <span className={styles.small}>
                  {entry.path}
                  {entry.totalMs === null ? '' : `, ${formatMs(entry.totalMs)} in Decision`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
