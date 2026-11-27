import { Label, Slider, mergeClasses, useId } from '@fluentui/react-components';
import { useLayoutEffect, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { useElementWidth } from '../../ui/viz/useElementWidth';
import { useResultStyles } from './styles';
import { formatThreshold } from './text';
import type { Fact, TableView } from './types';
import { snapThreshold } from './viewModel';

/** A titled part of the page: an h3 and what belongs under it. */
export function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
  const styles = useResultStyles();
  const headingId = useId('results-section');
  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.h3}>
        {title}
      </h3>
      {children}
    </section>
  );
}

/** A titled part of a section: an h4 and what belongs under it. It is not a landmark. */
export function Block({ title, children }: { title: string; children: ReactNode }): ReactElement {
  const styles = useResultStyles();
  return (
    <div className={styles.block}>
      <h4 className={styles.h4}>{title}</h4>
      {children}
    </div>
  );
}

export function Prose({
  children,
  strong = false,
}: {
  children: ReactNode;
  strong?: boolean;
}): ReactElement {
  const styles = useResultStyles();
  return <p className={mergeClasses(styles.prose, strong && styles.reading)}>{children}</p>;
}

export function Note({ children }: { children: ReactNode }): ReactElement {
  const styles = useResultStyles();
  return <p className={styles.note}>{children}</p>;
}

/** One small note per entry, or nothing at all when there are none. */
export function Notes({ items }: { items: readonly string[] }): ReactElement | null {
  const styles = useResultStyles();
  if (items.length === 0) return null;
  return (
    <div className={styles.notes}>
      {items.map((item, index) => (
        <p key={`${index}:${item}`} className={styles.note}>
          {item}
        </p>
      ))}
    </div>
  );
}

/** Terms over values in a compact grid. A quiet fact is drawn with less weight than the rest. */
export function Facts({ items }: { items: readonly Fact[] }): ReactElement | null {
  const styles = useResultStyles();
  if (items.length === 0) return null;
  return (
    <dl className={styles.facts}>
      {items.map((item, index) => (
        <div key={`${index}:${item.term}`} className={styles.fact}>
          <dt className={styles.term}>{item.term}</dt>
          <dd
            className={mergeClasses(styles.value, 'num', item.quiet === true && styles.valueQuiet)}
          >
            {item.value}
          </dd>
          {item.note !== undefined && <dd className={styles.factNote}>{item.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

/**
 * A table whose first cell in each row is its header. The caption is read out and, unless `showCaption` is
 * set, shown to nobody else. The frame only becomes a focusable region when the table is wider than the
 * space it has, so a table that fits is not a landmark and not an extra stop for the keyboard.
 */
export function DataTable({
  table,
  showCaption = false,
}: {
  table: TableView;
  showCaption?: boolean;
}): ReactElement {
  const styles = useResultStyles();
  const captionId = useId('results-table');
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
      <table className={mergeClasses(styles.table, 'num')}>
        <caption id={captionId} className={showCaption ? styles.caption : styles.srOnly}>
          {table.caption}
        </caption>
        <thead>
          <tr>
            {table.columns.map((column, index) => (
              <th
                key={`${index}:${column.header}`}
                scope="col"
                className={mergeClasses(styles.headCell, column.numeric === true && styles.numeric)}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, index) => {
                const numeric = table.columns[index]?.numeric === true;
                const className = mergeClasses(
                  styles.cell,
                  numeric && styles.numeric,
                  numeric && styles.numericCell,
                );
                return index === 0 ? (
                  <th key={index} scope="row" className={className}>
                    {cell}
                  </th>
                ) : (
                  <td key={index} className={className}>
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

export interface ThresholdControlProps {
  /** A share between 0 and 1. */
  value: number;
  onChange: (value: number) => void;
}

/** The slider that moves the flag threshold, with its value written out beside it. */
export function ThresholdControl({ value, onChange }: ThresholdControlProps): ReactElement {
  const styles = useResultStyles();
  const sliderId = useId('results-threshold');
  const text = formatThreshold(value);
  return (
    <div className={styles.control}>
      <Label htmlFor={sliderId}>Flag when the probability is at least</Label>
      <div className={styles.sliderRow}>
        <Slider
          id={sliderId}
          className={styles.slider}
          min={0}
          max={1}
          step={0.01}
          value={value}
          aria-valuetext={text}
          onChange={(_event, data) => onChange(snapThreshold(data.value))}
        />
        <span className={mergeClasses(styles.readout, 'num')}>{text}</span>
      </div>
    </div>
  );
}
