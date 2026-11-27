import { useId, type ReactElement, type ReactNode } from 'react';
import { Field, Input, Link } from '@fluentui/react-components';
import { selectSettings, setRunLabel, setSetting, useEvalSelector } from '../../eval/evalStore';
import { concurrencyCeiling, type SettingsField } from '../../eval/runSettings';
import { plural } from '../../format';
import { formatHash } from '../../nav';
import { PriceFields } from './PriceFields';
import { useEvaluateStyles } from './styles';

const MAX_RUN_NAME_LENGTH = 200;

function Group({ title, children }: { title: string; children: ReactNode }): ReactElement {
  const shared = useEvaluateStyles();
  const headingId = useId();
  return (
    <div role="group" aria-labelledby={headingId} className={shared.tight}>
      <h3 id={headingId} className={shared.subhead}>
        {title}
      </h3>
      <div className={shared.fields}>{children}</div>
    </div>
  );
}

interface SettingFieldProps {
  name: SettingsField;
  label: string;
  text: string;
  hint: string | ReactElement;
  /** Why the text cannot be used. */
  issue: string | undefined;
  /** Where the value was adjusted. It replaces the hint. */
  note: string | undefined;
  disabled: boolean;
  inputMode?: 'numeric' | 'decimal';
}

function SettingField({
  name,
  label,
  text,
  hint,
  issue,
  note,
  disabled,
  inputMode = 'numeric',
}: SettingFieldProps): ReactElement {
  return (
    <Field
      label={label}
      hint={issue ? undefined : (note ?? hint)}
      validationState={issue ? 'error' : 'none'}
      validationMessage={issue}
    >
      <Input
        value={text}
        inputMode={inputMode}
        autoComplete="off"
        disabled={disabled}
        onChange={(_event, data) => {
          setSetting(name, data.value);
        }}
      />
    </Field>
  );
}

export interface RunSettingsProps {
  /** The server's limit on requests at once. */
  maxConcurrency: number;
  disabled: boolean;
}

/** How many records to run, how fast, and what it may cost. A blank field takes its default. */
export function RunSettings({ maxConcurrency, disabled }: RunSettingsProps): ReactElement {
  const shared = useEvaluateStyles();
  const settings = useEvalSelector((state) => state.settings);
  const { config, issues, notes } = useEvalSelector((state) =>
    selectSettings(state, maxConcurrency),
  );
  const recordCount = useEvalSelector((state) => state.dataset?.records.length ?? 0);
  const runLabel = useEvalSelector((state) => state.runLabel);
  const defaultLabel = useEvalSelector(
    (state) => state.loadedScenario?.title ?? state.dataset?.manifest.title ?? '',
  );

  return (
    <div className={shared.stack}>
      <Group title="Sample">
        <SettingField
          name="sampleSize"
          label="Records to run"
          text={settings.sampleSize}
          hint={
            recordCount > 0
              ? `Leave blank to run all ${plural(recordCount, 'record')}.`
              : 'Leave blank to run every record.'
          }
          issue={issues.sampleSize}
          note={notes.sampleSize}
          disabled={disabled}
        />
        <SettingField
          name="seed"
          label="Random seed"
          text={settings.seed}
          hint={
            config.sampleSize === null
              ? 'Used only when you run a sample.'
              : 'The same seed picks the same records.'
          }
          issue={issues.seed}
          note={notes.seed}
          disabled={disabled}
        />
      </Group>

      <Group title="Speed">
        <SettingField
          name="concurrency"
          label="Requests at once"
          text={settings.concurrency}
          hint={`The server allows up to ${concurrencyCeiling(maxConcurrency)} at a time.`}
          issue={issues.concurrency}
          note={notes.concurrency}
          disabled={disabled}
        />
        <SettingField
          name="requestsPerMinute"
          label="Requests per minute"
          text={settings.requestsPerMinute}
          hint={
            <>
              Leave blank for no limit. Set one to stay inside your deployment&apos;s quota.{' '}
              <Link href={formatHash('deploy', { topic: 'rate-limited' })}>
                How quotas limit requests
              </Link>
            </>
          }
          issue={issues.requestsPerMinute}
          note={notes.requestsPerMinute}
          disabled={disabled}
        />
      </Group>

      <Group title="Cost">
        <PriceFields disabled={disabled} />
        <SettingField
          name="budgetUsd"
          label="Budget in US dollars"
          text={settings.budgetUsd}
          hint="Leave blank for no budget."
          issue={issues.budgetUsd}
          note={notes.budgetUsd}
          disabled={disabled}
          inputMode="decimal"
        />
      </Group>

      <div className={shared.fields}>
        <Field
          label="Run name"
          hint={defaultLabel === '' ? undefined : `Leave blank to use “${defaultLabel}”.`}
        >
          <Input
            value={runLabel}
            maxLength={MAX_RUN_NAME_LENGTH}
            autoComplete="off"
            disabled={disabled}
            onChange={(_event, data) => {
              setRunLabel(data.value);
            }}
          />
        </Field>
      </div>
    </div>
  );
}
