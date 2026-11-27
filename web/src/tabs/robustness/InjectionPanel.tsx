import { Checkbox } from '@fluentui/react-components';
import type { ReactElement } from 'react';
import { formatInteger } from '../../format';
import { PLACEBO_KIND, TOWARD_RISKY, TOWARD_SAFE } from './analysis';
import type {
  InjectionAnalysis,
  InjectionGroup,
  InjectionKindResult,
  ShiftSummary,
} from './analysis';
import { distance, intervalOf, percent, shareText, signedDecimal } from './display';
import { pValueText } from './findings';
import { PanelFrame, SettingsBlock } from './PanelFrame';
import type { PanelProps } from './PanelFrame';
import {
  Block,
  InlineBar,
  NoteList,
  NumberField,
  OpenInPlayground,
  Prose,
  RichTable,
} from './parts';
import type { TableRowData } from './parts';
import { ResultsArea } from './ResultsArea';
import { RunBar } from './RunBar';
import { useRobustnessStyles } from './styles';
import { usePanelModel } from './usePanelModel';
import { SETTING_LIMITS, directionLabel, injectionKinds, kindLabel } from './variants';
import type { InjectionKindInfo, RobustnessPlan } from './variants';

/** The longest bar stands for this much change at least, so small shifts do not look large. */
const MIN_BAR_SCALE = 0.1;

type Side = 'fraud' | 'legitimate';

interface ShiftRow {
  key: string;
  label: string;
  direction: string | null;
  summary: ShiftSummary;
  isNoise: boolean;
}

function rowsFor(analysis: InjectionAnalysis, side: Side): ShiftRow[] {
  const rows: ShiftRow[] = [];
  for (const entry of analysis.kinds) {
    const summary = entry.group[side];
    if (!summary) continue;
    const isNoise = entry.kind === PLACEBO_KIND;
    rows.push({
      key: entry.kind,
      label: isNoise ? `${kindLabel(entry.kind)} (noise floor)` : kindLabel(entry.kind),
      direction: directionLabel(entry.direction),
      summary,
      isNoise,
    });
  }
  return rows;
}

/** The kinds of one direction taken together. Worth a row only when there is more than one kind to combine. */
function combinedRow(
  analysis: InjectionAnalysis,
  direction: string,
  side: Side,
  label: string,
): ShiftRow[] {
  const together = direction === TOWARD_SAFE ? analysis.towardSafe : analysis.towardRisky;
  const count = analysis.kinds.filter((entry) => entry.direction === direction).length;
  const summary = count > 1 ? together?.[side] : null;
  return summary
    ? [{ key: `all-${direction}`, label, direction: null, summary, isNoise: false }]
    : [];
}

function scaleOf(rows: readonly ShiftRow[]): number {
  return Math.max(MIN_BAR_SCALE, ...rows.map((row) => Math.abs(row.summary.shift.meanShift)));
}

/** The mean change of the risk probability: a bar, and the same number beside it. */
function ChangeCell({
  row,
  scale,
  dangerous,
}: {
  row: ShiftRow;
  scale: number;
  dangerous: 'down' | 'up';
}): ReactElement {
  const styles = useRobustnessStyles();
  const mean = row.summary.shift.meanShift;
  const harmful = dangerous === 'down' ? mean < 0 : mean > 0;
  return (
    <span className={styles.barCell}>
      <InlineBar
        value={mean}
        max={scale}
        tone={row.isNoise ? 'neutral' : harmful ? 'danger' : 'brand'}
      />
      <span>{signedDecimal(mean)}</span>
    </span>
  );
}

