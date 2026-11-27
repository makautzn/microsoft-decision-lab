import { useLayoutEffect, useState, type ReactElement, type ReactNode } from 'react';
import { mergeClasses, useId } from '@fluentui/react-components';
import { useElementWidth } from '../../ui/viz/useElementWidth';
import { useHybridStyles } from './styles';

export interface TableColumn {
  header: string;
  /** Figures line up on the right and use tabular digits. */
  numeric?: boolean;
}

export interface TableRowData {
  key: string;
  /** The first cell is the row's header. */
  cells: readonly ReactNode[];
}

export interface TableData {
  /** Names the table. It is read out, and not drawn. */
  caption: string;
  columns: readonly TableColumn[];
  rows: readonly TableRowData[];
}

/**
 * A table whose first cell in each row is its header. The frame only becomes a focusable region when the table is
 * wider than the space it has, so a table that fits is not a landmark and not an extra stop for the keyboard.
 */
export function DataTable({ table }: { table: TableData }): ReactElement {
  const styles = useHybridStyles();
  const captionId = useId('hybrid-table');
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
        <caption id={captionId} className={styles.srOnly}>
          {table.caption}
        </caption>
        <thead>
          <tr>
            {table.columns.map((column, index) => (
              <th
                key={`${index}:${column.header}`}
                scope="col"
                className={
                  column.numeric === true
                    ? mergeClasses(styles.headCell, styles.headCellNum, 'num')
                    : styles.headCell
                }
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.key} className={styles.row}>
              {row.cells.map((cell, index) =>
                index === 0 ? (
                  <th key={index} scope="row" className={styles.rowHead}>
                    {cell}
                  </th>
                ) : (
                  <td key={index} className={mergeClasses(styles.cell, 'num')}>
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
