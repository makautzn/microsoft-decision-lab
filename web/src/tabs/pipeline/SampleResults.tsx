import { useMemo, type ReactElement } from 'react';
import {
  Button,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
} from '@fluentui/react-components';
import { describeStop } from '../../eval/runEvaluation';
import { plural } from '../../format';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { usePricing } from '../../ui/usePricing';
import { clearBatch } from './batchRun';
import { enabledStages, replayChain, summarizeFunnel, type ChainConfig } from './chain';
import { Funnel } from './Funnel';
import { resetSettings, type BatchResult } from './pipelineStore';
import type { StagePlan } from './plan';
import { STAGE_DEFINITIONS } from './presets';
import { usePipelineStyles } from './styles';
import { SummariseFew } from './SummariseFew';

export interface SampleResultsProps {
  result: BatchResult;
  chain: ChainConfig;
  plan: StagePlan;
  labels: readonly string[];
  announce: (message: string) => void;
}

/**
 * What a finished run shows. The answers are saved once; the funnel is worked out from the chain as it is now,
 * so a changed threshold or stage order moves the numbers without another call.
 */
export function SampleResults({
  result,
  chain,
  plan,
  labels,
  announce,
}: SampleResultsProps): ReactElement {
  const styles = usePipelineStyles();
  const { price } = usePricing();
  const { setMode } = useSession();
  const { setNotice } = useShell();

  const results = useMemo(() => {
    const outcomes = replayChain(chain, result.rows, labels);
    const summary = summarizeFunnel(outcomes, labels, {
      stages: enabledStages(chain).map((stage) => stage.kind),
      price,
    });
    return { outcomes, summary };
  }, [result.rows, chain, labels, price]);

  const { counts, stop } = result;
  const answeredNothing = counts.answered === 0 && counts.total > 0;
  const modeName = result.mode === 'live' ? 'Live' : 'Recorded';
  const covered = results.summary.orders;

  async function switchToLive(): Promise<void> {
    const switched = await setMode('live');
    if (!switched.ok) setNotice(switched.error);
  }

  return (
    <div className={styles.stack}>
      <p className={styles.text}>
        Results of the run on {plural(result.planned, 'order')} in {modeName} mode.
        {answeredNothing
          ? ''
          : `${covered < result.planned ? ` The results cover ${covered} of them.` : ''} Change a threshold, switch a stage on or off or move a stage in the chain, and the numbers below follow without new calls.`}
      </p>
      <div className={styles.buttons}>
        <Button appearance="subtle" onClick={clearBatch}>
          Clear the results
        </Button>
      </div>

      {stop && (
        <MessageBar intent={stop.reason === 'cancelled' ? 'info' : 'warning'} layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>The run stopped early</MessageBarTitle>
            {describeStop(stop.reason, { budgetUsd: result.budgetUsd, code: stop.code })} Stages
            asked:{' '}
            {result.asked.length === 0
              ? 'none'
              : result.asked.map((kind) => STAGE_DEFINITIONS[kind].name).join(', ')}
            . An order that needed a stage that was not asked is shown as not resolved.
          </MessageBarBody>
        </MessageBar>
      )}

      {result.mode === 'recorded' && counts.recordingMisses > 0 && !answeredNothing && (
        <MessageBar intent="warning" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>Some requests have no recording</MessageBarTitle>
            {plural(counts.recordingMisses, 'request')} had no recording, so the orders behind them
            could not be followed through the chain. Switch to Live to ask Decision, or use the
            default settings, which are the sample that was recorded.
          </MessageBarBody>
          <MessageBarActions>
            <Button onClick={() => void switchToLive()}>Switch to Live</Button>
            <Button onClick={resetSettings}>Use the default settings</Button>
          </MessageBarActions>
        </MessageBar>
      )}

      {answeredNothing ? (
        result.firstError ? (
          <ErrorNotice error={result.firstError} title="No stage returned an answer" />
        ) : (
          <p className={styles.prose}>No order was answered, so there is no funnel to show.</p>
        )
      ) : (
        <>
          <Funnel
            chain={chain}
            outcomes={results.outcomes}
            summary={results.summary}
            labels={labels}
            replayed={result.mode === 'recorded'}
          />
          {chain.llmSummary && (
            <SummariseFew
              chain={chain}
              plan={plan}
              outcomes={results.outcomes}
              summary={results.summary}
              labels={labels}
              announce={announce}
            />
          )}
        </>
      )}
    </div>
  );
}
