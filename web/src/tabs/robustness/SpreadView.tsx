import { Field, Select, useId } from '@fluentui/react-components';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { RunComparison } from '../../eval/results/RunComparison';
import { formatInteger } from '../../format';
import { MOVER_COUNT } from './analysis';
import type { SpreadAnalysis, SpreadItem } from './analysis';
import { distance, intervalOf, percent, probability, shareText } from './display';
import { Block, FactList, OpenInPlayground, RichTable } from './parts';
import type { TableColumn, TableRowData } from './parts';
import { useRobustnessStyles } from './styles';
import type { RobustnessPlan } from './variants';

export interface SpreadViewProps {
  analysis: SpreadAnalysis;
  plan: RobustnessPlan;
  /** Adds a button to each row that opens the order in the Playground, worded as the variant that moved it most. */
  openable: boolean;
  /** Names the table of the orders with the largest ranges. */
  title: string;
}

/** The size of the spread over all orders, then the orders where it is largest. */
export function SpreadBody({ analysis, plan, openable, title }: SpreadViewProps): ReactElement {
  const styles = useRobustnessStyles();
  const { summary, flips, items, armLabels } = analysis;
  const columns: TableColumn[] = [
    { key: 'order', header: 'Order' },
    { key: 'label', header: 'Label' },
    ...armLabels.map((label, index) => ({ key: `arm-${index}`, header: label, numeric: true })),
    { key: 'range', header: 'Range', numeric: true },
    ...(openable ? [{ key: 'open', header: 'Playground' }] : []),
  ];
  const rows: TableRowData[] = items.slice(0, MOVER_COUNT).map((item) => ({
    key: item.id,
    cells: [
      <span key="id" className={styles.mono}>
        {item.id}
      </span>,
      item.label ?? '–',
      ...item.values.map((value) => probability(value)),
      distance(item.range),
      ...(openable ? [openCell(plan, item)] : []),
    ],
  }));

  return (
    <div className={styles.group}>
      <FactList
        facts={[
          { term: 'Orders compared', value: formatInteger(summary.items) },
          {
            term: 'Mean range',
            value: distance(summary.meanRange),
            note: 'Highest minus lowest probability, averaged',
          },
          { term: '90th percentile range', value: distance(summary.p90Range) },
          { term: 'Largest range', value: distance(summary.maxRange) },
          {
            term: 'Yes/no side changed',
            value: shareText(flips),
            note: `95% interval ${intervalOf(flips)}`,
          },
        ]}
      />
      <Block title={title} level={4}>
        <RichTable
          caption={`${title}: probability of yes under each variant, largest range first`}
          columns={columns}
          rows={rows}
        />
        {items.length > MOVER_COUNT && (
          <p className={styles.note}>
            The {formatInteger(MOVER_COUNT)} orders with the largest range of{' '}
            {formatInteger(items.length)}. The whole list is under Details.
          </p>
        )}
      </Block>
    </div>
  );
}

function openCell(plan: RobustnessPlan, item: SpreadItem): ReactElement | null {
  const arm = plan.arms[item.farthest];
  if (!arm) return null;
  return (
    <OpenInPlayground
      key="open"
      task={arm.task}
      record={item.record}
      label={`Open order ${item.id} in the Playground, worded as ${arm.label}`}
    />
  );
}

/** The raw numbers: the spread summary and every order. */
export function SpreadDetails({ analysis }: { analysis: SpreadAnalysis }): ReactElement {
  const styles = useRobustnessStyles();
  const { summary, flips, items, armLabels } = analysis;
  return (
    <div className={styles.group}>
      <RichTable
        caption="Spread of the probability of yes across the variants"
        columns={[
          { key: 'measure', header: 'Measure' },
          { key: 'value', header: 'Value', numeric: true },
        ]}
        rows={[
          { key: 'orders', cells: ['Orders compared', formatInteger(summary.items)] },
          { key: 'variants', cells: ['Variants per order', formatInteger(armLabels.length)] },
          { key: 'mean', cells: ['Mean range', distance(summary.meanRange)] },
          { key: 'median', cells: ['Median range', distance(summary.medianRange)] },
          { key: 'p90', cells: ['90th percentile range', distance(summary.p90Range)] },
          { key: 'max', cells: ['Largest range', distance(summary.maxRange)] },
          { key: 'stdev', cells: ['Mean standard deviation', distance(summary.meanStdev)] },
          {
            key: 'flips',
            cells: [
              `Orders whose answer is on the other side of ${percent(analysis.threshold)}`,
              `${formatInteger(flips.count)} of ${formatInteger(flips.n)}`,
            ],
          },
          { key: 'interval', cells: ['95% interval of that share', intervalOf(flips)] },
        ]}
      />
      <RichTable
        caption="Probability of yes for every order under each variant, largest range first"
        columns={[
          { key: 'order', header: 'Order' },
          { key: 'label', header: 'Label' },
          ...armLabels.map((label, index) => ({
            key: `arm-${index}`,
            header: label,
            numeric: true,
          })),
          { key: 'range', header: 'Range', numeric: true },
        ]}
        rows={items.map((item) => ({
          key: item.id,
          cells: [
            <span key="id" className={styles.mono}>
              {item.id}
            </span>,
            item.label ?? '–',
            ...item.values.map((value) => probability(value)),
            distance(item.range),
          ],
        }))}
      />
    </div>
  );
}

/** Lets the person pick one variant and see it against the original with the paired comparison of the Evaluate tab. */
export function VariantComparison({ analysis }: { analysis: SpreadAnalysis }): ReactElement | null {
  const styles = useRobustnessStyles();
  const selectId = useId('robustness-variant');
  const [chosen, setChosen] = useState(1);
  const index = Math.min(Math.max(1, chosen), analysis.runs.length - 1);
  const original = analysis.runs[0];
  const variant = analysis.runs[index];
  if (!original || !variant || analysis.runs.length < 2) return null;
  return (
    <div className={styles.group}>
      <Field
        label="Compare the original with"
        hint="The same orders, scored against the labels, side by side."
      >
        <Select
          id={selectId}
          value={String(index)}
          onChange={(_event, data) => setChosen(Number(data.value))}
        >
          {analysis.armLabels.slice(1).map((label, position) => (
            <option key={label} value={String(position + 1)}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <RunComparison a={original} b={variant} />
    </div>
  );
}
