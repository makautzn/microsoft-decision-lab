import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import {
  Button,
  Field,
  Input,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  ProgressBar,
  Skeleton,
  SkeletonItem,
} from '@fluentui/react-components';
import { PlayRegular, StopRegular } from '@fluentui/react-icons';
import { describeStop, estimateRun } from '../../eval/runEvaluation';
import {
  defaultSettings,
  plannedRowCount,
  resolveSettings,
  type ResolvedSettings,
  type SettingsField,
  type SettingsText,
} from '../../eval/runSettings';
import { announceProgress } from '../../eval/runStatus';
import { plural } from '../../format';
import { useSession } from '../../shell/SessionContext';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { usePricing } from '../../ui/usePricing';
import { batchProgress, combineEstimates, describeBatchEstimate, stageStatusText } from './batch';
import { cancelBatch, startBatch } from './batchRun';
import type { ChainConfig } from './chain';
import { MAX_TEXT_LENGTH } from './persistence';
import {
  getPipeline,
  loadPipelineDataset,
  resetSettings,
  setSetting,
  usePipeline,
  type BatchStageStatus,
} from './pipelineStore';
import type { StagePlan } from './plan';
import { STAGE_DEFINITIONS, type PipelinePreset } from './presets';
import { SampleResults } from './SampleResults';
import { usePipelineStyles } from './styles';

export interface RunOnSampleProps {
  preset: PipelinePreset;
  chain: ChainConfig;
  plan: StagePlan;
  levelLabels: readonly string[];
  announce: (message: string) => void;
}

const SETTING_FIELDS: readonly SettingsField[] = [
  'sampleSize',
  'seed',
  'concurrency',
  'requestsPerMinute',
  'budgetUsd',
];

/** Asks every stage about every sampled order once with the shared evaluation engine, then shows what the chain would have done with them. */
export function RunOnSample({
  preset,
  chain,
  plan,
  levelLabels,
  announce,
}: RunOnSampleProps): ReactElement {
  const styles = usePipelineStyles();
  const { client, info } = useSession();
  const { price } = usePricing();
  const { dataset, batch, stored } = usePipeline();
  const live = info.mode === 'live';
  const busy = batch.status === 'running';
  const blocked = plan.problems.length > 0 || plan.tasks.length === 0;

  useEffect(() => {
    void loadPipelineDataset(client, preset.datasetId);
  }, [client, preset.datasetId, info.mode]);

  const records = dataset.status === 'ready' ? dataset.dataset.records : null;
  const count = records?.length ?? 0;
  const defaults = useMemo(() => defaultSettings(count), [count]);
  const text = useMemo<SettingsText>(
    () => ({ ...defaults, ...stored.settings }),
    [defaults, stored.settings],
  );
  const resolved = useMemo(
    () => resolveSettings(text, count, info.server.maxConcurrency),
    [text, count, info.server.maxConcurrency],
  );
  // A recording costs nothing, so Recorded mode has no price and no budget.
  const budgetUsd = live ? resolved.budgetUsd : null;
  const callPrice = live ? price : null;
  const planned = plannedRowCount(resolved.config, count);
  const valid = Object.keys(resolved.issues).length === 0;
  const changed = SETTING_FIELDS.some((field) => text[field] !== defaults[field]);

  const estimate = useMemo(() => {
    if (!records || records.length === 0 || plan.tasks.length === 0) return null;
    const estimates = plan.tasks.map(({ task }) =>
      estimateRun({ task, records, config: resolved.config, price: callPrice, budgetUsd }),
    );
    return combineEstimates(estimates, budgetUsd);
  }, [records, plan.tasks, resolved.config, callPrice, budgetUsd]);

  async function run(): Promise<void> {
    if (!records || blocked || !valid) return;
    announce(`Running all stages on ${plural(planned, 'order')}.`);
    const finished = await startBatch({
      client,
      mode: info.mode,
      preset,
      plan,
      chain,
      records,
      config: resolved.config,
      budgetUsd,
      price: callPrice,
    });
    if (!finished) return;
    announce(
      finished.stop
        ? `The run stopped early. ${describeStop(finished.stop.reason, { budgetUsd: finished.budgetUsd, code: finished.stop.code })}`
        : 'The run finished. The funnel is below.',
    );
  }

  if (blocked) {
    return (
      <p className={styles.small}>
        Running a sample needs every stage question. Fix the problems listed above first.
      </p>
    );
  }

  const defaultWords = `${defaults.sampleSize === '' ? 'every order' : plural(Number(defaults.sampleSize), 'order')}, seed ${defaults.seed}`;

  return (
    <div className={styles.stack}>
      <p className={styles.prose}>
        Every stage is asked about every sampled order once, so thresholds and the order of the
        stages can be changed afterwards without new calls: the funnel replays the saved answers and
        shows what the chain would have asked and sent on.
      </p>

      {dataset.status === 'failed' ? (
        <ErrorNotice
          error={dataset.error}
          title="The orders of the dataset did not load"
          onRetry={() => void loadPipelineDataset(client, preset.datasetId)}
        />
      ) : !records ? (
        <Skeleton animation="pulse" aria-label="Loading the orders of the dataset">
          <SkeletonItem size={16} />
        </Skeleton>
      ) : (
        <>
          <div className={styles.fields}>
            <SettingField
              field="sampleSize"
              label="Orders in the sample"
              hint="Leave blank to use every order."
              text={text}
              resolved={resolved}
              disabled={busy}
            />
            <SettingField
              field="seed"
              label="Sample seed"
              hint="The same seed picks the same orders."
              text={text}
              resolved={resolved}
              disabled={busy}
            />
            {live && (
              <SettingField
                field="budgetUsd"
                label="Budget in US dollars"
                hint="Optional. Leave blank for no budget."
                text={text}
                resolved={resolved}
                disabled={busy}
              />
            )}
          </div>
          {live && (
            <details className={styles.details}>
              <summary className={styles.summary}>Request pacing</summary>
              <div className={styles.detailsBody}>
                <div className={styles.fields}>
                  <SettingField
                    field="concurrency"
                    label="Requests at once"
                    hint="How many orders are asked about at the same time."
                    text={text}
                    resolved={resolved}
                    disabled={busy}
                  />
                  <SettingField
                    field="requestsPerMinute"
                    label="Requests per minute"
                    hint="Leave blank for no limit."
                    text={text}
                    resolved={resolved}
                    disabled={busy}
                  />
                </div>
              </div>
            </details>
          )}

          {estimate && (
            <p className={styles.text}>
              {describeBatchEstimate(estimate, count, callPrice, !live)}
            </p>
          )}
          {estimate && estimate.warnings.length > 0 && (
            <MessageBar intent="warning" layout="multiline">
              <MessageBarBody>
                <MessageBarTitle>Before you run</MessageBarTitle>
                {estimate.warnings.map((warning) => (
                  <div key={warning}>{warning}</div>
                ))}
              </MessageBarBody>
            </MessageBar>
          )}
          {!live && (
            <p className={styles.small}>
              Only the default sample ({defaultWords}) has recordings. An order outside it is
              reported as having no recording.
            </p>
          )}

          <div className={styles.buttons}>
            <Button
              appearance="primary"
              icon={<PlayRegular />}
              disabled={busy || !valid || planned === 0}
              onClick={() => void run()}
            >
              Run all stages on {plural(planned, 'order')}
            </Button>
            {busy && (
              <Button icon={<StopRegular />} onClick={cancelBatch}>
                Cancel
              </Button>
            )}
            {!busy && changed && <Button onClick={resetSettings}>Use the default settings</Button>}
          </div>
        </>
      )}

      {busy && (
        <BatchProgressView stages={batch.stages} planned={batch.planned} announce={announce} />
      )}
      {batch.status === 'finished' && batch.result && (
        <SampleResults
          result={batch.result}
          chain={chain}
          plan={plan}
          labels={levelLabels}
          announce={announce}
        />
      )}
    </div>
  );
}

