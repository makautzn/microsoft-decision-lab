import { useEffect, useRef, type ReactElement } from 'react';
import { ProgressBar } from '@fluentui/react-components';
import { getEvalState, useEvalSelector } from '../../eval/evalStore';
import { describeProgress } from '../../eval/runEvaluation';
import { announceProgress } from '../../eval/runStatus';
import { useEvaluateStyles } from './styles';

export interface ProgressReadoutProps {
  announce: (message: string) => void;
}

/**
 * The bar and the counts of the run that is going. This is the only part of the page that re-renders at the pace
 * of the run. It is not a live region, which would be read out every tenth of a second: the same news reaches
 * people who cannot see the bar through `announce`, at the start and at each quarter.
 */
export function ProgressReadout({ announce }: ProgressReadoutProps): ReactElement | null {
  const shared = useEvaluateStyles();
  const active = useEvalSelector((state) => state.activeRun);
  const announced = useRef<number | null>(null);
  const done = active?.counts.done;

  useEffect(() => {
    const counts = getEvalState().activeRun?.counts;
    if (!counts) {
      announced.current = null;
      return;
    }
    const step = announceProgress(announced.current, counts);
    announced.current = step.quarter;
    if (step.text !== null) announce(step.text);
  }, [done, announce]);

  if (!active) return null;
  const { counts, cancelling } = active;
  return (
    <div className={shared.tight}>
      <ProgressBar value={counts.done} max={Math.max(1, counts.total)} aria-label="Run progress" />
      <p className={shared.prose}>{describeProgress(counts)}</p>
      {cancelling && (
        <p className={shared.note}>
          Cancelling. The requests already sent are finishing, and no new ones start.
        </p>
      )}
    </div>
  );
}
