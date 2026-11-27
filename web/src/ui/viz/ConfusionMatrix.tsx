import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { useLayoutEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { formatInteger, formatPercent } from '../../format';
import { TONES } from './palette';
import { useElementWidth } from './useElementWidth';

export interface ConfusionMatrixProps {
  /** A small visible caption above the table. */
  title: string;
  labels: readonly string[];
  /** counts[actual][predicted] */
  counts: readonly (readonly number[])[];
  /** With two labels and no cellCaptions, names the cells true/false positive/negative for this class. */
  positiveIndex?: number;
  /** 'row' (default) adds each cell's share of its actual class under the count. 'none' shows counts only. */
  normalize?: 'none' | 'row';
  /** One short caption per cell, such as "True positive". */
  cellCaptions?: readonly (readonly (string | undefined)[])[];
}

const MAX_LABEL_CHARS = 18;
const COMPACT_ABOVE = 8;

const useStyles = makeStyles({
  wrap: {
    minWidth: 0,
    maxWidth: '100%',
    overflow: 'auto',
    ':focus-visible': {
      outline: `2px solid ${tokens.colorStrokeFocus2}`,
      outlineOffset: '2px',
    },
  },
  table: {
    borderCollapse: 'separate',
    borderSpacing: tokens.spacingHorizontalXS,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.colorNeutralForeground1,
  },
  tableCompact: {
    borderSpacing: tokens.spacingHorizontalXXS,
  },
  caption: {
    captionSide: 'top',
    textAlign: 'left',
    paddingBottom: tokens.spacingVerticalS,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  axis: {
    padding: tokens.spacingVerticalXS,
    textAlign: 'center',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground2,
  },
  vertical: {
    display: 'inline-block',
    writingMode: 'vertical-rl',
    transform: 'rotate(180deg)',
  },
  header: {
    padding: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalS}`,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightRegular,
    color: tokens.colorNeutralForeground1,
  },
  headerCompact: {
    padding: tokens.spacingHorizontalXXS,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
  },
  colHeader: {
    textAlign: 'center',
    verticalAlign: 'bottom',
  },
  rowHeader: {
    textAlign: 'right',
    verticalAlign: 'middle',
  },
  label: {
    display: 'inline-block',
    maxWidth: `${MAX_LABEL_CHARS}ch`,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    verticalAlign: 'bottom',
  },
  cell: {
    minWidth: '5rem',
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalS}`,
    textAlign: 'center',
    verticalAlign: 'middle',
    borderRadius: tokens.borderRadiusMedium,
    color: tokens.colorNeutralForeground1,
  },
  cellCompact: {
    minWidth: '2.5rem',
    padding: `${tokens.spacingVerticalXXS} ${tokens.spacingHorizontalXXS}`,
    borderRadius: tokens.borderRadiusSmall,
  },
  count: {
    display: 'block',
    fontSize: tokens.fontSizeBase400,
    lineHeight: tokens.lineHeightBase400,
    fontWeight: tokens.fontWeightSemibold,
  },
  countCompact: {
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
  },
  share: {
    display: 'block',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground1,
  },
  note: {
    display: 'block',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground2,
  },
  empty: {
    margin: 0,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
});

/** "Fraud" reads as "fraud" mid-sentence; "Class A" and "USPS" keep their capitals. */
function inSentence(label: string): string {
  return /^\p{Lu}[^\p{Lu}]*$/u.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label;
}

function binaryCaption(row: number, column: number, positive: number): string {
  const actualPositive = row === positive;
  const predictedPositive = column === positive;
  if (actualPositive) return predictedPositive ? 'True positive' : 'False negative';
  return predictedPositive ? 'False positive' : 'True negative';
}

function cellCount(counts: ConfusionMatrixProps['counts'], row: number, column: number): number {
  const value = counts[row]?.[column];
  return value !== undefined && Number.isFinite(value) ? value : 0;
}

/** Correct cells are tinted green, mistakes amber, stronger the larger their share of the actual class (8% to 48%). */
function tint(correct: boolean, share: number): string {
  const fill = correct ? TONES.positive.fill : TONES.caution.fill;
  return `color-mix(in srgb, ${fill} ${(8 + 40 * share).toFixed(1)}%, transparent)`;
}

function Label({ text, className }: { text: string; className: string }): ReactElement {
  return (
    <span className={className} title={text.length > MAX_LABEL_CHARS ? text : undefined}>
      {text}
    </span>
  );
}

export function ConfusionMatrix({
  title,
  labels,
  counts,
  positiveIndex,
  normalize = 'row',
  cellCaptions,
}: ConfusionMatrixProps): ReactElement {
  const styles = useStyles();
  const [wrapRef, width] = useElementWidth<HTMLDivElement>(640);
  const [overflows, setOverflows] = useState(false);
  const size = labels.length;
  const compact = size > COMPACT_ABOVE;

  const totals = useMemo(
    () =>
      labels.map((_label, row) => {
        let sum = 0;
        for (let column = 0; column < size; column += 1) sum += cellCount(counts, row, column);
        return sum;
      }),
    [labels, counts, size],
  );

  // The table can be wider than a narrow screen even with few classes, so scrolling is offered whenever it is needed.
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (wrap) setOverflows(wrap.scrollWidth > wrap.clientWidth + 1);
  }, [wrapRef, width, labels, counts, normalize, cellCaptions]);

  if (size === 0) {
    return <p className={styles.empty}>No data to show yet.</p>;
  }

  const scrolls = compact || overflows;
  const autoCaptions =
    cellCaptions === undefined && size === 2 && (positiveIndex === 0 || positiveIndex === 1)
      ? positiveIndex
      : null;

  return (
    <div
      ref={wrapRef}
      className={styles.wrap}
      role={scrolls ? 'region' : undefined}
      tabIndex={scrolls ? 0 : undefined}
      aria-label={scrolls ? `${title}, table that scrolls sideways` : undefined}
    >
      <table className={mergeClasses(styles.table, compact && styles.tableCompact)}>
        <caption className={styles.caption}>{title}</caption>
        <thead>
          <tr>
            <td rowSpan={2} colSpan={2} />
            <th scope="colgroup" colSpan={size} className={styles.axis}>
              Predicted
            </th>
          </tr>
          <tr>
            {labels.map((label, column) => (
              <th
                key={column}
                scope="col"
                className={mergeClasses(
                  styles.header,
                  styles.colHeader,
                  compact && styles.headerCompact,
                )}
              >
                <Label text={label} className={styles.label} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((rowLabel, row) => {
            const total = totals[row] ?? 0;
            return (
              <tr key={row}>
                {row === 0 && (
                  <th scope="rowgroup" rowSpan={size} className={styles.axis}>
                    <span className={styles.vertical}>Actual</span>
                  </th>
                )}
                <th
                  scope="row"
                  className={mergeClasses(
                    styles.header,
                    styles.rowHeader,
                    compact && styles.headerCompact,
                  )}
                >
                  <Label text={rowLabel} className={styles.label} />
                </th>
                {labels.map((columnLabel, column) => {
                  const count = cellCount(counts, row, column);
                  const share = total > 0 ? count / total : 0;
                  const caption = compact
                    ? undefined
                    : autoCaptions !== null
                      ? binaryCaption(row, column, autoCaptions)
                      : cellCaptions?.[row]?.[column];
                  const shareText =
                    normalize === 'none' || (compact && count === 0)
                      ? null
                      : total === 0
                        ? '–'
                        : compact
                          ? formatPercent(share, 0)
                          : `${formatPercent(share, 1)} of actual ${inSentence(rowLabel)}`;
                  const sentence =
                    compact && count > 0
                      ? `Actual ${rowLabel}, predicted ${columnLabel}: ${formatInteger(count)}${
                          normalize === 'none'
                            ? ''
                            : ` (${formatPercent(share, 1)} of actual ${inSentence(rowLabel)})`
                        }`
                      : undefined;
                  return (
                    <td
                      key={column}
                      className={mergeClasses(styles.cell, compact && styles.cellCompact)}
                      style={{ backgroundColor: tint(row === column, share) }}
                      title={sentence}
                    >
                      <span className={mergeClasses(styles.count, compact && styles.countCompact)}>
                        {formatInteger(count)}
                      </span>
                      {shareText !== null && <span className={styles.share}>{shareText}</span>}
                      {caption && <span className={styles.note}>{caption}</span>}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
