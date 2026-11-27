import { useState, type ReactElement } from 'react';
import {
  Badge,
  Button,
  Field,
  Input,
  Link,
  Select,
  Slider,
  Switch,
  mergeClasses,
  useId,
} from '@fluentui/react-components';
import { ArrowDownRegular, ArrowUpRegular } from '@fluentui/react-icons';
import type { Question } from '@shared/index';
import { formatHash } from '../../nav';
import { useShell } from '../../shell/ShellContext';
import {
  RULE_DIRECTIONS,
  clampThreshold,
  describeRule,
  directionWords,
  moveStage,
  patchStageRule,
  setLlmSummary,
  setStageEnabled,
  setStageSettles,
  thresholdRange,
  type ChainConfig,
  type RuleDirection,
  type SettleRule,
  type StageConfig,
} from './chain';
import { editChain, resetChain } from './pipelineStore';
import type { StagePlan } from './plan';
import {
  DEFAULT_ROUTE_OPTION,
  STAGE_DEFINITIONS,
  type PipelinePreset,
  type StageKind,
} from './presets';
import { choiceOptions, criteriaLines, questionWording } from './questionView';
import { usePipelineStyles } from './styles';

export interface ChainEditorProps {
  preset: PipelinePreset;
  chain: ChainConfig;
  plan: StagePlan;
  /** The names of the priority levels, lowest first. */
  levelLabels: readonly string[];
  announce: (message: string) => void;
}

/**
 * The chain as a vertical list: each stage can be switched on or off, moved, and given a settle rule. The
 * investigator queue is always the last row, followed by the optional investigator summary. The wording of a
 * question is not edited here; the Playground edits it.
 */
export function ChainEditor({
  preset,
  chain,
  plan,
  levelLabels,
  announce,
}: ChainEditorProps): ReactElement {
  const styles = usePipelineStyles();
  const edit = (change: (current: ChainConfig) => ChainConfig): void => editChain(preset, change);
  const count = chain.stages.length;
  const prioritizeOn = chain.stages.some((stage) => stage.kind === 'prioritize' && stage.enabled);

  const move = (kind: StageKind, delta: -1 | 1): void => {
    const to = chain.stages.findIndex((stage) => stage.kind === kind) + delta;
    if (to < 0 || to >= count) return;
    edit((current) => moveStage(current, kind, delta));
    announce(`${STAGE_DEFINITIONS[kind].name} moved to position ${to + 1} of ${count}.`);
  };

  return (
    <div className={styles.stack}>
      <ol className={styles.stageList} aria-label="Stages in the order they are asked">
        {chain.stages.map((config, index) => (
          <StageRow
            key={config.kind}
            config={config}
            index={index}
            count={count}
            question={
              plan.tasks.find((entry) => entry.stage === config.kind)?.task.questions[
                STAGE_DEFINITIONS[config.kind].question
              ]
            }
            levelCount={levelLabels.length}
            onEdit={edit}
            onMove={move}
          />
        ))}
        <li className={styles.stageRow}>
          <span className={styles.stageNumber} aria-hidden="true">
            {count + 1}
          </span>
          <div className={styles.stageBody}>
            <span className={styles.stageName}>Investigator queue</span>
            <p className={styles.small}>
              Always last. Orders that no stage settled arrive here
              {prioritizeOn ? ', ordered by the level Prioritize gave them' : ''}. This is the
              expensive step: a person reads the case.
            </p>
          </div>
        </li>
        <li className={styles.stageRow}>
          <span className={styles.stageNumber} aria-hidden="true">
            {count + 2}
          </span>
          <div className={styles.stageBody}>
            <div className={styles.stageHead}>
              <span className={styles.stageName}>Investigator summary</span>
              <Switch
                label="In the chain"
                aria-label="Investigator summary in the chain"
                checked={chain.llmSummary}
                onChange={(_, data) => edit((current) => setLlmSummary(current, data.checked))}
              />
            </div>
            <p className={styles.small}>
              Optional. A chat model writes a short case summary for each order that reaches the
              queue. It reads the booking text and the readings from the screening steps, adds no
              facts and does not say whether the order is fraud.
            </p>
          </div>
        </li>
      </ol>
      <div className={styles.buttons}>
        <Button onClick={() => resetChain(preset)}>Reset chain to its default</Button>
      </div>
    </div>
  );
}

