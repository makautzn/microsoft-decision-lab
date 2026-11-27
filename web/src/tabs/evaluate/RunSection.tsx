import type { ReactElement } from 'react';
import { selectRunning, useEvalSelector } from '../../eval/evalStore';
import { useSession } from '../../shell/SessionContext';
import { LastRunNotice } from './LastRunNotice';
import { ProgressReadout } from './ProgressReadout';
import { RunControls } from './RunControls';
import { RunSettings } from './RunSettings';
import { Section } from './Section';
import { useEvaluateStyles } from './styles';

export interface RunSectionProps {
  announce: (message: string) => void;
  /** Takes the person to the results, where the run that was saved is selected. */
  onShowResults: () => void;
}

/** The last step before the results: how many records, how fast and at what cost, then the button, the progress and how the run ended. */
export function RunSection({ announce, onShowResults }: RunSectionProps): ReactElement {
  const shared = useEvaluateStyles();
  const { info } = useSession();
  const running = useEvalSelector(selectRunning);
  const hasDataset = useEvalSelector((state) => state.dataset !== null);

  return (
    <Section title="Run the evaluation">
      <p className={shared.prose}>
        The model answers the questions for each record, and each answer is compared with the label
        you chose above.
      </p>
      {info.mode === 'recorded' && (
        <p className={shared.prose}>
          Recorded mode replays answers from recordings, and a row without a recording fails.
        </p>
      )}
      {hasDataset && <RunSettings maxConcurrency={info.server.maxConcurrency} disabled={running} />}
      <RunControls announce={announce} />
      <ProgressReadout announce={announce} />
      <LastRunNotice announce={announce} onShowResults={onShowResults} />
    </Section>
  );
}
