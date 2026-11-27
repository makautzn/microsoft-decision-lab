import { Button, Field, Input, mergeClasses, useId } from '@fluentui/react-components';
import { useLayoutEffect, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { requestForRecord, stateForRecord } from '@shared/index';
import type { DatasetRecord, EvalTask } from '@shared/index';
import { addRun, useRunStore } from '../../eval/runStore';
import { useShell } from '../../shell/ShellContext';
import { useAnnouncer } from '../../ui/Announcer';
import { TONES } from '../../ui/viz/palette';
import type { Tone } from '../../ui/viz/palette';
import { useElementWidth } from '../../ui/viz/useElementWidth';
import { loadRequest } from '../playground/playgroundStore';
import type { ArmOutcome } from './runPlan';
import { useRobustnessStyles } from './styles';

/** A heading with what belongs under it. Level three sits under the level-two heading of the test. */
export function Block({
  title,
  level = 3,
  children,
}: {
  title: string;
  level?: 3 | 4;
  children: ReactNode;
}): ReactElement {
  const styles = useRobustnessStyles();
  const Heading = level === 3 ? 'h3' : 'h4';
  return (
    <div className={styles.group}>
      <Heading className={level === 3 ? styles.h3 : styles.h4}>{title}</Heading>
      {children}
    </div>
  );
}

export function Prose({ children }: { children: ReactNode }): ReactElement {
  const styles = useRobustnessStyles();
  return <p className={styles.prose}>{children}</p>;
}

export function NoteList({ items }: { items: readonly string[] }): ReactElement | null {
  const styles = useRobustnessStyles();
  if (items.length === 0) return null;
  return (
    <ul className={styles.list}>
      {items.map((item, index) => (
        <li key={`${index}:${item}`}>{item}</li>
      ))}
    </ul>
  );
}

/** Raw numbers and the like, closed until asked for. */
export function Disclosure({
  summary,
  children,
}: {
  summary: string;
  children: ReactNode;
}): ReactElement {
  const styles = useRobustnessStyles();
  return (
    <details className={styles.disclosure}>
      <summary className={styles.summary}>{summary}</summary>
      <div className={styles.disclosureBody}>{children}</div>
    </details>
  );
}

export interface TableColumn {
  key: string;
  header: string;
  /** Right-aligned, for numbers. */
  numeric?: boolean | undefined;
}

export interface TableRowData {
  key: string;
  /** One node per column. The first is the row header. */
  cells: readonly ReactNode[];
}

export interface RichTableProps {
  /** The name of the table for assistive technology; also shown when `showCaption` is set. */
  caption: string;
  columns: readonly TableColumn[];
  rows: readonly TableRowData[];
  showCaption?: boolean | undefined;
}

/**
 * A table whose cells can hold more than text. It scrolls sideways inside its own frame when it is wider than
 * the page, and only then becomes a focusable region, so a keyboard can reach what is off screen.
 */
export function RichTable({
  caption,
  columns,
  rows,
  showCaption = false,
}: RichTableProps): ReactElement {
  const styles = useRobustnessStyles();
  const captionId = useId('robustness-table');
  const [frameRef, width] = useElementWidth<HTMLDivElement>();
  const [scrolls, setScrolls] = useState(false);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (frame) setScrolls(frame.scrollWidth > frame.clientWidth + 1);
  }, [frameRef, width, rows, columns]);

  return (
    <div
      ref={frameRef}
      className={styles.scroller}
      role={scrolls ? 'region' : undefined}
      tabIndex={scrolls ? 0 : undefined}
      aria-labelledby={scrolls ? captionId : undefined}
    >
      <table className={mergeClasses(styles.table, 'num')}>
        <caption id={captionId} className={showCaption ? styles.caption : styles.srOnly}>
          {caption}
        </caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={mergeClasses(
                  styles.headCell,
                  column.numeric ? styles.numeric : undefined,
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              {columns.map((column, index) => {
                const content = row.cells[index] ?? null;
                return index === 0 ? (
                  <th key={column.key} scope="row" className={styles.cell}>
                    {content}
                  </th>
                ) : (
                  <td
                    key={column.key}
                    className={mergeClasses(
                      styles.cell,
                      column.numeric ? styles.numeric : undefined,
                    )}
                  >
                    {content}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface Fact {
  term: string;
  value: ReactNode;
  note?: string | undefined;
}

/** A few labelled values side by side, wrapping onto more lines on a narrow screen. */
export function FactList({ facts }: { facts: readonly Fact[] }): ReactElement {
  const styles = useRobustnessStyles();
  return (
    <dl className={styles.facts}>
      {facts.map((fact) => (
        <div key={fact.term} className={styles.fact}>
          <dt className={styles.term}>{fact.term}</dt>
          <dd className={styles.value}>{fact.value}</dd>
          {fact.note ? <dd className={styles.factNote}>{fact.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

/**
 * A bar that grows left of its centre line for a negative value and right of it for a positive one. It is a
 * picture of the number printed next to it, so it is hidden from assistive technology.
 */
export function InlineBar({
  value,
  max,
  tone,
}: {
  value: number;
  max: number;
  tone: Tone;
}): ReactElement {
  const styles = useRobustnessStyles();
  const share = max > 0 && value !== 0 ? Math.max(1, Math.min(1, Math.abs(value) / max) * 50) : 0;
  const left = value < 0 ? 50 - share : 50;
  return (
    <span className={styles.track} aria-hidden="true">
      <span className={styles.axis} />
      <span
        className={styles.fill}
        style={{ left: `${left}%`, width: `${share}%`, backgroundColor: TONES[tone].fill }}
      />
    </span>
  );
}

function readNumber(text: string, min: number, max: number, decimal: boolean): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return null;
  if (!decimal && !Number.isInteger(parsed)) return null;
  return parsed;
}

export interface NumberFieldProps {
  label: string;
  hint?: string | undefined;
  value: number;
  min: number;
  max: number;
  /** Allows a fraction, such as 0.1. */
  decimal?: boolean | undefined;
  disabled?: boolean | undefined;
  onChange: (value: number) => void;
}

/**
 * A number typed as text. A value that is not allowed is flagged while it is typed and is not passed on; when the
 * field is left, it shows the last good value again.
 */
export function NumberField({
  label,
  hint,
  value,
  min,
  max,
  decimal = false,
  disabled,
  onChange,
}: NumberFieldProps): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(value);
  const invalid = draft !== null && readNumber(draft, min, max, decimal) === null;
  return (
    <Field
      label={label}
      hint={invalid ? undefined : hint}
      validationState={invalid ? 'error' : 'none'}
      validationMessage={
        invalid
          ? `Enter ${decimal ? 'a number' : 'a whole number'} from ${min} to ${max}.`
          : undefined
      }
    >
      <Input
        value={text}
        inputMode={decimal ? 'decimal' : 'numeric'}
        autoComplete="off"
        disabled={disabled}
        onChange={(_event, data) => {
          setDraft(data.value);
          const next = readNumber(data.value, min, max, decimal);
          if (next !== null) onChange(next);
        }}
        onBlur={() => setDraft(null)}
      />
    </Field>
  );
}

/** Sends one order to the Playground, with the instructions and the options of the arm that produced it. */
export function OpenInPlayground({
  task,
  record,
  label,
}: {
  task: EvalTask;
  record: DatasetRecord;
  /** Names the order for assistive technology, for example "Open order 12 in the Playground". */
  label: string;
}): ReactElement {
  const { navigate } = useShell();
  return (
    <Button
      size="small"
      appearance="subtle"
      aria-label={label}
      onClick={() => {
        const { state } = stateForRecord(task, record);
        loadRequest(requestForRecord(task, state), null);
        navigate('playground');
      }}
    >
      Open in Playground
    </Button>
  );
}

/**
 * Lets the person keep a variant as a run in the Runs list. Nothing is added by itself: the list keeps eight, and
 * a test makes several runs.
 */
export function SaveRuns({
  testLabel,
  scenarioId,
  arms,
}: {
  testLabel: string;
  scenarioId: string;
  arms: readonly ArmOutcome[];
}): ReactElement | null {
  const styles = useRobustnessStyles();
  const { runs } = useRunStore();
  const { region, announce } = useAnnouncer();
  const saved = new Set(runs.map((run) => run.id));
  const rows = arms.flatMap((arm) => (arm.run ? [{ arm, run: arm.run }] : []));
  if (rows.length === 0) return null;

  return (
    <div className={styles.group}>
      <p className={styles.note}>
        Each variant is a run of its own. Save the ones you want to look at in Runs, where they can
        be compared or exported. The Runs list keeps the newest eight.
      </p>
      <RichTable
        caption="Variants of this test that can be saved as runs"
        columns={[
          { key: 'arm', header: 'Variant' },
          { key: 'answered', header: 'Orders answered', numeric: true },
          { key: 'save', header: 'Runs' },
        ]}
        rows={rows.map(({ arm, run }) => {
          const isSaved = saved.has(run.id);
          const answered = run.rows.filter((row) => row.error === undefined).length;
          return {
            key: arm.armId,
            cells: [
              arm.label,
              `${answered} of ${run.rows.length}`,
              <Button
                key="save"
                size="small"
                appearance="secondary"
                disabledFocusable={isSaved}
                aria-label={`${isSaved ? 'Saved to Runs' : 'Save to Runs'}: ${arm.label}`}
                onClick={() => {
                  if (isSaved) return;
                  addRun({
                    ...run,
                    label: `${testLabel}: ${arm.label} (${scenarioId})`.slice(0, 200),
                    notes: `From the Robustness tab, test "${testLabel}", variant "${arm.label}".`,
                  });
                  announce(`Saved ${arm.label} to Runs.`);
                }}
              >
                {isSaved ? 'Saved to Runs' : 'Save to Runs'}
              </Button>,
            ],
          };
        })}
      />
      {region}
    </div>
  );
}
