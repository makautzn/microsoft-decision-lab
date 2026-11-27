import { useState } from 'react';
import {
  Button,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { DismissRegular } from '@fluentui/react-icons';
import { DECISION_MODEL_NAME, type LabMode } from '@shared/index';
import { ErrorNotice } from '../ui/ErrorNotice';
import { useSession } from './SessionContext';
import { useShell } from './ShellContext';
import { pickBanner } from './status';

const useStyles = makeStyles({
  stack: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    marginBottom: tokens.spacingVerticalL,
    flexShrink: 0,
  },
  command: { fontFamily: tokens.fontFamilyMonospace, overflowWrap: 'anywhere' },
});

/** Lab-wide status above the page: failed mode switches, a missing connection, and what Recorded mode can answer. */
export function Banners() {
  const styles = useStyles();
  const shell = useShell();
  const session = useSession();
  const [infoDismissed, setInfoDismissed] = useState(false);
  const { mode, connection, recording } = session.info;
  const kind = pickBanner({
    mode,
    configured: connection.configured,
    recordedCount: recording.recordedCount,
    sampleCount: recording.sampleCount,
    tab: shell.route.tab,
  });

  async function switchTo(next: LabMode) {
    const result = await session.setMode(next);
    if (!result.ok) shell.setNotice(result.error);
  }

  const showInfo = kind === 'recorded-info' && !infoDismissed;
  if (!shell.notice && kind !== 'connect' && kind !== 'no-recordings' && !showInfo) return null;

  return (
    <div className={styles.stack}>
      {shell.notice && <ErrorNotice error={shell.notice} onDismiss={() => shell.setNotice(null)} />}

      {kind === 'connect' && (
        <MessageBar intent="info" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>Live mode needs a connection</MessageBarTitle>
            Add the endpoint and deployment name of your {DECISION_MODEL_NAME} deployment, or switch
            to Recorded to use the lab offline.
          </MessageBarBody>
          <MessageBarActions>
            <Button onClick={shell.openConnection}>Connect</Button>
            <Button onClick={() => void switchTo('recorded')}>Use Recorded</Button>
          </MessageBarActions>
        </MessageBar>
      )}

      {kind === 'no-recordings' && (
        <MessageBar intent="warning" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>No recordings to replay</MessageBarTitle>
            Recorded mode answers only from saved calls, and none were found. Switch to Live and
            record some, or run <code className={styles.command}>npm run record</code> once, with a
            connection, to save the lab&apos;s own examples.
          </MessageBarBody>
          <MessageBarActions>
            <Button onClick={() => void switchTo('live')}>Switch to Live</Button>
          </MessageBarActions>
        </MessageBar>
      )}

      {showInfo && (
        <MessageBar intent="info" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>Recorded mode</MessageBarTitle>
            Answers are replayed from saved calls and nothing is sent to Azure. Only the exact
            requests that were recorded can be answered, so an edited question needs Live.
          </MessageBarBody>
          <MessageBarActions
            containerAction={
              <Button
                appearance="transparent"
                aria-label="Dismiss"
                icon={<DismissRegular />}
                onClick={() => setInfoDismissed(true)}
              />
            }
          >
            <Button onClick={() => void switchTo('live')}>Switch to Live</Button>
          </MessageBarActions>
        </MessageBar>
      )}
    </div>
  );
}