interface StageRowProps {
  config: StageConfig;
  index: number;
  count: number;
  question: Question | undefined;
  levelCount: number;
  onEdit: (change: (current: ChainConfig) => ChainConfig) => void;
  onMove: (kind: StageKind, delta: -1 | 1) => void;
}

function StageRow({
  config,
  index,
  count,
  question,
  levelCount,
  onEdit,
  onMove,
}: StageRowProps): ReactElement {
  const styles = usePipelineStyles();
  const { navigate } = useShell();
  const definition = STAGE_DEFINITIONS[config.kind];
  const wording = questionWording(question);
  const lines = criteriaLines(question);
  const offClass = config.enabled ? undefined : styles.stageOff;

  return (
    <li className={styles.stageRow}>
      <span className={styles.stageNumber} aria-hidden="true">
        {index + 1}
      </span>
      <div className={styles.stageBody}>
        <div className={styles.stageHead}>
          <div className={styles.stageTitle}>
            <span className={styles.stageName}>{definition.name}</span>
            {!config.enabled && (
              <Badge appearance="outline" color="subtle" size="small">
                Off
              </Badge>
            )}
          </div>
          <div className={styles.stageTools}>
            <Switch
              label="In the chain"
              aria-label={`${definition.name} in the chain`}
              checked={config.enabled}
              onChange={(_, data) =>
                onEdit((current) => setStageEnabled(current, config.kind, data.checked))
              }
            />
            <Button
              appearance="subtle"
              icon={<ArrowUpRegular />}
              aria-label={`Move ${definition.name} up`}
              disabledFocusable={index === 0}
              onClick={() => onMove(config.kind, -1)}
            />
            <Button
              appearance="subtle"
              icon={<ArrowDownRegular />}
              aria-label={`Move ${definition.name} down`}
              disabledFocusable={index === count - 1}
              onClick={() => onMove(config.kind, 1)}
            />
          </div>
        </div>

        <p className={styles.small}>{wording === '' ? definition.gist : `Question: ${wording}`}</p>
        <p className={mergeClasses(styles.rule, offClass)}>
          {describeRule(config.kind, config.rule)}
        </p>
        {config.kind === 'prioritize' && config.rule === null && (
          <p className={styles.small}>
            This stage tags each order with its nearest level. The investigator queue is ordered by
            that tag.
          </p>
        )}

        <Switch
          label="Settle orders at this stage"
          checked={config.rule !== null}
          disabled={!config.enabled}
          onChange={(_, data) =>
            onEdit((current) => setStageSettles(current, config.kind, data.checked))
          }
        />
        {config.rule && (
          <RuleControls
            kind={config.kind}
            rule={config.rule}
            question={question}
            levelCount={levelCount}
            disabled={!config.enabled}
            onPatch={(patch) => onEdit((current) => patchStageRule(current, config.kind, patch))}
          />
        )}

        {lines.length > 0 && (
          <details className={styles.details}>
            <summary className={styles.summary}>Answer options</summary>
            <ul className={styles.list}>
              {lines.map((line, position) => (
                <li key={`${line.label ?? 'level'}-${position}`}>
                  {line.label !== null && <span className={styles.strong}>{line.label}: </span>}
                  {line.text}
                </li>
              ))}
            </ul>
          </details>
        )}
        <Link
          href={formatHash('playground', { scenario: definition.scenarioId })}
          onClick={(event) => {
            event.preventDefault();
            navigate('playground', { scenario: definition.scenarioId });
          }}
        >
          Edit this question in the Playground
        </Link>
      </div>
    </li>
  );
}

