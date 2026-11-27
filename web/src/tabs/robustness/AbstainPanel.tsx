import { Checkbox, Field, Select } from '@fluentui/react-components';
import type { ReactElement } from 'react';
import { formatInteger } from '../../format';
import { MOVER_COUNT } from './analysis';
import type { AbstainAnalysis } from './analysis';
import { intervalOf, percent, shareText, signedPoints } from './display';
import { PanelFrame, SettingsBlock } from './PanelFrame';
import type { PanelProps } from './PanelFrame';
import { Block, FactList, NoteList, NumberField, OpenInPlayground, RichTable } from './parts';
import { ResultsArea } from './ResultsArea';
import { RunBar } from './RunBar';
import { useRobustnessStyles } from './styles';
import { usePanelModel } from './usePanelModel';
import {
  ADDED_ABSTAIN_CRITERION,
  SETTING_LIMITS,
  abstainQuestionNames,
  addedAbstainName,
  detectAbstain,
  optionsOf,
} from './variants';
import type { RobustnessPlan } from './variants';

function AbstainBody({
  analysis,
  plan,
}: {
  analysis: AbstainAnalysis;
  plan: RobustnessPlan;
}): ReactElement {
  const styles = useRobustnessStyles();
  const { effect, counts, abstainRate, hasLabels, abstained } = analysis;
  const withOption = effect.withAbstention;
  const forced = effect.withoutAbstention;
  const gain = effect.selectiveAccuracyGain;
  const withTask = plan.arms[0]?.task;

  return (
    <div className={styles.group}>
      <FactList
        facts={[
          { term: 'Orders compared', value: formatInteger(effect.items) },
          {
            term: 'Declined to choose',
            value: shareText(abstainRate),
            note: `95% interval ${intervalOf(abstainRate)}`,
          },
          {
            term: 'Coverage with the option',
            value: percent(withOption.coverage),
            note: 'Share of orders it answered',
          },
        ]}
      />
      {hasLabels ? (
        <Block title="Accuracy with and without the option" level={4}>
          <RichTable
            caption={`Accuracy of ${analysis.question} with the "${analysis.abstain}" option and with a forced choice`}
            columns={[
              { key: 'measure', header: 'Measure' },
              { key: 'with', header: `With "${analysis.abstain}"`, numeric: true },
              { key: 'forced', header: 'Forced choice', numeric: true },
            ]}
            rows={[
              {
                key: 'answered',
                cells: [
                  'Orders answered',
                  `${formatInteger(withOption.answered)} of ${formatInteger(withOption.n)}`,
                  `${formatInteger(forced.answered)} of ${formatInteger(forced.n)}`,
                ],
              },
              {
                key: 'accuracy',
                cells: [
                  'Accuracy over all labelled orders (a decline counts as a miss)',
                  percent(withOption.accuracy),
                  percent(forced.accuracy),
                ],
              },
              {
                key: 'answered-accuracy',
                cells: [
                  'Accuracy on the orders it answered',
                  percent(withOption.accuracyAnswered),
                  percent(forced.accuracyAnswered),
                ],
              },
            ]}
          />
          <FactList
            facts={[
              {
                term: 'Forced answers right on the declined orders',
                value:
                  effect.forcedAccuracyOnAbstained === null
                    ? '–'
                    : `${formatInteger(counts.forcedCorrectOnDeclined)} of ${formatInteger(counts.abstainedLabelled)} (${percent(effect.forcedAccuracyOnAbstained)})`,
                note: 'What the orders it declined would have scored if it had been forced to choose',
              },
              {
                term: 'Accuracy gained by answering selectively',
                value: gain === null ? '–' : `${signedPoints(gain)} points`,
                note: 'Accuracy on answered orders with the option, minus accuracy with a forced choice',
              },
            ]}
          />
        </Block>
      ) : null}
      {choiceChangeLine(analysis)}
      {abstained.length > 0 && withTask ? (
        <Block title="Orders it declined" level={4}>
          <RichTable
            caption="Orders the model declined to choose for, with the answer it gave when forced to choose"
            columns={[
              { key: 'order', header: 'Order' },
              { key: 'forced', header: 'Forced choice' },
              { key: 'actual', header: 'Label' },
              { key: 'open', header: 'Playground' },
            ]}
            rows={abstained.slice(0, MOVER_COUNT).map((order) => ({
              key: order.id,
              cells: [
                <span key="id" className={styles.mono}>
                  {order.id}
                </span>,
                order.forcedChoice,
                order.actual ?? '–',
                <OpenInPlayground
                  key="open"
                  task={withTask}
                  record={order.record}
                  label={`Open order ${order.id} in the Playground, with the "${analysis.abstain}" option`}
                />,
              ],
            }))}
          />
          {abstained.length > MOVER_COUNT && (
            <p className={styles.note}>
              The first {formatInteger(MOVER_COUNT)} of {formatInteger(abstained.length)}. The whole
              list is under Details.
            </p>
          )}
        </Block>
      ) : null}
    </div>
  );
}

function choiceChangeLine(analysis: AbstainAnalysis): ReactElement | null {
  const change = analysis.choiceChange;
  if (!change) return null;
  return (
    <FactList
      facts={[
        {
          term: 'Chosen option changed when forced',
          value: shareText(change),
          note: `Orders answered both ways. 95% interval ${intervalOf(change)}`,
        },
      ]}
    />
  );
}