interface SettingFieldProps {
  field: SettingsField;
  label: string;
  hint: string;
  text: SettingsText;
  resolved: ResolvedSettings;
  disabled: boolean;
}

function SettingField({
  field,
  label,
  hint,
  text,
  resolved,
  disabled,
}: SettingFieldProps): ReactElement {
  const issue = resolved.issues[field];
  return (
    <Field
      label={label}
      hint={resolved.notes[field] ?? hint}
      validationState={issue ? 'error' : 'none'}
      validationMessage={issue}
    >
      <Input
        value={text[field]}
        inputMode={field === 'budgetUsd' ? 'decimal' : 'numeric'}
        maxLength={MAX_TEXT_LENGTH}
        disabled={disabled}
        onChange={(_, data) => setSetting(field, data.value)}
      />
    </Field>
  );
}

interface BatchProgressViewProps {
  stages: readonly BatchStageStatus[];
  planned: number;
  announce: (message: string) => void;
}

/**
 * The bar and the counts of the run that is going. It is not a live region, which would be read out for every
 * order: screen reader users hear the start and each quarter through `announce`.
 */
function BatchProgressView({ stages, planned, announce }: BatchProgressViewProps): ReactElement {
  const styles = usePipelineStyles();
  const totals = batchProgress(stages, planned);
  const announced = useRef<number | null>(null);
  const { done } = totals;

  useEffect(() => {
    const { batch } = getPipeline();
    if (batch.status !== 'running') return;
    const step = announceProgress(announced.current, batchProgress(batch.stages, batch.planned));
    announced.current = step.quarter;
    if (step.text !== null) announce(step.text);
  }, [done, announce]);

  return (
    <div className={styles.stack}>
      <ProgressBar value={totals.done} max={Math.max(1, totals.total)} aria-label="Run progress" />
      <ul className={styles.list} aria-label="Progress by stage">
        {stages.map((stage) => (
          <li key={stage.kind}>
            <span className={styles.strong}>{STAGE_DEFINITIONS[stage.kind].name}</span>{' '}
            <span className={styles.numeric}>{stageStatusText(stage)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
