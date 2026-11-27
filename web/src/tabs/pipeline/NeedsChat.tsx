import type { ReactElement } from 'react';
import { Button } from '@fluentui/react-components';
import { formatHash } from '../../nav';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import type { SummaryUnavailable } from './pipelineStore';
import { usePipelineStyles } from './styles';

/** The investigator summary needs a chat model. Without one this is a setup step, not an error. */
export function NeedsChat({ reason }: { reason: SummaryUnavailable }): ReactElement {
  const styles = usePipelineStyles();
  const { navigate, setNotice } = useShell();
  const session = useSession();

  async function switchToLive(): Promise<void> {
    const result = await session.setMode('live');
    if (!result.ok) setNotice(result.error);
  }

  return (
    <div className={styles.setup}>
      <h3 className={styles.h3}>Needs a chat deployment</h3>
      {reason === 'recorded' ? (
        <p className={styles.small}>
          The investigator summary calls a chat model, and Recorded mode has none. Switch to Live,
          with a chat deployment set up, to write summaries. The Decision stages above still run
          from the recording.
        </p>
      ) : (
        <p className={styles.small}>
          The investigator summary calls a chat model, and this connection has no chat deployment
          yet. The Decision stages above do not need one.
        </p>
      )}
      <div className={styles.buttons}>
        {reason === 'recorded' && (
          <Button onClick={() => void switchToLive()}>Switch to Live</Button>
        )}
        <Button
          as="a"
          appearance={reason === 'recorded' ? 'secondary' : 'primary'}
          href={formatHash('hybrid')}
          onClick={(event) => {
            event.preventDefault();
            navigate('hybrid');
          }}
        >
          Set up a chat deployment in the Hybrid tab
        </Button>
      </div>
    </div>
  );
}
