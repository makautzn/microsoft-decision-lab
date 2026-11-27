import { Field, Select } from '@fluentui/react-components';
import type { ReactElement } from 'react';
import { formatInteger } from '../../format';
import { MOVER_COUNT } from './analysis';
import type { FlippedOrder, OptionOrderAnalysis } from './analysis';
import { distance, intervalOf, percent, probability, shareText } from './display';
import { PanelFrame, SettingsBlock } from './PanelFrame';
import type { PanelProps } from './PanelFrame';
import { Block, FactList, NoteList, NumberField, OpenInPlayground, RichTable } from './parts';
import { ResultsArea } from './ResultsArea';
import { RunBar } from './RunBar';
import { useRobustnessStyles } from './styles';
import { usePanelModel } from './usePanelModel';
import { SETTING_LIMITS, orderQuestionNames } from './variants';
import type { RobustnessPlan } from './variants';

interface FlippedTableProps {
  analysis: OptionOrderAnalysis;
  plan: RobustnessPlan;
  orders: readonly FlippedOrder[];
  caption: string;
  openable: boolean;
}

/** The option each variant chose for the orders where the choice was not the same everywhere. */
function FlippedTable({
  analysis,
  plan,
  orders,
  caption,
  openable,
}: FlippedTableProps): ReactElement {
  const styles = useRobustnessStyles();
  const original = plan.arms[0];
  return (
    <RichTable
      caption={caption}
      columns={[
        { key: 'order', header: 'Order' },
        ...analysis.armLabels.map((label, index) => ({ key: `arm-${index}`, header: label })),
        ...(openable ? [{ key: 'open', header: 'Playground' }] : []),
      ]}
      rows={orders.map((order) => ({
        key: order.id,
        cells: [
          <span key="id" className={styles.mono}>
            {order.id}
          </span>,
          ...analysis.armLabels.map((_label, index) => order.choices[index] ?? '–'),
          ...(openable && original
            ? [
                <OpenInPlayground
                  key="open"
                  task={original.task}
                  record={order.record}
                  label={`Open order ${order.id} in the Playground, with the original option order`}
                />,
              ]
            : []),
        ],
      }))}
    />
  );
}

function OptionOrderBody({
  analysis,
  plan,
}: {
  analysis: OptionOrderAnalysis;
  plan: RobustnessPlan;
}): ReactElement {
  const styles = useRobustnessStyles();
  const { report, flips, accuracy, flipped, armLabels } = analysis;
  return (
    <div className={styles.group}>
      <FactList
        facts={[
          {
            term: 'Orders compared',
            value: formatInteger(report.items),
            note: `Each sent with ${formatInteger(armLabels.length)} option orders`,
          },
          {
            term: 'Chosen option changed',
            value: shareText(flips),
            note: `95% interval ${intervalOf(flips)}`,
          },
          {
            term: 'Mean agreement between orders',
            value: percent(report.meanPairwiseAgreement),
            note: '100% means every pair of option orders gave the same option',
          },
        ]}
      />
      <Block title="Probability of each option" level={4}>
        <RichTable
          caption={`Mean probability of each option of ${analysis.question}, and the largest gap one order showed between option orders`}
          columns={[
            { key: 'option', header: 'Option' },
            { key: 'mean', header: 'Mean probability', numeric: true },
            { key: 'range', header: 'Largest range', numeric: true },
          ]}
          rows={report.options.map((option) => ({
            key: option.option,
            cells: [
              option.option,
              probability(option.meanProbability),
              distance(option.maxProbabilityRange),
            ],
          }))}
        />
      </Block>
      {accuracy !== null && (
        <Block title="Accuracy of each option order" level={4}>
          <RichTable
            caption={`Share of orders where ${analysis.question} matched the label, for each option order`}
            columns={[
              { key: 'variant', header: 'Option order' },
              { key: 'correct', header: 'Correct', numeric: true },
              { key: 'accuracy', header: 'Accuracy', numeric: true },
              { key: 'interval', header: '95% interval', numeric: true },
            ]}
            rows={accuracy.map((arm) => ({
              key: arm.armId,
              cells: [
                arm.label,
                `${formatInteger(arm.correct)} of ${formatInteger(arm.n)}`,
                percent(arm.accuracy),
                arm.interval
                  ? `${percent(arm.interval.low)} to ${percent(arm.interval.high)}`
                  : '–',
              ],
            }))}
          />
        </Block>
      )}
      {flipped.length > 0 && (
        <Block title="Orders whose chosen option changed" level={4}>
          <FlippedTable
            analysis={analysis}
            plan={plan}
            orders={flipped.slice(0, MOVER_COUNT)}
            caption="Orders where the chosen option was not the same under every option order"
            openable
          />
          {flipped.length > MOVER_COUNT && (
            <p className={styles.note}>
              The first {formatInteger(MOVER_COUNT)} of {formatInteger(flipped.length)}. The whole
              list is under Details.
            </p>
          )}
        </Block>
      )}
    </div>
  );
}

