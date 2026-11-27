import { useMemo, useState, type CSSProperties, type ReactElement } from 'react';
import {
  Badge,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  mergeClasses,
} from '@fluentui/react-components';
import type { Question } from '@shared/index';
import { formatInteger, formatMs, plural } from '../../format';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { AnswerView } from '../../ui/viz/AnswerView';
import { Timeline } from '../../ui/viz/Timeline';
import { describeRule, signalWords, type StageConfig } from './chain';
import { NeedsChat } from './NeedsChat';
import type { SingleRun, StageRun, SummaryState } from './pipelineStore';
import type { StagePlan } from './plan';
import { STAGE_DEFINITIONS } from './presets';
import { questionWording } from './questionView';
import { notAskedNote, outcomeSentence, runSegments } from './runView';
import { STAGE_STAGGER_MS, usePipelineStyles } from './styles';

export interface SingleRunViewProps {
  run: SingleRun;
  plan: StagePlan;
  levelLabels: readonly string[];
  /** The signature of the chain as it is now; a run keeps the chain it started with. */
  currentSignature: string;
}

/** One order's run: the outcome, the measured time of each stage, and a row per stage with its reading. */
interface RunRow {
  config: StageConfig;
  /** The stage's place in the whole chain, counting stages that are switched off. */
  number: number;
  state: 'asked' | 'asking' | 'skipped';
  stage: StageRun | null;
}

/** The rows the run shows now: the stages asked, the one being asked, and, once the run is over, the ones never reached. */
function runRows(run: SingleRun): RunRow[] {
  const rows: RunRow[] = [];
  run.chain.stages.forEach((config, index) => {
    if (!config.enabled) return;
    const stage = run.asked.find((entry) => entry.kind === config.kind) ?? null;
    if (stage) rows.push({ config, number: index + 1, state: 'asked', stage });
    else if (run.status !== 'running')
      rows.push({ config, number: index + 1, state: 'skipped', stage: null });
    else if (run.asking === config.kind)
      rows.push({ config, number: index + 1, state: 'asking', stage: null });
  });
  return rows;
}

export function SingleRunView({
  run,
  plan,
  levelLabels,
  currentSignature,
}: SingleRunViewProps): ReactElement {
  const styles = usePipelineStyles();
  const rows = runRows(run);
  // Rows on screen when the view opens arrive one after another; rows a live run adds arrive as their stage finishes.
  const [openingRows] = useState(rows.length);
  const segments = useMemo(() => runSegments(run), [run]);
  const sentence = outcomeSentence(run);
  const chainMs = run.outcome?.chainMs ?? null;
  const calls = run.asked.length;

  return (
    <div className={styles.stack}>
      <h3 className={styles.h3}>Order {run.orderId}</h3>
      {run.status === 'running' && (
        <p className={styles.small} role="status">
          {run.asking
            ? `Asking ${STAGE_DEFINITIONS[run.asking].name}.`
            : 'Writing the case summary with the chat model.'}
        </p>
      )}
      {sentence !== null && (
        <div className={styles.stack}>
          <div className={styles.outcome}>
            <OutcomeBadge run={run} />
            <span>{sentence}</span>
          </div>
          {calls > 0 && (
            <p className={styles.small}>
              {run.mode === 'recorded'
                ? `${plural(calls, 'recorded answer')} read`
                : `${plural(calls, 'Decision call')} asked`}
              {chainMs === null ? '' : `, ${formatMs(chainMs)} in total`}
              {run.mode === 'recorded' ? '. The times come from the recording.' : '.'}
            </p>
          )}
        </div>
      )}
      {run.signature !== currentSignature && (
        <MessageBar intent="info" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>The chain has changed since this run</MessageBarTitle>
            Run the order again to see the chain as it is now.
          </MessageBarBody>
        </MessageBar>
      )}
      {segments.length > 0 && (
        <Timeline title={`Time per stage for order ${run.orderId}`} segments={segments} />
      )}
      <ol className={styles.runList} aria-label={`Stages for order ${run.orderId}`}>
        {rows.map((row, rank) => {
          const name = STAGE_DEFINITIONS[row.config.kind].name;
          const delay: CSSProperties = {
            animationDelay: `${rank < openingRows ? rank * STAGE_STAGGER_MS : 0}ms`,
          };
          if (row.stage) {
            return (
              <li key={row.config.kind} className={styles.runRow} style={delay}>
                <AskedRow
                  number={row.number}
                  config={row.config}
                  stage={row.stage}
                  question={
                    plan.tasks.find((entry) => entry.stage === row.config.kind)?.task.questions[
                      STAGE_DEFINITIONS[row.config.kind].question
                    ]
                  }
                  levelLabels={levelLabels}
                />
              </li>
            );
          }
          if (row.state === 'asking') {
            return (
              <li key={row.config.kind} className={styles.runRow} style={delay}>
                <div className={styles.runHead}>
                  <span className={styles.stageName}>
                    {row.number}. {name}
                  </span>
                  <Badge appearance="outline" color="informative">
                    Asking now
                  </Badge>
                </div>
                <p className={styles.small}>Waiting for the answer.</p>
              </li>
            );
          }
          return (
            <li
              key={row.config.kind}
              className={mergeClasses(styles.runRow, styles.runRowSkipped)}
              style={delay}
            >
              <div className={styles.runHead}>
                <span className={styles.stageName}>
                  {row.number}. {name}
                </span>
                <Badge appearance="outline" color="subtle">
                  {run.status === 'cancelled' ? 'No answer' : 'Not asked'}
                </Badge>
              </div>
              <p className={styles.small}>{notAskedNote(run, row.config.kind)}</p>
            </li>
          );
        })}
      </ol>
      <SummaryBlock summary={run.summary} />
    </div>
  );
}

