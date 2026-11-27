import { useLayoutEffect, type ReactElement } from 'react';
import type { BinaryPoint, BinaryTarget, SavedRun } from '@shared/index';
import type { Noun } from '../../eval/results/text';
import { useAnnounce } from './announce';
import { describeValue } from './fields';
import { bandsText, scopeDefaults } from './policyModel';
import { PolicyPanels } from './PolicyPanels';
import { enterPolicyScope, getPolicyStore, usePolicyStore } from './policyStore';
import type { PointCounts, ScoredRow } from './scored';
import { usePolicyStyles } from './styles';
import { useDatasetRate } from './useDatasetRate';

export interface WorkspaceProps {
  /** Identifies the run and question; the page remounts when it changes. */
  scope: string;
  run: SavedRun;
  target: BinaryTarget;
  scored: readonly ScoredRow[];
  points: readonly BinaryPoint[];
  counts: PointCounts;
  noun: Noun;
}

/**
 * Waits for the dataset's suggested fraud share, then starts the settings for this run and question: the
 * fraud share from the dataset and the cheapest bands for the data. Coming back to the same run keeps
 * whatever the person had set.
 */
export function Workspace({
  scope,
  run,
  target,
  scored,
  points,
  counts,
  noun,
}: WorkspaceProps): ReactElement {
  const styles = usePolicyStyles();
  const announce = useAnnounce();
  const store = usePolicyStore();
  const rate = useDatasetRate(run.task.datasetId);
  const { label } = run;
  const loading = rate.status === 'loading';
  const suggested = rate.status === 'ready' ? rate.rate : null;

  useLayoutEffect(() => {
    if (loading) return;
    const previous = getPolicyStore().scope;
    if (previous === scope) return;
    enterPolicyScope(scope, scopeDefaults(points, suggested));
    if (previous === null) return;
    const { values } = getPolicyStore();
    announce(
      `Now showing ${label}. Bands reset to the cheapest for this data: ${bandsText({ reviewFrom: values.reviewFrom, holdFrom: values.holdFrom })}. Fraud share set to ${describeValue('baseRate', values.baseRate)}.`,
    );
  }, [loading, scope, suggested, points, announce, label]);

  if (store.scope !== scope) {
    return (
      <p role="status" className={styles.note}>
        {loading ? 'Loading the fraud share this dataset suggests.' : 'Preparing this run.'}
      </p>
    );
  }
  return (
    <PolicyPanels
      run={run}
      target={target}
      scored={scored}
      points={points}
      counts={counts}
      noun={noun}
      suggestedRate={suggested}
      suggestionFailed={rate.status === 'failed'}
    />
  );
}
