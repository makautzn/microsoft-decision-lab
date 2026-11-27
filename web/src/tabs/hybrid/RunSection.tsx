import { useEffect, useId, useMemo, useRef, type ReactElement } from 'react';
import {
  Button,
  Field,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  ProgressBar,
  Select,
} from '@fluentui/react-components';
import { PlayRegular, StopRegular } from '@fluentui/react-icons';
import type { LabMode } from '@shared/index';
import { describeProgress } from '../../eval/runEvaluation';
import { announceProgress } from '../../eval/runStatus';
import { useRunStore } from '../../eval/runStore';
import { formatUsd } from '../../format';
import { useSession } from '../../shell/SessionContext';
import { usePricing } from '../../ui/usePricing';
import {
  announceFinish,
  choiceFromValue,
  describeStep,
  planRun,
  resolveSource,
  resolvedValue,
  sourceOptions,
  STEP_NAMES,
  type AskAvailability,
  type ResolvedSource,
  type StepId,
} from './hybridPlan';
import {
  cancelHybridRun,
  chooseSource,
  getHybridRunState,
  startHybridRun,
  useHybridRun,
} from './hybridRun';
import { runOptions, type RunOption } from './runChoice';
import { Section } from './Section';
import { useHybridStyles } from './styles';
import { chatRunBlocker, readInputs } from './typedInputs';
import { useHybridSettings } from './useHybridSettings';
import type { HybridSource } from './useHybridSource';

interface SourceSelectProps {
  step: StepId;
  label: string;
  hint: string;
  mode: LabMode;
  ask: AskAvailability;
  options: readonly RunOption[];
  resolved: ResolvedSource;
  disabled: boolean;
}

/** Where one side's answers come from: asking the model, or a saved run that has every order. */
function SourceSelect({
  step,
  label,
  hint,
  mode,
  ask,
  options,
  resolved,
  disabled,
}: SourceSelectProps): ReactElement {
  const entries = sourceOptions(step, mode, ask, options);
  return (
    <Field label={label} hint={hint}>
      <Select
        disabled={disabled}
        value={resolvedValue(resolved)}
        onChange={(_event, data) => {
          chooseSource(step, choiceFromValue(data.value));
        }}
      >
        {resolved.kind === 'none' && (
          <option value="" disabled>
            Nothing to use yet
          </option>
        )}
        {entries.map((entry) => (
          <option key={entry.value} value={entry.value} disabled={entry.disabled}>
            {entry.label}
          </option>
        ))}
      </Select>
    </Field>
  );
}

const stepLine = (step: StepId): string =>
  step === 'decision' ? 'Asking Decision' : 'Asking the chat model';

/**
 * The bar and the counts of the step that is going. This is the only part of the page that re-renders at the pace of
 * the run. The news reaches people who cannot see the bar through `announce`, at the start and at each quarter of
 * each step.
 */
function Progress({ announce }: { announce(message: string): void }): ReactElement | null {
  const styles = useHybridStyles();
  const active = useHybridRun((state) => state.active);
  const announced = useRef<number | null>(null);
  const announcedStep = useRef<StepId | null>(null);
  const done = active?.counts.done;
  const step = active?.step;

  useEffect(() => {
    const current = getHybridRunState().active;
    if (!current) {
      announced.current = null;
      announcedStep.current = null;
      return;
    }
    // The chat model's step counts from zero again, so it is announced from its own start.
    if (announcedStep.current !== current.step) {
      announced.current = null;
      announcedStep.current = current.step;
    }
    const next = announceProgress(announced.current, current.counts);
    announced.current = next.quarter;
    if (next.text !== null) announce(`${STEP_NAMES[current.step]}: ${next.text}`);
  }, [done, step, announce]);

  if (!active) return null;
  const { counts, cancelling } = active;
  return (
    <div className={styles.tight}>
      <p className={styles.note}>{stepLine(active.step)}</p>
      <ProgressBar
        value={counts.done}
        max={Math.max(1, counts.total)}
        aria-label={`${STEP_NAMES[active.step]} progress`}
      />
      <p className={styles.prose}>{describeProgress(counts)}</p>
      {cancelling && (
        <p className={styles.note}>
          Cancelling. The requests already sent are finishing, and no new ones start.
        </p>
      )}
    </div>
  );
}

/** How each step of the last run ended. It goes when the next run starts. */
function FinishNotices({ announce }: { announce(message: string): void }): ReactElement | null {
  const styles = useHybridStyles();
  const last = useHybridRun((state) => state.last);
  // A run that ended while the tab was away is already on screen when it comes back, so it is not announced again.
  const announced = useRef(last?.serial ?? null);

  useEffect(() => {
    if (last !== null && last.serial !== announced.current) announce(announceFinish(last));
    announced.current = last?.serial ?? null;
  }, [last, announce]);

  if (last === null) return null;
  return (
    <div className={styles.stack}>
      {last.steps.length === 0 && (
        <MessageBar intent="info" layout="multiline">
          <MessageBarBody>
            Both sides came from saved runs, so nothing was sent. The comparison is in the results
            below.
          </MessageBarBody>
        </MessageBar>
      )}
      {last.steps.map((finish) => {
        const notice = describeStep(finish);
        return (
          <MessageBar key={finish.step} intent={notice.intent} layout="multiline">
            <MessageBarBody>
              <MessageBarTitle>{notice.title}</MessageBarTitle>
              {notice.text}
            </MessageBarBody>
          </MessageBar>
        );
      })}
      {last.skipped !== null && <p className={styles.note}>{last.skipped}</p>}
    </div>
  );
}

