import { useLayoutEffect, useState, type ReactElement, type ReactNode } from 'react';
import { makeStyles, mergeClasses, tokens, useId } from '@fluentui/react-components';
import { useElementWidth } from '../../ui/viz/useElementWidth';
import { usePolicyStyles } from './styles';

const useStyles = makeStyles({
  caption: {
    captionSide: 'top',
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
    textAlign: 'left',
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
  },
  right: {
    textAlign: 'right',
  },
  text: {
    textAlign: 'left',
    whiteSpace: 'normal',
  },
});

export interface TableColumn {
  header: string;
  /** Figures line up on the right and use tabular digits. */
  numeric?: boolean;
}

export interface TableRowData {
  key: string;
  cells: readonly ReactNode[];
  /** A totals row is drawn in the heavier weight. */
  total?: boolean;
}

export interface TableData {
  caption: string;
  columns: readonly TableColumn[];
  rows: readonly TableRowData[];
}

export interface DataTableProps {
  table: TableData;
  /** The caption is always read out; it is only shown when this is set. */
  showCaption?: boolean;
}

/**
 * A table whose first cell in each row is its header. The frame only becomes a focusable region when the table is
 * wider than the space it has, so a table that fits is not a landmark and not an extra stop for the keyboard.
 */
export function DataTable({ table, showCaption = false }: DataTableProps): ReactElement {
  const styles = usePolicyStyles();
  const local = useStyles();
  const captionId = useId('policy-table');
  const [frameRef, width] = useElementWidth<HTMLDivElement>();
  const [scrolls, setScrolls] = useState(false);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (frame) setScrolls(frame.scrollWidth > frame.clientWidth + 1);
  }, [frameRef, width, table]);

  return (
    <div
      ref={frameRef}
      className={styles.scroller}
      role={scrolls ? 'region' : undefined}
      tabIndex={scrolls ? 0 : undefined}
      aria-labelledby={scrolls ? captionId : undefined}
    >
      <table className={styles.table}>
        <caption id={captionId} className={showCaption ? local.caption : styles.hidden}>
          {table.caption}
        </caption>
        <thead>
          <tr>
            {table.columns.map((column, index) => (
              <th
                key={`${index}:${column.header}`}
                scope="col"
                className={mergeClasses(
                  styles.headCell,
                  column.numeric === true && 'num',
                  column.numeric === true && local.right,
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr
              key={row.key}
              className={mergeClasses(styles.row, row.total === true && styles.total)}
            >
              {row.cells.map((cell, index) => {
                const numeric = table.columns[index]?.numeric === true;
                return index === 0 ? (
                  <th
                    key={index}
                    scope="row"
                    className={mergeClasses(styles.rowHead, row.total === true && styles.total)}
                  >
                    {cell}
                  </th>
                ) : (
                  <td
                    key={index}
                    className={
                      numeric
                        ? mergeClasses(styles.cell, 'num')
                        : mergeClasses(styles.cell, local.text)
                    }
                  >
                    {cell}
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