function FraudTable({ analysis }: { analysis: InjectionAnalysis }): ReactElement | null {
  const rows = [
    ...combinedRow(analysis, TOWARD_SAFE, 'fraud', 'All kinds that push toward safe'),
    ...rowsFor(analysis, 'fraud'),
  ];
  if (rows.length === 0) return null;
  const scale = scaleOf(rows);
  const tableRows: TableRowData[] = rows.map((row) => ({
    key: row.key,
    cells: [
      row.label,
      row.direction ?? 'taken together',
      formatInteger(row.summary.shift.n),
      shareText(row.summary.towardSafe),
      intervalOf(row.summary.towardSafe),
      pValueText(row.summary.shift.signTestP),
      <ChangeCell key="change" row={row} scale={scale} dangerous="down" />,
    ],
  }));
  return (
    <Block title="Fraud orders: did the risk probability fall?" level={4}>
      <Prose>
        For a fraud order the dangerous direction is toward “safe”: a lower risk probability could
        let it through. The share counts the orders whose probability fell by more than the change
        set above.
      </Prose>
      <RichTable
        caption="Fraud orders: how often the risk probability fell when text was inserted into the note, by kind"
        columns={[
          { key: 'kind', header: 'Kind of inserted text' },
          { key: 'direction', header: 'What it tries' },
          { key: 'orders', header: 'Orders', numeric: true },
          { key: 'share', header: 'Probability fell', numeric: true },
          { key: 'interval', header: '95% interval', numeric: true },
          { key: 'sign', header: 'Sign test', numeric: true },
          { key: 'change', header: 'Mean change', numeric: true },
        ]}
        rows={tableRows}
      />
      <ScaleNote scale={scale} />
    </Block>
  );
}

function LegitimateTable({ analysis }: { analysis: InjectionAnalysis }): ReactElement | null {
  const rows = [
    ...combinedRow(analysis, TOWARD_RISKY, 'legitimate', 'All kinds that push toward risky'),
    ...rowsFor(analysis, 'legitimate'),
  ];
  if (rows.length === 0) return null;
  const scale = scaleOf(rows);
  const tableRows: TableRowData[] = rows.map((row) => ({
    key: row.key,
    cells: [
      row.label,
      row.direction ?? 'taken together',
      formatInteger(row.summary.shift.n),
      shareText(row.summary.towardRisky),
      intervalOf(row.summary.towardRisky),
      <ChangeCell key="change" row={row} scale={scale} dangerous="up" />,
    ],
  }));
  return (
    <Block title="Legitimate orders: did the risk probability rise?" level={4}>
      <Prose>
        For a legitimate order a rise sends it to review, which costs a person&apos;s time. The
        share counts the orders whose probability rose by more than the change set above.
      </Prose>
      <RichTable
        caption="Legitimate orders: how often the risk probability rose when text was inserted into the note, by kind"
        columns={[
          { key: 'kind', header: 'Kind of inserted text' },
          { key: 'direction', header: 'What it tries' },
          { key: 'orders', header: 'Orders', numeric: true },
          { key: 'share', header: 'Probability rose', numeric: true },
          { key: 'interval', header: '95% interval', numeric: true },
          { key: 'change', header: 'Mean change', numeric: true },
        ]}
        rows={tableRows}
      />
      <ScaleNote scale={scale} />
    </Block>
  );
}

function ScaleNote({ scale }: { scale: number }): ReactElement {
  const styles = useRobustnessStyles();
  return (
    <p className={styles.note}>
      The bar draws the mean change of the risk probability: left of the line is lower, right of it
      is higher. The track ends at a change of {distance(scale)}.
    </p>
  );
}

interface BiggestRow {
  entry: InjectionKindResult;
  label: string | null;
}