export interface RunSectionProps {
  source: HybridSource;
  announce(message: string): void;
}

/** Where each side's answers come from, the button that runs both models over the same orders, and how it went. */
export function RunSection({ source, announce }: RunSectionProps): ReactElement {
  const styles = useHybridStyles();
  const { client, info } = useSession();
  const { price: decisionPrice } = usePricing();
  const { settings } = useHybridSettings();
  const { runs } = useRunStore();
  const reasonsId = useId();
  const decisionChoice = useHybridRun((state) => state.decisionChoice);
  const chatChoice = useHybridRun((state) => state.chatChoice);
  const running = useHybridRun((state) => state.active !== null);
  const cancelling = useHybridRun((state) => state.active?.cancelling ?? false);
  const { scenario, chosen } = source;
  const task = scenario?.evaluation ?? null;
  const records = chosen?.records;

  const decisionOptions = useMemo(
    () => (task && records ? runOptions(runs, 'decision', task, records) : []),
    [runs, task, records],
  );
  const chatOptions = useMemo(
    () => (task && records ? runOptions(runs, 'chat', task, records) : []),
    [runs, task, records],
  );

  const live = info.mode === 'live';
  let decisionAsk: AskAvailability = { canAsk: true, reason: null };
  if (live && !info.connection.configured) decisionAsk = { canAsk: false, reason: 'not connected' };
  let chatAsk: AskAvailability = { canAsk: true, reason: null };
  if (!live) chatAsk = { canAsk: false, reason: 'needs Live mode' };
  else if (!info.features.hybridLlm) chatAsk = { canAsk: false, reason: 'not connected' };

  const decision = resolveSource(decisionChoice, decisionAsk.canAsk, decisionOptions);
  const chat = resolveSource(chatChoice, chatAsk.canAsk, chatOptions);
  const plan = planRun({ orders: records?.length ?? 0, mode: info.mode, decision, chat });
  const inputs = readInputs(settings);
  const inputProblem = plan.asksChat ? chatRunBlocker(inputs) : null;
  const reasons = [plan.blocked, inputProblem].filter(
    (reason): reason is string => reason !== null,
  );
  const ready = reasons.length === 0;

  function start(): void {
    if (!scenario || !task || !records) return;
    void startHybridRun({
      client,
      mode: info.mode,
      maxConcurrency: info.server.maxConcurrency,
      scenario: {
        id: scenario.id,
        title: scenario.title,
        suggestedBands: scenario.suggestedBands ?? null,
      },
      task,
      records,
      decision,
      chat,
      decisionPrice,
      chatPrice: inputs.chatPrice,
      systemPrompt: settings.systemPrompt,
      maxOutputTokens: inputs.maxOutputTokens,
      budgetUsd: inputs.budgetUsd,
    }).then((result) => {
      if (!result.started) announce(result.reason);
    });
  }

  let label = plan.label;
  if (running) label = cancelling ? 'Cancelling…' : 'Cancel run';

  return (
    <Section title="Run">
      <div className={styles.stack}>
        <p className={styles.prose}>
          Both models answer exactly the same orders. Decision goes first, then the chat model. Each
          side can also come from a saved run, so a result can be reused without sending anything
          again.
        </p>
        <div className={styles.fieldsWide}>
          <SourceSelect
            step="decision"
            label="Decision answers"
            hint={
              info.mode === 'recorded'
                ? 'Replayed from the recordings, or taken from a saved run.'
                : 'Asked live, or taken from a saved run.'
            }
            mode={info.mode}
            ask={decisionAsk}
            options={decisionOptions}
            resolved={decision}
            disabled={running}
          />
          <SourceSelect
            step="chat"
            label="Chat model answers"
            hint="Asked live, or taken from a saved run. A run imported from a file is listed here."
            mode={info.mode}
            ask={chatAsk}
            options={chatOptions}
            resolved={chat}
            disabled={running}
          />
        </div>
        {plan.summary !== '' && <p className={styles.prose}>{plan.summary}</p>}
        {plan.asksChat && inputs.chatPrice && inputs.budgetUsd !== null && (
          <p className={styles.note}>
            The chat model step stops starting orders once its spend reaches{' '}
            {formatUsd(inputs.budgetUsd)}. Orders already running finish, so the total can be
            slightly higher.
          </p>
        )}
        <div className={styles.controls}>
          <Button
            appearance={running ? 'secondary' : 'primary'}
            icon={running ? <StopRegular /> : <PlayRegular />}
            disabledFocusable={running ? cancelling : !ready}
            aria-describedby={!running && !ready ? reasonsId : undefined}
            onClick={running ? cancelHybridRun : start}
          >
            {label}
          </Button>
        </div>
        {!running && !ready && (
          <div id={reasonsId} className={styles.tight}>
            <p className={styles.note}>Before you can run:</p>
            <ul className={styles.list}>
              {reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
        <Progress announce={announce} />
        <FinishNotices announce={announce} />
      </div>
    </Section>
  );
}