function OptionOrderDetails({
  analysis,
  plan,
}: {
  analysis: OptionOrderAnalysis;
  plan: RobustnessPlan;
}): ReactElement {
  const styles = useRobustnessStyles();
  const { report, flips } = analysis;
  return (
    <div className={styles.group}>
      <RichTable
        caption="Sensitivity of the chosen option to the order of the options"
        columns={[
          { key: 'measure', header: 'Measure' },
          { key: 'value', header: 'Value', numeric: true },
        ]}
        rows={[
          { key: 'items', cells: ['Orders compared', formatInteger(report.items)] },
          { key: 'runs', cells: ['Requests behind them', formatInteger(report.runs)] },
          {
            key: 'flips',
            cells: [
              'Orders whose chosen option changed',
              `${formatInteger(flips.count)} of ${formatInteger(flips.n)}`,
            ],
          },
          { key: 'interval', cells: ['95% interval of that share', intervalOf(flips)] },
          {
            key: 'agreement',
            cells: ['Mean pairwise agreement', percent(report.meanPairwiseAgreement)],
          },
        ]}
      />
      <RichTable
        caption="Probability of each option across the option orders"
        columns={[
          { key: 'option', header: 'Option' },
          { key: 'mean', header: 'Mean probability', numeric: true },
          { key: 'max', header: 'Largest range', numeric: true },
          { key: 'range', header: 'Mean range', numeric: true },
          { key: 'deviation', header: 'Mean absolute deviation', numeric: true },
        ]}
        rows={report.options.map((option) => ({
          key: option.option,
          cells: [
            option.option,
            probability(option.meanProbability),
            distance(option.maxProbabilityRange),
            distance(option.meanProbabilityRange),
            distance(option.meanAbsoluteDeviation),
          ],
        }))}
      />
      {analysis.flipped.length > 0 && (
        <FlippedTable
          analysis={analysis}
          plan={plan}
          orders={analysis.flipped}
          caption="Every order whose chosen option changed"
          openable={false}
        />
      )}
    </div>
  );
}

/** Whether the answer follows the order the options are listed in. */
export function OptionOrderPanel({ scenario, records }: PanelProps): ReactElement | null {
  const styles = useRobustnessStyles();
  const model = usePanelModel('option-order', scenario, records);
  const task = scenario.evaluation;
  if (model === null || !task) return null;
  const { settings, planResult, signature, customised, running, change, reset } = model;
  const questions = orderQuestionNames(task);
  const plan = planResult.ok ? planResult.plan : null;

  return (
    <PanelFrame testId="option-order">
      <SettingsBlock
        customised={customised}
        locked={running}
        onReset={reset}
        after={
          plan && (
            <div className={styles.group}>
              <RichTable
                caption={`The order of the options of ${plan.question} in each variant, first to last`}
                columns={[
                  { key: 'variant', header: 'Variant' },
                  { key: 'order', header: 'Options, first to last' },
                ]}
                rows={plan.arms.map((arm) => ({ key: arm.id, cells: [arm.label, arm.detail] }))}
              />
              <NoteList items={plan.notes} />
            </div>
          )
        }
      >
        <div className={styles.fields}>
          {questions.length > 1 ? (
            <Field
              label="Question whose options are shuffled"
              hint="Questions with three or more options."
            >
              <Select
                value={settings.question ?? ''}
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
            hint={`${SETTING_LIMITS.rows.min} to ${SETTING_LIMITS.rows.max}. Each one is sent once per option order.`}
            value={settings.rows}
            min={SETTING_LIMITS.rows.min}
            max={SETTING_LIMITS.rows.max}
            disabled={running}
            onChange={(rows) => change({ rows })}
          />
          <NumberField
            label="Shuffled option orders"
            hint={`${SETTING_LIMITS.shuffles.min} to ${SETTING_LIMITS.shuffles.max}, besides the original.`}
            value={settings.shuffles}
            min={SETTING_LIMITS.shuffles.min}
            max={SETTING_LIMITS.shuffles.max}
            disabled={running}
            onChange={(shuffles) => change({ shuffles })}
          />
        </div>
      </SettingsBlock>
      <RunBar
        testId="option-order"
        scenario={scenario}
        planResult={planResult}
        signature={signature}
      />
      <ResultsArea
        testId="option-order"
        scenario={scenario}
        signature={signature}
        render={(analysis, view) => ({
          body: <OptionOrderBody analysis={analysis} plan={view.entry.plan} />,
          details: <OptionOrderDetails analysis={analysis} plan={view.entry.plan} />,
        })}
      />
    </PanelFrame>
  );
}
