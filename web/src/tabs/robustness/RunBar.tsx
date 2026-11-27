import {
  Button,
  Field,
  Input,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  ProgressBar,
  useId,
} from '@fluentui/react-components';
import { PlayRegular, StopRegular } from '@fluentui/react-icons';
import { useMemo } from 'react';
import type { ReactElement } from 'react';
import type { Scenario } from '@shared/index';
import { connectionReason } from '../../eval/runStatus';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { usePricing } from '../../ui/usePricing';
import { PriceFields } from '../evaluate/PriceFields';
import { RECORDED_NOTICE, REPEAT_RECORDED_NOTICE, planLine } from './findings';
import { Disclosure } from './parts';
import { cancelRun, setBudget, startRun, useRobustness } from './robustnessStore';
import { describePlanProgress, estimatePlan, planConcurrency } from './runPlan';
import { readBudget } from './settings';
import { useRobustnessStyles } from './styles';
import { useTestRun } from './useTestRun';
import { TEST_INFO } from './variants';
import type { PlanResult, RobustnessPlan, RobustnessTestId } from './variants';

export interface RunBarProps {
  testId: RobustnessTestId;
  scenario: Scenario;
  /** What the current settings would run, or why they cannot run. */
  planResult: PlanResult<RobustnessPlan>;
  /** Tells whether a finished run still matches the settings. */
  signature: string;
}

/**
 * What the run will send and cost, an optional budget, and the one button that starts or stops it. In Recorded
 * mode it also says what a replay can and cannot show.
 */
export function RunBar({ testId, scenario, planResult, signature }: RunBarProps): ReactElement {
  const styles = useRobustnessStyles();
  const { client, info, setMode } = useSession();
  const { setNotice } = useShell();
  const { price } = usePricing();
  const robustness = useRobustness();
  const { entry, running, cancelling, blockedByOther } = useTestRun(scenario.id, testId);
  const planId = useId('robustness-plan');
  const reasonsId = useId('robustness-reasons');

  const budget = useMemo(() => readBudget(robustness.stored.budget), [robustness.stored.budget]);
  const plan = planResult.ok ? planResult.plan : null;
  const estimate = useMemo(
    () => (plan ? estimatePlan(plan, price, budget.budgetUsd) : null),
    [plan, price, budget.budgetUsd],
  );

  const recorded = info.mode === 'recorded';
  const needsLive = recorded && !TEST_INFO[testId].replayable;
  const reasons: string[] = [];
  if (!planResult.ok) reasons.push(planResult.reason);
  if (needsLive) reasons.push('This test needs Live mode.');
  if (budget.issue !== null) reasons.push(budget.issue);
  const connection = connectionReason(info.mode, info.connection.configured);
  if (connection !== null) reasons.push(connection);
  if (blockedByOther) reasons.push('Another test is running. Wait for it to finish or cancel it.');
  const ready = plan !== null && reasons.length === 0;

  const progress = running ? (entry?.progress ?? null) : null;

  function start(): void {
    if (!plan) return;
    void startRun({
      client,
      scenarioId: scenario.id,
      plan,
      signature,
      mode: info.mode,
      concurrency: planConcurrency(info.server.maxConcurrency),
      price,
      budgetUsd: budget.budgetUsd,
    });
  }

  async function switchToLive(): Promise<void> {
    const result = await setMode('live');
    if (!result.ok) setNotice(result.error);
  }

  let label = entry ? 'Run again' : 'Run';
  if (running) label = cancelling ? 'Cancelling…' : 'Cancel run';
  let describedBy: string | undefined;
  if (!running) describedBy = ready ? planId : reasonsId;

  return (
    <div className={styles.stack} role="group" aria-label="Run">
      {recorded && (
        <MessageBar intent="info" layout="multiline">
          <MessageBarBody>{needsLive ? REPEAT_RECORDED_NOTICE : RECORDED_NOTICE}</MessageBarBody>
          <MessageBarActions>
            <Button
              appearance="secondary"
              disabledFocusable={robustness.active !== null}
              onClick={() => void switchToLive()}
            >
              Switch to Live
            </Button>
          </MessageBarActions>
        </MessageBar>
      )}
      {!running && estimate !== null && (
        <>
          <p id={planId} className={styles.planLine}>
            {planLine(estimate, estimate.costUsd)}
          </p>
          {estimate.overBudget && (
            <p className={styles.note}>
              The estimate is above your budget, so the run is likely to stop before it has covered
              every request.
            </p>
          )}
        </>
      )}
      <div className={styles.budget}>
        <Field
          label="Budget cap in US dollars (optional)"
          hint={
            budget.issue === null
              ? (budget.note ?? 'Leave it blank for no cap. The cap covers all variants together.')
              : undefined
          }
          validationState={budget.issue === null ? 'none' : 'error'}
          validationMessage={budget.issue ?? undefined}
        >
          <Input
            value={robustness.stored.budget}
            inputMode="decimal"
            autoComplete="off"
            disabled={running}
            onChange={(_event, data) => setBudget(data.value)}
          />
        </Field>
      </div>
      <Disclosure summary="Price used for the estimate">
        <div className={styles.fields}>
          <PriceFields disabled={running} />
        </div>
      </Disclosure>
      {running && (
        <div className={styles.tight}>
          <ProgressBar
            value={progress?.done}
            max={Math.max(1, progress?.total ?? 1)}
            aria-label="Run progress"
          />
          <p className={styles.note}>{progress ? describePlanProgress(progress) : 'Starting…'}</p>
        </div>
      )}
      <div className={styles.controls}>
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
      {!running && !ready && reasons.length > 0 && (
        <div id={reasonsId} className={styles.tight}>
          <p className={styles.note}>Before you can run:</p>
          <ul className={styles.list}>
            {reasons.map((reason, index) => (
              <li key={`${index}:${reason}`}>{reason}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
