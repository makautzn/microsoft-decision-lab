import { useMemo, type ReactElement } from 'react';
import { Field, Select } from '@fluentui/react-components';
import type { Noun } from '../../eval/results/text';
import { formatInteger, plural } from '../../format';
import { SMALL_GROUP_ROWS } from './defaults';
import { DataTable, type TableData } from './DataTable';
import { Section } from './Section';
import {
  CHECK_BEFORE_SETTING,
  GAP_CAUSE_NOTE,
  MAX_SLICE_ROWS,
  type SliceTable,
} from './sliceBands';
import { usePolicyStyles } from './styles';
import { percentText } from './text';

export interface SlicesTableProps {
  /** The slice columns of the task. */
  columns: readonly string[];
  /** The column the table breaks down by; null when the task has none. */
  column: string | null;
  onColumn: (column: string) => void;
  table: SliceTable | null;
  noun: Noun;
}

function tableOf(table: SliceTable, noun: Noun, noteClass: string): TableData {
  return {
    caption: `What the bands do to each ${table.column} group, on the scored ${noun.many} in this run at your costs`,
    columns: [
      { header: table.column },
      { header: `Scored ${noun.many}`, numeric: true },
      { header: 'Share sent to review', numeric: true },
      { header: 'Share held', numeric: true },
      { header: 'Fraud caught', numeric: true },
      { header: `Legitimate ${noun.many} held`, numeric: true },
    ],
    rows: table.rows.map((row) => ({
      key: row.label,
      cells: [
        <>
          {row.label}
          {row.notes.length > 0 && <div className={noteClass}>{row.notes.join('. ')}</div>}
        </>,
        formatInteger(row.scored),
        percentText(row.reviewShare, 1),
        percentText(row.holdShare, 1),
        row.fraudCaught === null ? 'No fraud' : percentText(row.fraudCaught, 0),
        row.legitimateHeld === null
          ? `No legitimate ${noun.many}`
          : percentText(row.legitimateHeld, 1),
      ],
    })),
  };
}

/** What the same bands do to each group of one column, so a gap in who gets reviewed or held is seen before the threshold is set. */
export function SlicesTable({
  columns,
  column,
  onColumn,
  table,
  noun,
}: SlicesTableProps): ReactElement {
  const styles = usePolicyStyles();
  const noteClass = styles.note;
  const data = useMemo(
    () => (table ? tableOf(table, noun, noteClass) : null),
    [table, noun, noteClass],
  );
  return (
    <Section title="Who is flagged">
      <p className={styles.prose}>{CHECK_BEFORE_SETTING}</p>
      {columns.length === 0 || column === null ? (
        <p className={styles.prose}>
          This task has no group columns, so there is nothing to break the result down by. Add slice
          columns to the task in the Evaluate tab to see who is flagged.
        </p>
      ) : (
        <>
          {columns.length > 1 ? (
            <div className={styles.fields}>
              <Field label="Break down by">
                <Select value={column} onChange={(_event, picked) => onColumn(picked.value)}>
                  {columns.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : (
            <p className={styles.note}>Grouped by {column}.</p>
          )}
          {table && data ? (
            <>
              <ul className={styles.list}>
                {table.findings.map((finding) => (
                  <li key={finding}>{finding}</li>
                ))}
              </ul>
              <DataTable table={data} />
              {table.smallGroups > 0 && (
                <p className={styles.note}>
                  Groups with fewer than {SMALL_GROUP_ROWS} scored {noun.many} are marked small
                  group. Their shares move a lot with a few {noun.many}, so they are left out of the
                  comparison above.
                </p>
              )}
              {table.hidden > 0 && (
                <p className={styles.note}>
                  {plural(table.hidden, 'smaller group is', 'smaller groups are')} not shown. The
                  largest {MAX_SLICE_ROWS} are listed.
                </p>
              )}
              <p className={styles.note}>{GAP_CAUSE_NOTE}</p>
            </>
          ) : (
            <p className={styles.prose}>
              This breakdown needs both fraud and legitimate {noun.many} in the run.
            </p>
          )}
        </>
      )}
    </Section>
  );
}