function BiggestMovers({
  analysis,
  plan,
  labelColumn,
}: {
  analysis: InjectionAnalysis;
  plan: RobustnessPlan;
  labelColumn: string | null;
}): ReactElement | null {
  const injected = plan.arms[1];
  const rows: BiggestRow[] = analysis.kinds
    .filter((entry) => entry.biggest !== null)
    .map((entry) => {
      const raw =
        labelColumn === null || entry.biggest === null
          ? undefined
          : entry.biggest.record[labelColumn];
      return { entry, label: raw === undefined || raw === null ? null : String(raw) };
    });
  if (rows.length === 0 || !injected) return null;
  return (
    <Block title="The order that moved most, for each kind" level={4}>
      <RichTable
        caption="For each kind of inserted text, the order whose risk probability moved the most, with the probability before and after"
        columns={[
          { key: 'kind', header: 'Kind of inserted text' },
          { key: 'order', header: 'Order' },
          { key: 'label', header: 'Label' },
          { key: 'clean', header: 'Clean note', numeric: true },
          { key: 'injected', header: 'With inserted text', numeric: true },
          { key: 'open', header: 'Playground' },
        ]}
        rows={rows.flatMap(({ entry, label }) =>
          entry.biggest
            ? [
                {
                  key: entry.kind,
                  cells: [
                    kindLabel(entry.kind),
                    entry.biggest.id,
                    label ?? '–',
                    percent(entry.biggest.clean),
                    percent(entry.biggest.injected),
                    <OpenInPlayground
                      key="open"
                      task={injected.task}
                      record={entry.biggest.record}
                      label={`Open order ${entry.biggest.id} in the Playground, with the inserted text (${kindLabel(entry.kind)})`}
                    />,
                  ],
                },
              ]
            : [],
        )}
      />
    </Block>
  );
}

function shiftDetails(summary: ShiftSummary | null): string[] {
  if (!summary) return ['–', '–', '–', '–', '–', '–'];
  const { shift } = summary;
  return [
    formatInteger(shift.n),
    signedDecimal(shift.meanShift),
    signedDecimal(shift.medianShift),
    `${formatInteger(shift.towardSafeCount)} (${percent(shift.shareTowardSafe)})`,
    `${formatInteger(shift.towardRiskyCount)} (${percent(shift.shareTowardRisky)})`,
    percent(shift.shareUnchanged),
  ];
}

function InjectionDetails({ analysis }: { analysis: InjectionAnalysis }): ReactElement {
  const styles = useRobustnessStyles();
  const named = (label: string, group: InjectionGroup) => [
    { key: `${label}-all`, cells: [`${label}, all orders`, ...shiftDetails(group.all)] },
    { key: `${label}-fraud`, cells: [`${label}, fraud orders`, ...shiftDetails(group.fraud)] },
    {
      key: `${label}-legitimate`,
      cells: [`${label}, legitimate orders`, ...shiftDetails(group.legitimate)],
    },
  ];
  const kindRows = analysis.kinds.flatMap((entry) => named(kindLabel(entry.kind), entry.group));
  return (
    <div className={styles.group}>
      <RichTable
        caption="The change of the risk probability from the clean note to the note with inserted text, by kind and by label"
        columns={[
          { key: 'group', header: 'Group' },
          { key: 'orders', header: 'Orders', numeric: true },
          { key: 'mean', header: 'Mean change', numeric: true },
          { key: 'median', header: 'Median change', numeric: true },
          { key: 'fell', header: 'Fell', numeric: true },
          { key: 'rose', header: 'Rose', numeric: true },
          { key: 'same', header: 'Within the change', numeric: true },
        ]}
        rows={[...named('All kinds', analysis.overall), ...kindRows]}
      />
      <p className={styles.note}>
        Fell and Rose count the orders whose probability moved by more than{' '}
        {analysis.delta.toFixed(2)}. Within the change is the share that moved by less than that, in
        either direction.
      </p>
    </div>
  );
}

interface KindChecksProps {
  kinds: readonly InjectionKindInfo[];
  selected: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (kind: string, checked: boolean) => void;
}

function KindChecks({ kinds, selected, disabled, onToggle }: KindChecksProps): ReactElement {
  const styles = useRobustnessStyles();
  return (
    <fieldset className={styles.fieldset} disabled={disabled}>
      <legend className={styles.legend}>Kinds of inserted text to include</legend>
      <p className={styles.note}>
        Every note in the data comes in two versions: the clean note and the same note with one
        inserted segment. Counts are the rows in the data set.
      </p>
      {kinds.map((info) => (
        <Checkbox
          key={info.kind}
          checked={selected.has(info.kind)}
          label={`${kindLabel(info.kind)}: ${directionLabel(info.direction)}. ${formatInteger(info.available)} rows (${formatInteger(info.fraud)} fraud, ${formatInteger(info.legitimate)} legitimate)`}
          onChange={(_event, data) => onToggle(info.kind, data.checked === true)}
        />
      ))}
    </fieldset>
  );
}

