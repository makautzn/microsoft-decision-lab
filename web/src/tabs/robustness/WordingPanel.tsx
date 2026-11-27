import { Field, Select, Textarea } from '@fluentui/react-components';
import type { ReactElement } from 'react';
import { PanelFrame, SettingsBlock } from './PanelFrame';
import type { PanelProps } from './PanelFrame';
import { Block, NumberField } from './parts';
import { ResultsArea } from './ResultsArea';
import { RunBar } from './RunBar';
import { SpreadBody, SpreadDetails, VariantComparison } from './SpreadView';
import { useRobustnessStyles } from './styles';
import { usePanelModel } from './usePanelModel';
import { presetWordings } from './wordings';
import { SETTING_LIMITS, binaryQuestionNames, instructionsOf, wordingProblem } from './variants';

interface WordingFieldProps {
  index: number;
  value: string;
  original: string;
  disabled: boolean;
  onChange: (text: string) => void;
}

function WordingField({
  index,
  value,
  original,
  disabled,
  onChange,
}: WordingFieldProps): ReactElement {
  const problem = wordingProblem(value, original);
  return (
    <Field
      label={`Wording ${index + 1}`}
      hint={problem === null ? 'Leave it empty to skip this one.' : undefined}
      validationState={problem === null ? 'none' : 'warning'}
      validationMessage={problem ?? undefined}
    >
      <Textarea
        rows={4}
        resize="vertical"
        value={value}
        disabled={disabled}
        onChange={(_event, data) => onChange(data.value)}
      />
    </Field>
  );
}

/** Whether the answer follows the words of the question. */
export function WordingPanel({ scenario, records }: PanelProps): ReactElement | null {
  const styles = useRobustnessStyles();
  const model = usePanelModel('wording', scenario, records);
  const task = scenario.evaluation;
  if (model === null || !task) return null;
  const { settings, planResult, signature, customised, running, change, reset } = model;
  const questions = binaryQuestionNames(task);
  const question = settings.question;
  const original = question === null ? '' : instructionsOf(task, question);
  const slots = Array.from(
    { length: SETTING_LIMITS.wordings.max },
    (_unused, index) => settings.wordings[index] ?? '',
  );
  const presets = question === null ? [] : presetWordings(scenario.id, question);
  const showingPresets =
    presets.length > 0 && slots.every((text, index) => text === (presets[index] ?? ''));

  const edit = (index: number, text: string): void => {
    const next = [...slots];
    next[index] = text;
    change({ wordings: next });
  };

  return (
    <PanelFrame testId="wording">
      <SettingsBlock customised={customised} locked={running} onReset={reset}>
        <div className={styles.fields}>
          {questions.length > 1 ? (
            <Field
              label="Question that is reworded"
              hint="Yes/no questions that are checked against a label."
            >
              <Select
                value={question ?? ''}
                disabled={running}
                onChange={(_event, data) => change({ question: data.value })}
              >
                {questions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <NumberField
            label="Orders"
            hint={`${SETTING_LIMITS.rows.min} to ${SETTING_LIMITS.rows.max}. Each one is sent once per wording.`}
            value={settings.rows}
            min={SETTING_LIMITS.rows.min}
            max={SETTING_LIMITS.rows.max}
            disabled={running}
            onChange={(rows) => change({ rows })}
          />
        </div>
        <div className={styles.wide}>
          <Block title="Original wording" level={4}>
            <p className={styles.note}>
              What the scenario sends now. Every other wording is compared with it.
            </p>
            {original === '' ? (
              <p className={styles.note}>
                This question has no instructions, so each wording below adds some.
              </p>
            ) : (
              <div
                className={styles.preview}
                role="region"
                aria-label="Original wording"
                tabIndex={0}
              >
                {original}
              </div>
            )}
          </Block>
          {showingPresets && (
            <p className={styles.note}>
              These wordings were written by hand to mean the same as the original, with the same
              criteria and no new facts. Read them before relying on them, and replace them with
              your own where that matters more.
            </p>
          )}
          {slots.map((text, index) => (
            // The slots are positions in a fixed list of text boxes, so the index is the identity.
            <WordingField
              key={index}
              index={index}
              value={text}
              original={original}
              disabled={running}
              onChange={(next) => edit(index, next)}
            />
          ))}
        </div>
      </SettingsBlock>
      <RunBar testId="wording" scenario={scenario} planResult={planResult} signature={signature} />
      <ResultsArea
        testId="wording"
        scenario={scenario}
        signature={signature}
        render={(analysis, view) => ({
          body: (
            <div className={styles.group}>
              <SpreadBody
                analysis={analysis}
                plan={view.entry.plan}
                openable
                title="Biggest movers"
              />
              <VariantComparison analysis={analysis} />
            </div>
          ),
          details: <SpreadDetails analysis={analysis} />,
        })}
      />
    </PanelFrame>
  );
}
