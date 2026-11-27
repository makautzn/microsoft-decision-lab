import { Field, Select, Textarea } from '@fluentui/react-components';
import type { ReactElement } from 'react';
import type { DatasetRecord, EvalTask } from '@shared/index';
import { RunComparison } from '../../eval/results/RunComparison';
import { formatInteger, formatUsd } from '../../format';
import type { StateDetailAnalysis } from './analysis';
import { intervalOf, shareText } from './display';
import { PanelFrame, SettingsBlock } from './PanelFrame';
import type { PanelProps } from './PanelFrame';
import { Block, FactList, NumberField, RichTable } from './parts';
import { ResultsArea } from './ResultsArea';
import { RunBar } from './RunBar';
import { useRobustnessStyles } from './styles';
import { usePanelModel } from './usePanelModel';
import {
  SETTING_LIMITS,
  TEMPLATE_PRESET_LABELS,
  datasetColumns,
  labelColumnsOf,
  resolveTemplate,
  templateOptions,
  templateProblem,
} from './variants';
import type { TemplateChoice, TemplateOptions, TemplatePreset } from './variants';

function presetOf(value: string): TemplatePreset | null {
  switch (value) {
    case 'full':
    case 'fields-only':
    case 'note-only':
    case 'custom':
      return value;
    default:
      return null;
  }
}

interface TemplateEditorProps {
  side: 'A' | 'B';
  choice: TemplateChoice;
  options: TemplateOptions;
  columns: ReadonlySet<string>;
  labelColumns: ReadonlySet<string>;
  disabled: boolean;
  onChange: (choice: TemplateChoice) => void;
}