function OutcomeBadge({ run }: { run: SingleRun }): ReactElement | null {
  if (run.status === 'cancelled') {
    return (
      <Badge appearance="tint" color="subtle" aria-hidden="true">
        Cancelled
      </Badge>
    );
  }
  switch (run.outcome?.status) {
    case 'settled':
      return (
        <Badge appearance="tint" color="success" aria-hidden="true">
          {run.outcome.outcome ?? 'Settled'}
        </Badge>
      );
    case 'queue':
      return (
        <Badge appearance="tint" color="warning" aria-hidden="true">
          Investigator queue
        </Badge>
      );
    case 'unresolved':
      return (
        <Badge appearance="tint" color="danger" aria-hidden="true">
          Not resolved
        </Badge>
      );
    default:
      return null;
  }
}

interface AskedRowProps {
  number: number;
  config: StageConfig;
  stage: StageRun;
  question: Question | undefined;
  levelLabels: readonly string[];
}

function AskedRow({ number, config, stage, question, levelLabels }: AskedRowProps): ReactElement {
  const styles = usePipelineStyles();
  const definition = STAGE_DEFINITIONS[config.kind];
  const wording = questionWording(question);
  return (
    <>
      <div className={styles.runHead}>
        <span className={styles.stageName}>
          {number}. {definition.name}
        </span>
        <VerdictBadge stage={stage} />
        {stage.source === 'recorded' && (
          <Badge appearance="outline" color="subtle" size="small">
            Recorded
          </Badge>
        )}
        <span className={styles.runTime}>
          {stage.latencyMs === null ? 'time not measured' : formatMs(stage.latencyMs)}
        </span>
      </div>
      {wording !== '' && <p className={styles.small}>Question: {wording}</p>}
      {stage.error ? (
        <ErrorNotice error={stage.error} title={`${definition.name} did not return an answer`} />
      ) : (
        <>
          <p className={styles.text}>
            Reading:{' '}
            <span className={styles.strong}>
              {signalWords(config.kind, stage.signal, config.rule, levelLabels)}
            </span>
          </p>
          <p className={styles.small}>{describeRule(config.kind, config.rule)}</p>
        </>
      )}
      {stage.answer && question && (
        <AnswerView name={definition.question} answer={stage.answer} question={question} />
      )}
    </>
  );
}

function VerdictBadge({ stage }: { stage: StageRun }): ReactElement {
  if (stage.verdict === 'settled') {
    return (
      <Badge appearance="tint" color="success">
        Settled: {stage.outcome ?? 'Released'}
      </Badge>
    );
  }
  if (stage.verdict === 'unresolved') {
    return (
      <Badge appearance="tint" color="danger">
        No usable answer
      </Badge>
    );
  }
  return (
    <Badge appearance="tint" color="informative">
      Passed on
    </Badge>
  );
}

function SummaryBlock({ summary }: { summary: SummaryState }): ReactElement | null {
  const styles = usePipelineStyles();
  switch (summary.status) {
    case 'off':
      return null;
    case 'not_needed':
      return (
        <p className={styles.small}>
          No investigator summary was written: the order did not reach the queue.
        </p>
      );
    case 'unavailable':
      return <NeedsChat reason={summary.reason} />;
    case 'running':
      return (
        <p className={styles.small} role="status">
          Writing the case summary with the chat model.
        </p>
      );
    case 'cancelled':
      return <p className={styles.small}>The summary was cancelled.</p>;
    case 'failed':
      return <ErrorNotice error={summary.error} title="The chat model did not write the summary" />;
    case 'done':
      return (
        <div className={styles.stack}>
          <h3 className={styles.h3}>Investigator summary</h3>
          <p className={styles.summaryText}>{summary.text}</p>
          <p className={styles.small}>
            Written by {summary.model || 'the chat model'}
            {summary.ms === null ? '' : ` in ${formatMs(summary.ms)}`}
            {summary.usage
              ? `, ${plural(summary.usage.totalTokens, 'token')} (${formatInteger(summary.usage.inputTokens)} in, ${formatInteger(summary.usage.outputTokens)} out)`
              : ''}
            . The model sees only the booking text and the screening readings. Check it against the
            booking before relying on it.
          </p>
        </div>
      );
  }
}
