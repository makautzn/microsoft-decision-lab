import { useId, type ReactElement } from 'react';
import { Button, MessageBar, MessageBarBody, makeStyles, tokens } from '@fluentui/react-components';
import { PlayRegular, StopRegular } from '@fluentui/react-icons';
import {
  cancelRun,
  selectEstimate,
  selectReadiness,
  selectRunning,
  selectTaskIssues,
  startRun,
  useEvalSelector,
} from '../../eval/evalStore';
import { connectionReason, describeEstimate } from '../../eval/runStatus';
import { plural } from '../../format';
import { IssueList } from '../../questions/IssueList';
import { useSession } from '../../shell/SessionContext';
import { usePricing } from '../../ui/usePricing';
import { partitionTaskIssues } from './issues';
import { useEvaluateStyles } from './styles';

const useStyles = makeStyles({
  reasons: {
    margin: 0,
    paddingInlineStart: tokens.spacingHorizontalXL,
    maxWidth: '68ch',
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    overflowWrap: 'anywhere',
  },
});

export interface RunControlsProps {
  announce: (message: string) => void;
}

/** What the run will cover and cost, the button that starts it or cancels it, and what is still missing before it can start. */
export function RunControls({ announce }: RunControlsProps): ReactElement {
  const shared = useEvaluateStyles();
  const styles = useStyles();
  const { client, info } = useSession();
  const { price } = usePricing();
  const { maxConcurrency } = info.server;
  const estimateId = useId();
  const reasonsId = useId();
  const running = useEvalSelector(selectRunning);
  const cancelling = useEvalSelector((state) => state.activeRun?.cancelling ?? false);
  const recordCount = useEvalSelector((state) => state.dataset?.records.length ?? 0);
  const estimate = useEvalSelector((state) => selectEstimate(state, price, maxConcurrency));
  const readiness = useEvalSelector((state) => selectReadiness(state, price, maxConcurrency));
  const taskIssues = useEvalSelector(selectTaskIssues);

  // The connection is the lab's to know, not the form's, so its reason is added here.
  const connection = connectionReason(info.mode, info.connection.configured);
  const reasons = connection === null ? readiness.reasons : [...readiness.reasons, connection];
  const ready = reasons.length === 0;
  const showEstimate = estimate !== null && estimate.requests > 0;
  // Errors are already in the reasons. What is left is worth reading but does not stop a run.
  const notes = partitionTaskIssues(taskIssues).other.filter((issue) => issue.severity !== 'error');

  let describedBy: string | undefined;
  if (!running && !ready) describedBy = reasonsId;
  else if (!running && showEstimate) describedBy = estimateId;

  function start(): void {
    void startRun({ client, mode: info.mode, price, maxConcurrency }).then((result) => {
      if (!result.started) announce(result.reason);
    });
  }

  let label = 'Run';
  if (running) label = cancelling ? 'Cancelling…' : 'Cancel run';
  else if (estimate !== null && estimate.rows > 0)
    label = `Run on ${plural(estimate.rows, 'record')}`;

  return (
    <div className={shared.stack}>
      {showEstimate && (
        <p id={estimateId} className={shared.prose}>
          {describeEstimate(estimate, recordCount, price)}
        </p>
      )}
      {estimate !== null && estimate.warnings.length > 0 && (
        <MessageBar intent="warning" layout="multiline">
          <MessageBarBody>
            {estimate.warnings.map((warning, index) => (
              <div key={`${index}:${warning}`}>{warning}</div>
            ))}
          </MessageBarBody>
        </MessageBar>
      )}
      <IssueList issues={notes} />
      <div className={shared.controls}>
        <Button
          appearance={running ? 'secondary' : 'primary'}
          icon={running ? <StopRegular /> : <PlayRegular />}
          disabledFocusable={running ? cancelling : !ready}
          aria-describedby={describedBy}
          onClick={running ? cancelRun : start}
        >
          {label}
        </Button>
      </div>
      {!running && !ready && (
        <div id={reasonsId} className={shared.tight}>
          <p className={shared.note}>Before you can run:</p>
          <ul className={styles.reasons}>
            {reasons.map((reason, index) => (
              <li key={`${index}:${reason}`}>{reason}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