function AbstainDetails({ analysis }: { analysis: AbstainAnalysis }): ReactElement {
  const styles = useRobustnessStyles();
  const { effect, counts, abstained } = analysis;
  return (
    <div className={styles.group}>
      <RichTable
        caption="Counts behind the cannot-tell comparison"
        columns={[
          { key: 'measure', header: 'Measure' },
          { key: 'value', header: 'Value', numeric: true },
        ]}
        rows={[
          { key: 'items', cells: ['Orders in both variants', formatInteger(effect.items)] },
          {
            key: 'declined',
            cells: [
              'Orders it declined',
              `${formatInteger(effect.withAbstention.abstained)} of ${formatInteger(effect.withAbstention.n)}`,
            ],
          },
          { key: 'labelled', cells: ['Orders with a label', formatInteger(counts.labelled)] },
          {
            key: 'answered-labelled',
            cells: ['Labelled orders it answered', formatInteger(counts.answeredLabelled)],
          },
          {
            key: 'answered-correct',
            cells: ['Of those, right', formatInteger(counts.answeredCorrect)],
          },
          {
            key: 'declined-labelled',
            cells: ['Labelled orders it declined', formatInteger(counts.abstainedLabelled)],
          },
          {
            key: 'declined-correct',
            cells: [
              'Of those, right when forced to choose',
              formatInteger(counts.forcedCorrectOnDeclined),
            ],
          },
          {
            key: 'forced-correct',
            cells: [
              'Labelled orders right when forced to choose',
              formatInteger(counts.forcedCorrectAll),
            ],
          },
          { key: 'both', cells: ['Orders answered both ways', formatInteger(counts.answeredBoth)] },
          {
            key: 'changed',
            cells: ['Of those, with a different option', formatInteger(counts.changedWhenAnswered)],
          },
        ]}
      />
      {abstained.length > 0 && (
        <RichTable
          caption="Every order it declined"
          columns={[
            { key: 'order', header: 'Order' },
            { key: 'forced', header: 'Forced choice' },
            { key: 'actual', header: 'Label' },
          ]}
          rows={abstained.map((order) => ({
            key: order.id,
            cells: [
              <span key="id" className={styles.mono}>
                {order.id}
              </span>,
              order.forcedChoice,
              order.actual ?? '–',
            ],
          }))}
        />
      )}
    </div>
  );
}

/** What changes when the model is allowed to say it cannot tell. */
export function AbstainPanel({ scenario, records }: PanelProps): ReactElement | null {
  const styles = useRobustnessStyles();
  const model = usePanelModel('abstain', scenario, records);
  const task = scenario.evaluation;
  if (model === null || !task) return null;
  const { settings, planResult, signature, customised, running, change, reset } = model;
  const questions = abstainQuestionNames(task);
  const question = settings.question;
  const options = question === null ? [] : optionsOf(task, question);
  const detected = question === null ? null : detectAbstain(task, question);
  const plan = planResult.ok ? planResult.plan : null;

  return (
    <PanelFrame testId="abstain">
      <SettingsBlock
        customised={customised}
        locked={running}
        onReset={reset}
        after={plan ? <NoteList items={plan.notes} /> : null}
      >
        <div className={styles.fields}>
          {questions.length > 1 ? (
            <Field
              label="Question"
              hint="Choice questions with at least two options besides a cannot-tell option."
            >
              <Select
                value={question ?? ''}
                disabled={running}
                onChange={(_event, data) => change({ question: data.value, abstain: null })}
              >
                {questions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field
            label="Option that means “cannot tell”"
            hint={
              detected === null
                ? 'This question has no option that says it plainly.'
                : 'Found by its name. Pick another if it is not the one.'
            }
          >
            <Select
              value={settings.abstain ?? ''}
              disabled={running || options.length === 0}
              onChange={(_event, data) =>
                change({ abstain: data.value === '' ? null : data.value })
              }
            >
              {detected === null ? <option value="">None of these</option> : null}
              {options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </Select>
          </Field>
          <NumberField
            label="Orders"
            hint={`${SETTING_LIMITS.rows.min} to ${SETTING_LIMITS.rows.max}. Each one is sent with and without the option.`}
            value={settings.rows}
            min={SETTING_LIMITS.rows.min}
            max={SETTING_LIMITS.rows.max}
            disabled={running}
            onChange={(rows) => change({ rows })}
          />
        </div>
        {settings.abstain === null ? (
          <div className={styles.wide}>
            <Checkbox
              checked={settings.addOption}
              disabled={running}
              label={`Add an option called “${addedAbstainName(options)}”`}
              onChange={(_event, data) => change({ addOption: data.checked === true })}
            />
            <p className={styles.note}>
              The model would read it as: “{ADDED_ABSTAIN_CRITERION}” The added option exists only
              in this test.
            </p>
          </div>
        ) : null}
      </SettingsBlock>
      <RunBar testId="abstain" scenario={scenario} planResult={planResult} signature={signature} />
      <ResultsArea
        testId="abstain"
        scenario={scenario}
        signature={signature}
        render={(analysis, view) => ({
          body: <AbstainBody analysis={analysis} plan={view.entry.plan} />,
          details: <AbstainDetails analysis={analysis} />,
        })}
      />
    </PanelFrame>
  );
}
