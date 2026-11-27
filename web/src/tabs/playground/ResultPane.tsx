import { useId, useMemo, type ReactElement } from 'react';
import {
  Button,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  Spinner,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components';
import type { DecideSuccess } from '@shared/index';
import { plural } from '../../format';
import type { DraftCheck } from '../../questions/draft';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { CostPerCall } from '../../ui/CostEstimate';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { usePricing } from '../../ui/usePricing';
import { visuallyHidden } from '../../ui/visuallyHidden';
import { AnswerList } from '../../ui/viz/AnswerView';
import { RawJson } from '../../ui/viz/RawJson';
import { ResultMeta } from '../../ui/viz/ResultMeta';
import { findRun, type RunRecord } from './history';
import { HistoryList } from './HistoryList';
import {
  clearHistory,
  restoreRun,
  setThreshold,
  showRun,
  type PlaygroundState,
} from './playgroundStore';
import { isStaleAnswer } from './runStatus';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalXL, minWidth: 0 },
  hidden: visuallyHidden,
  result: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalL,
    minWidth: 0,
    transitionProperty: 'opacity',
    transitionDuration: '80ms',
  },
  // Dimmed only when a run takes longer than a moment, so quick runs do not flicker.
  busy: {
    opacity: 0.7,
    transitionDuration: '150ms',
    transitionDelay: '250ms',
  },
  empty: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: tokens.spacingVerticalS,
    minWidth: 0,
  },
  emptyTitle: {
    margin: 0,
    fontSize: tokens.fontSizeBase400,
    lineHeight: tokens.lineHeightBase400,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  text: {
    margin: 0,
    maxWidth: '68ch',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
  section: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalS, minWidth: 0 },
  heading: {
    margin: 0,
    fontSize: tokens.fontSizeBase400,
    lineHeight: tokens.lineHeightBase400,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  list: {
    margin: 0,
    paddingLeft: tokens.spacingHorizontalXL,
    maxWidth: '68ch',
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXS,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
});

export interface ResultPaneProps {
  state: PlaygroundState;
  check: DraftCheck;
  /** Runs the current draft. Undefined while the draft cannot be run, which hides the buttons that would call it. */
  onRun: (() => void) | undefined;
}

/** The Answer tab: the latest result, the notes that go with it, and the runs before it. */
export function ResultPane({ state, check, onRun }: ResultPaneProps): ReactElement {
  const styles = useStyles();
  const noticeId = useId();
  const { info } = useSession();
  const { openConnection } = useShell();
  const { history, shownRunId, running, thresholds, loaded } = state;
  const record = findRun(history, shownRunId);
  const stale = useMemo(
    () => record !== null && isStaleAnswer(record.request, check.request),
    [record, check.request],
  );

  let body: ReactElement;
  if (record === null) {
    body = running ? (
      <Spinner size="small" label="Asking the model…" labelPosition="after" />
    ) : (
      <EmptyState
        mode={info.mode}
        configured={info.connection.configured}
        onConnect={openConnection}
      />
    );
  } else {
    body = (
      <div className={mergeClasses(styles.result, running && styles.busy)} aria-busy={running}>
        {stale && (
          <MessageBar intent="info" layout="multiline">
            <MessageBarBody>
              This result is for the request as it was when you ran it. You have changed it since.
            </MessageBarBody>
            {onRun && (
              <MessageBarActions>
                <Button size="small" onClick={onRun}>
                  Run again
                </Button>
              </MessageBarActions>
            )}
          </MessageBar>
        )}
        {record.outcome.ok ? (
          <Success record={record} response={record.outcome.response} thresholds={thresholds} />
        ) : (
          <ErrorNotice error={record.outcome.error} onRetry={onRun} />
        )}
      </div>
    );
  }

  return (
    <div className={styles.root}>
      <h2 className={styles.hidden}>Answer</h2>
      {body}
      {loaded !== null && loaded.whatToNotice.length > 0 && (
        <section className={styles.section} aria-labelledby={noticeId}>
          <h3 id={noticeId} className={styles.heading}>
            What to notice
          </h3>
          <ul className={styles.list}>
            {loaded.whatToNotice.map((text, index) => (
              <li key={index}>{text}</li>
            ))}
          </ul>
        </section>
      )}
      {history.length >= 2 && (
        <HistoryList
          history={history}
          shownRunId={shownRunId}
          onView={showRun}
          onRestore={restoreRun}
          onClear={clearHistory}
        />
      )}
    </div>
  );
}

interface EmptyStateProps {
  mode: 'live' | 'recorded';
  configured: boolean;
  onConnect: () => void;
}

function EmptyState({ mode, configured, onConnect }: EmptyStateProps): ReactElement {
  const styles = useStyles();
  let text: string;
  if (mode === 'recorded') {
    text =
      'Press Run to replay a saved answer. Recorded mode answers requests that were recorded earlier, so a request you have changed may not have one.';
  } else if (configured) {
    text =
      'Press Run to send this request to your deployment. The answer appears here, with the raw response underneath.';
  } else {
    text =
      'Connect your deployment to run this live, or switch to Recorded mode to replay saved answers.';
  }

  return (
    <div className={styles.empty}>
      <p className={styles.emptyTitle}>No answer yet</p>
      <p className={styles.text}>{text}</p>
      {mode === 'live' && !configured && <Button onClick={onConnect}>Connect a deployment</Button>}
    </div>
  );
}

interface SuccessProps {
  record: RunRecord;
  response: DecideSuccess;
  thresholds: Record<string, number>;
}

function Success({ record, response, thresholds }: SuccessProps): ReactElement {
  const styles = useStyles();
  const { price } = usePricing();
  const names = useMemo(() => Object.keys(record.request.questions), [record.request]);

  return (
    <>
      <AnswerList
        answers={response.result.answers}
        questions={record.request.questions}
        order={names}
        thresholds={thresholds}
        onThresholdChange={setThreshold}
      />
      <ResultMeta response={response} />
      <CostPerCall usage={response.result.usage} price={price} />
      {response.warnings.length > 0 && (
        <MessageBar intent="warning" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>
              {plural(response.warnings.length, 'note')} about this run
            </MessageBarTitle>
            <ul className={styles.list}>
              {response.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          </MessageBarBody>
        </MessageBar>
      )}
      <RawJson value={response.raw} noun="response" />
    </>
  );
}