/** One version of the state: a preset to start from, and the text of its template, which can be edited. */
function TemplateEditor({
  side,
  choice,
  options,
  columns,
  labelColumns,
  disabled,
  onChange,
}: TemplateEditorProps): ReactElement {
  const styles = useRobustnessStyles();
  const text = resolveTemplate(choice, options);
  const problem =
    text === null
      ? 'That preset does not exist for this scenario. Choose another.'
      : templateProblem(text, columns, labelColumns);
  const presets: TemplatePreset[] = [
    'full',
    ...(options.fieldsOnly !== null ? (['fields-only'] as const) : []),
    ...(options.noteOnly !== null ? (['note-only'] as const) : []),
    ...(choice.preset === 'custom' ? (['custom'] as const) : []),
  ];
  const shown = presets.includes(choice.preset) ? choice.preset : 'full';

  return (
    <div className={styles.wide}>
      <Field
        label={`Version ${side}`}
        hint="Start from a preset, then edit the template if you want to."
      >
        <Select
          value={shown}
          disabled={disabled}
          onChange={(_event, data) => {
            const preset = presetOf(data.value);
            if (preset !== null) onChange({ preset, template: '' });
          }}
        >
          {presets.map((preset) => (
            <option key={preset} value={preset}>
              {TEMPLATE_PRESET_LABELS[preset]}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label={`Template of version ${side}`}
        hint="Write {{column}} where a value of the order goes."
        validationState={problem === null ? 'none' : 'error'}
        validationMessage={problem ?? undefined}
      >
        <Textarea
          className={styles.textarea}
          rows={8}
          resize="vertical"
          value={text ?? ''}
          disabled={disabled}
          onChange={(_event, data) => onChange({ preset: 'custom', template: data.value })}
        />
      </Field>
    </div>
  );
}

function UsageBlock({ analysis }: { analysis: StateDetailAnalysis }): ReactElement {
  return (
    <Block title="What each version costs" level={4}>
      <RichTable
        caption="Input tokens and cost per 1,000 orders for each version of the state"
        columns={[
          { key: 'version', header: 'Version' },
          { key: 'orders', header: 'Orders', numeric: true },
          { key: 'tokens', header: 'Input tokens per order', numeric: true },
          { key: 'cost', header: 'Cost per 1,000 orders', numeric: true },
        ]}
        rows={analysis.usage.map((arm) => ({
          key: arm.armId,
          cells: [
            arm.label,
            formatInteger(arm.orders),
            arm.inputTokensPerOrder === null
              ? '–'
              : `${formatInteger(Math.round(arm.inputTokensPerOrder))}${arm.basis === 'estimated' ? ' (estimated)' : ''}`,
            arm.costPer1000Usd === null ? 'No price set' : formatUsd(arm.costPer1000Usd),
          ],
        }))}
      />
      <UsageNote analysis={analysis} />
    </Block>
  );
}

function UsageNote({ analysis }: { analysis: StateDetailAnalysis }): ReactElement {
  const styles = useRobustnessStyles();
  const estimated = analysis.usage.some((arm) => arm.basis === 'estimated');
  return (
    <p className={styles.note}>
      A version that shows the model more of the order sends more input tokens, so it costs more per
      order.{' '}
      {estimated
        ? 'Token counts are estimated from the request, input only, because the answers did not report usage.'
        : 'Token counts are the ones the model reported.'}
    </p>
  );
}

function StateDetails({
  analysis,
  templates,
}: {
  analysis: StateDetailAnalysis;
  templates: { a: string; b: string } | null;
}): ReactElement {
  const styles = useRobustnessStyles();
  const { disagreement } = analysis;
  return (
    <div className={styles.group}>
      <RichTable
        caption="Token use and cost of each version of the state"
        columns={[
          { key: 'version', header: 'Version' },
          { key: 'orders', header: 'Orders', numeric: true },
          { key: 'input', header: 'Input tokens per order', numeric: true },
          { key: 'output', header: 'Output tokens per order', numeric: true },
          { key: 'basis', header: 'Basis' },
          { key: 'cost', header: 'Cost per 1,000 orders', numeric: true },
        ]}
        rows={analysis.usage.map((arm) => ({
          key: arm.armId,
          cells: [
            arm.label,
            formatInteger(arm.orders),
            arm.inputTokensPerOrder === null
              ? '–'
              : (Math.round(arm.inputTokensPerOrder * 10) / 10).toString(),
            arm.outputTokensPerOrder === null
              ? '–'
              : (Math.round(arm.outputTokensPerOrder * 10) / 10).toString(),
            arm.basis === 'measured' ? 'Reported by the model' : 'Estimated from the request',
            arm.costPer1000Usd === null ? 'No price set' : formatUsd(arm.costPer1000Usd),
          ],
        }))}
      />
      {disagreement ? (
        <p className={styles.note}>
          Orders where the two versions disagreed: {formatInteger(disagreement.count)} of{' '}
          {formatInteger(disagreement.n)}.
        </p>
      ) : null}
      {templates ? (
        <div className={styles.pair}>
          <TemplateText title="Template of version A" text={templates.a} />
          <TemplateText title="Template of version B" text={templates.b} />
        </div>
      ) : null}
    </div>
  );
}

function TemplateText({ title, text }: { title: string; text: string }): ReactElement {
  const styles = useRobustnessStyles();
  return (
    <Block title={title} level={4}>
      <div className={styles.preview} role="region" aria-label={title} tabIndex={0}>
        {text}
      </div>
    </Block>
  );
}

function Disagreement({ analysis }: { analysis: StateDetailAnalysis }): ReactElement | null {
  const { disagreement, disagreementKind } = analysis;
  if (!disagreement || !disagreementKind) return null;
  return (
    <FactList
      facts={[
        {
          term:
            disagreementKind === 'side'
              ? 'Landed on a different side of 50%'
              : 'Chose a different option',
          value: shareText(disagreement),
          note: `95% interval ${intervalOf(disagreement)}`,
        },
      ]}
    />
  );
}

/** Whether the answer depends on how much of the order the model is shown. */
export function StateDetailPanel({ scenario, records }: PanelProps): ReactElement | null {
  const styles = useRobustnessStyles();
  const model = usePanelModel('state-detail', scenario, records);
  const task: EvalTask | undefined = scenario.evaluation;
  if (model === null || !task) return null;
  const { settings, planResult, signature, customised, running, change, reset } = model;
  const options = templateOptions(task, records as readonly DatasetRecord[]);
  const columns = new Set(datasetColumns(records));
  const labelColumns = labelColumnsOf(task);

  return (
    <PanelFrame testId="state-detail">
      <SettingsBlock customised={customised} locked={running} onReset={reset}>
        <div className={styles.fields}>
          <NumberField
            label="Orders"
            hint={`${SETTING_LIMITS.rows.min} to ${SETTING_LIMITS.rows.max}. Each one is sent once per version.`}
            value={settings.rows}
            min={SETTING_LIMITS.rows.min}
            max={SETTING_LIMITS.rows.max}
            disabled={running}
            onChange={(rows) => change({ rows })}
          />
        </div>
        {options.freeText.length > 0 ? (
          <p className={styles.note}>
            Free-text columns in this template:{' '}
            <span className={styles.mono}>{options.freeText.join(', ')}</span>. “Fields only” leaves
            out the lines that hold only these columns, and “Note only” keeps only those lines.
          </p>
        ) : null}
        <div className={styles.pair}>
          <TemplateEditor
            side="A"
            choice={settings.a}
            options={options}
            columns={columns}
            labelColumns={labelColumns}
            disabled={running}
            onChange={(a) => change({ a })}
          />
          <TemplateEditor
            side="B"
            choice={settings.b}
            options={options}
            columns={columns}
            labelColumns={labelColumns}
            disabled={running}
            onChange={(b) => change({ b })}
          />
        </div>
      </SettingsBlock>
      <RunBar
        testId="state-detail"
        scenario={scenario}
        planResult={planResult}
        signature={signature}
      />
      <ResultsArea
        testId="state-detail"
        scenario={scenario}
        signature={signature}
        render={(analysis, view) => {
          const [a, b] = analysis.runs;
          const plan = view.entry.plan;
          return {
            body: (
              <div className={styles.group}>
                <Disagreement analysis={analysis} />
                <UsageBlock analysis={analysis} />
                {a && b ? <RunComparison a={a} b={b} /> : null}
              </div>
            ),
            details: (
              <StateDetails
                analysis={analysis}
                templates={plan.testId === 'state-detail' ? plan.templates : null}
              />
            ),
          };
        }}
      />
    </PanelFrame>
  );
}