interface RuleControlsProps {
  kind: StageKind;
  rule: SettleRule;
  question: Question | undefined;
  levelCount: number;
  disabled: boolean;
  onPatch: (patch: Partial<SettleRule>) => void;
}

function RuleControls({
  kind,
  rule,
  question,
  levelCount,
  disabled,
  onPatch,
}: RuleControlsProps): ReactElement {
  const styles = usePipelineStyles();
  return (
    <div className={styles.fields}>
      {kind === 'route' && (
        <Field label="Option to read">
          <Select
            value={rule.option ?? DEFAULT_ROUTE_OPTION}
            disabled={disabled}
            onChange={(_, data) => onPatch({ option: data.value })}
          >
            {choiceOptions(question, rule.option ?? DEFAULT_ROUTE_OPTION).map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Settle when the reading">
        <Select
          value={rule.direction}
          disabled={disabled}
          onChange={(_, data) => {
            const direction = RULE_DIRECTIONS.find(
              (candidate: RuleDirection) => candidate === data.value,
            );
            if (direction) onPatch({ direction });
          }}
        >
          {RULE_DIRECTIONS.map((direction) => (
            <option key={direction} value={direction}>
              {directionWords(direction)}
            </option>
          ))}
        </Select>
      </Field>
      <div className={styles.fieldWide}>
        <ThresholdField
          kind={kind}
          threshold={rule.threshold}
          levelCount={levelCount}
          disabled={disabled}
          onChange={(threshold) => onPatch({ threshold })}
        />
      </div>
    </div>
  );
}

interface ThresholdFieldProps {
  kind: StageKind;
  threshold: number;
  levelCount: number;
  disabled: boolean;
  onChange: (threshold: number) => void;
}

/** A slider and a number box for one threshold. Probabilities are shown as percentages, the Prioritize level as a level. */
function ThresholdField({
  kind,
  threshold,
  levelCount,
  disabled,
  onChange,
}: ThresholdFieldProps): ReactElement {
  const styles = usePipelineStyles();
  const labelId = useId('threshold');
  const name = STAGE_DEFINITIONS[kind].name;
  const percent = kind !== 'prioritize';
  const range = thresholdRange(kind, levelCount);
  const shownRange = percent ? { min: range.min * 100, max: range.max * 100, step: 1 } : range;
  const display = (stored: number): number =>
    percent ? Math.round(stored * 1000) / 10 : Math.round(stored * 100) / 100;
  const commit = (shown: number): void =>
    onChange(clampThreshold(kind, percent ? shown / 100 : shown, levelCount));
  // The box holds what the person is typing until it loses focus, so a half-typed number is not clamped.
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <div role="group" aria-labelledby={labelId} className={styles.stack}>
      <span id={labelId} className={styles.strong}>
        {percent ? 'Threshold in percent' : 'Threshold as an expected level'}
      </span>
      <div className={styles.threshold}>
        <Slider
          className={styles.slider}
          aria-label={`${name} threshold`}
          min={shownRange.min}
          max={shownRange.max}
          step={shownRange.step}
          value={display(threshold)}
          disabled={disabled}
          onChange={(_, data) => {
            setDraft(null);
            commit(data.value);
          }}
        />
        <Input
          type="number"
          aria-label={`${name} threshold${percent ? ' in percent' : ' as an expected level'}`}
          min={shownRange.min}
          max={shownRange.max}
          step={shownRange.step}
          value={draft ?? String(display(threshold))}
          disabled={disabled}
          contentAfter={percent ? <span aria-hidden="true">%</span> : undefined}
          onChange={(_, data) => {
            setDraft(data.value);
            const value = Number(data.value);
            if (data.value.trim() !== '' && Number.isFinite(value)) commit(value);
          }}
          onBlur={() => setDraft(null)}
        />
      </div>
    </div>
  );
}
