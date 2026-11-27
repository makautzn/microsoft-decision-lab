import { useEffect, useRef, type ReactElement } from 'react';
import {
  Button,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
} from '@fluentui/react-components';
import { labError } from '@shared/index';
import { setEvalError, useEvalSelector } from '../../eval/evalStore';
import { describeFinish, finishIntent } from '../../eval/runStatus';
import { plural } from '../../format';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { useEvaluateStyles } from './styles';

export interface LastRunNoticeProps {
  announce: (message: string) => void;
  /** Takes the person to the results, where the run that was saved is selected. */
  onShowResults: () => void;
}

/** How the latest run ended, and what went wrong if it did. Gone when a new run starts or another dataset replaces the form. */
export function LastRunNotice({
  announce,
  onShowResults,
}: LastRunNoticeProps): ReactElement | null {
  const shared = useEvaluateStyles();
  const lastRun = useEvalSelector((state) => state.lastRun);
  const error = useEvalSelector((state) => state.error);
  // A run that ended while the tab was away is already on screen when it comes back, so it is not announced again.
  const announced = useRef(lastRun);

  useEffect(() => {
    if (lastRun !== null && lastRun !== announced.current) announce(describeFinish(lastRun));
    announced.current = lastRun;
  }, [lastRun, announce]);

  if (lastRun === null && error === null) return null;
  const misses = lastRun?.counts.recordingMisses ?? 0;
  const notSent = lastRun?.counts.notSent ?? 0;

  return (
    <div className={shared.stack}>
      {lastRun && (
        <MessageBar intent={finishIntent(lastRun)} layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>{lastRun.label}</MessageBarTitle>
            {describeFinish(lastRun)}
          </MessageBarBody>
          {lastRun.runId !== null && (
            <MessageBarActions>
              <Button onClick={onShowResults}>Show results</Button>
            </MessageBarActions>
          )}
        </MessageBar>
      )}
      {lastRun?.runId != null && misses > 0 && (
        <ErrorNotice
          title="Some rows had no recording"
          error={labError(
            'recording_miss',
            `${plural(misses, 'row')} had no recording to replay, so ${misses === 1 ? 'it is' : 'they are'} marked as failed in the results.`,
            { hint: 'Switch to Live mode to run them against the model.' },
          )}
        />
      )}
      {notSent > 0 && (
        <p className={shared.note}>
          {plural(notSent, 'row')} {notSent === 1 ? 'was' : 'were'} not sent because a record lacks
          a field that the state uses. {notSent === 1 ? 'It is' : 'They are'} marked as failed in
          the results.
        </p>
      )}
      {error && (
        <ErrorNotice
          error={error}
          onDismiss={() => {
            setEvalError(null);
          }}
        />
      )}
    </div>
  );
}
