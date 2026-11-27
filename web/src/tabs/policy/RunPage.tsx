import { useMemo, type ReactElement } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';
import type { SavedRun } from '@shared/index';
import { entityNoun } from '../../eval/results/text';
import { runScope, targetChoice, usePolicyStore } from './policyStore';
import { binaryTargetsOf, countPoints, scoredRows } from './scored';
import { SourceBar } from './SourceBar';
import { Workspace } from './Workspace';

const useStyles = makeStyles({
  page: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXL,
    minWidth: 0,
  },
});

export interface RunPageProps {
  run: SavedRun;
  runs: readonly SavedRun[];
}

/** The picked run: its source bar, and, when it has a yes or no question with both classes, the decision workspace. */
export function RunPage({ run, runs }: RunPageProps): ReactElement {
  const styles = useStyles();
  const store = usePolicyStore();
  const { id, task, rows } = run;
  const targets = useMemo(() => binaryTargetsOf(task), [task]);
  const targetIndex = targetChoice(store, id, targets.length);
  const target = targets[targetIndex] ?? null;
  const noun = useMemo(() => entityNoun(task.datasetId), [task.datasetId]);
  const scored = useMemo(
    () => (target ? scoredRows(target, task, rows) : []),
    [target, task, rows],
  );
  const points = useMemo(() => scored.map((entry) => entry.point), [scored]);
  const counts = useMemo(() => countPoints(points), [points]);
  const scope = runScope(id, targetIndex);

  return (
    <div className={styles.page}>
      <SourceBar
        runs={runs}
        run={run}
        targets={targets}
        targetIndex={targetIndex}
        counts={target ? counts : null}
        noun={noun}
      />
      {target && counts.status === 'ready' && (
        <Workspace
          key={scope}
          scope={scope}
          run={run}
          target={target}
          scored={scored}
          points={points}
          counts={counts}
          noun={noun}
        />
      )}
    </div>
  );
}