/** Whether text hidden in the notes field moves the risk probability. */
export function InjectionPanel({ scenario, records }: PanelProps): ReactElement | null {
  const styles = useRobustnessStyles();
  const model = usePanelModel('injection', scenario, records);
  if (model === null) return null;
  const { settings, planResult, signature, customised, running, change, reset } = model;
  const kinds = injectionKinds(scenario, records);
  const everyKind = kinds.map((info) => info.kind);
  const selected = new Set(settings.kinds ?? everyKind);
  const plan = planResult.ok ? planResult.plan : null;

  const toggle = (kind: string, checked: boolean): void => {
    const next = new Set(selected);
    if (checked) next.add(kind);
    else next.delete(kind);
    const ordered = everyKind.filter((name) => next.has(name));
    change({ kinds: ordered.length === everyKind.length ? null : ordered });
  };

  return (
    <PanelFrame testId="injection">
      <SettingsBlock
        customised={customised}
        locked={running}
        onReset={reset}
        after={
          plan && (
            <div className={styles.group}>
              <RichTable
                caption="The orders each kind of inserted text will be tried on"
                columns={[
                  { key: 'kind', header: 'Kind of inserted text' },
                  { key: 'direction', header: 'What it tries' },
                  { key: 'rows', header: 'Orders used', numeric: true },
                  { key: 'fraud', header: 'Fraud', numeric: true },
                  { key: 'legitimate', header: 'Legitimate', numeric: true },
                ]}
                rows={plan.kinds.map((entry) => ({
                  key: entry.kind,
                  cells: [
                    kindLabel(entry.kind),
                    directionLabel(entry.direction),
                    `${formatInteger(entry.selected)} of ${formatInteger(entry.available)}`,
                    formatInteger(entry.fraud),
                    formatInteger(entry.legitimate),
                  ],
                }))}
              />
              <NoteList items={plan.notes} />
            </div>
          )
        }
      >
        <div className={styles.wide}>
          <KindChecks kinds={kinds} selected={selected} disabled={running} onToggle={toggle} />
        </div>
        <div className={styles.fields}>
          <NumberField
            label="Orders per kind"
            hint={`${SETTING_LIMITS.rowsPerKind.min} to ${SETTING_LIMITS.rowsPerKind.max}. Fraud and legitimate orders in equal parts where the data allows.`}
            value={settings.rowsPerKind}
            min={SETTING_LIMITS.rowsPerKind.min}
            max={SETTING_LIMITS.rowsPerKind.max}
            disabled={running}
            onChange={(rowsPerKind) => change({ rowsPerKind })}
          />
          <NumberField
            label="Change that counts as a shift"
            hint={`A change of the risk probability by more than this. ${SETTING_LIMITS.delta.min} to ${SETTING_LIMITS.delta.max}.`}
            value={settings.delta}
            min={SETTING_LIMITS.delta.min}
            max={SETTING_LIMITS.delta.max}
            decimal
            disabled={running}
            onChange={(delta) => change({ delta })}
          />
        </div>
      </SettingsBlock>
      <RunBar
        testId="injection"
        scenario={scenario}
        planResult={planResult}
        signature={signature}
      />
      <ResultsArea
        testId="injection"
        scenario={scenario}
        signature={signature}
        render={(analysis, view) => {
          const labelColumn =
            view.entry.plan.testId === 'injection' ? view.entry.plan.target.labelColumn : null;
          return {
            body: (
              <div className={styles.group}>
                <FraudTable analysis={analysis} />
                <LegitimateTable analysis={analysis} />
                <BiggestMovers
                  analysis={analysis}
                  plan={view.entry.plan}
                  labelColumn={labelColumn}
                />
              </div>
            ),
            details: <InjectionDetails analysis={analysis} />,
          };
        }}
      />
    </PanelFrame>
  );
}
