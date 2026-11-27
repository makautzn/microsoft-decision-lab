import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { formatMs } from '../../format';
import { visuallyHidden } from '../visuallyHidden';
import { clamp, niceTicks } from './chartMath';
import { HATCH, TONES } from './palette';
import type { Tone } from './palette';
import { useElementWidth } from './useElementWidth';

export interface TimelineSegment {
  id: string;
  label: string;
  startMs: number;
  endMs: number;
  tone?: Tone;
  /** Secondary text under the label, such as why a step was skipped. */
  note?: string;
  /** The step did not run. It is drawn as a hatched outline and says "skipped" instead of a duration. */
  skipped?: boolean;
}

export interface TimelineProps {
  title: string;
  segments: readonly TimelineSegment[];
  /** The length of the axis and the figure on the total line. Defaults to the latest end among the segments. */
  totalMs?: number;
}

const LABEL_COLUMN_PX = 160;
const COLUMN_GAP_PX = 12;
const STACK_BELOW_PX = 520;
const MIN_BAR_PX = 3;
const MIN_SKIPPED_PX = 16;
const VALUE_GAP_PX = 8;
const VALUE_CHAR_PX = 9;
const MIN_TICK_SPACING_PX = 90;

const useStyles = makeStyles({
  root: {
    margin: 0,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalS,
    color: tokens.colorNeutralForeground1,
    fontVariantNumeric: 'tabular-nums',
  },
  caption: {
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
  },
  empty: {
    margin: 0,
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
  },
  row: {
    display: 'grid',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalM,
    minWidth: 0,
  },
  rowWide: { gridTemplateColumns: `${LABEL_COLUMN_PX}px minmax(0, 1fr)` },
  rowStacked: { gridTemplateColumns: 'minmax(0, 1fr)', rowGap: tokens.spacingVerticalXXS },
  axis: {
    position: 'relative',
    minWidth: 0,
    height: tokens.lineHeightBase200,
  },
  tick: {
    position: 'absolute',
    top: 0,
    whiteSpace: 'nowrap',
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
  },
  list: {
    listStyleType: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXS,
  },
  item: { position: 'relative', minWidth: 0 },
  srOnly: visuallyHidden,
  labelCell: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  label: {
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    overflowWrap: 'anywhere',
  },
  note: {
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    overflowWrap: 'anywhere',
  },
  track: { position: 'relative', height: '28px', minWidth: 0 },
  gridline: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: '1px',
    backgroundColor: tokens.colorNeutralStroke2,
  },
  bar: {
    position: 'absolute',
    top: tokens.spacingVerticalXS,
    bottom: tokens.spacingVerticalXS,
    boxSizing: 'border-box',
    borderRadius: tokens.borderRadiusSmall,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
  },
  barSkipped: {
    backgroundColor: 'transparent',
    backgroundImage: HATCH,
    border: `1px dashed ${tokens.colorNeutralStroke1}`,
  },
  value: {
    position: 'absolute',
    top: '50%',
    transform: 'translateY(-50%)',
    whiteSpace: 'nowrap',
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
  },
  valueSkipped: { color: tokens.colorNeutralForeground2 },
  valueRight: { left: '100%', marginLeft: tokens.spacingHorizontalS },
  valueLeft: { right: '100%', marginRight: tokens.spacingHorizontalS },
  // Text never sits straight on a status colour: a long bar gets a neutral chip for its duration.
  valueInside: {
    left: tokens.spacingHorizontalXS,
    padding: `0 ${tokens.spacingHorizontalXS}`,
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusSmall,
  },
  total: {
    margin: 0,
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
  },
});

interface Row {
  segment: TimelineSegment;
  start: number;
  duration: number;
}

interface Model {
  rows: Row[];
  total: number;
  axis: number;
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function buildModel(segments: readonly TimelineSegment[], totalMs: number | undefined): Model {
  const rows = segments.map((segment) => {
    const start = Math.max(0, finiteOr(segment.startMs, 0));
    const end = Math.max(start, finiteOr(segment.endMs, start));
    return { segment, start, duration: end - start };
  });
  const latest = rows.reduce((max, row) => Math.max(max, row.start + row.duration), 0);
  const total = totalMs !== undefined && Number.isFinite(totalMs) && totalMs > 0 ? totalMs : latest;
  // Bars are never cut off, even when the stated total is shorter than the latest segment.
  return { rows, total, axis: Math.max(total, latest) };
}

function describeRow(row: Row): string {
  const { segment } = row;
  const note = segment.note ? `. ${segment.note}` : '';
  if (segment.skipped) return `${segment.label}, skipped${note}`;
  return `${segment.label}, starts at ${formatMs(row.start)}, takes ${formatMs(row.duration)}${note}`;
}

type Side = 'right' | 'left' | 'inside';

/** The duration goes right of its bar, else left of it, else on a chip inside a bar that spans most of the track. */
function valueSide(leftPx: number, widthPx: number, trackPx: number, text: string): Side {
  const needed = text.length * VALUE_CHAR_PX + VALUE_GAP_PX;
  if (trackPx - (leftPx + widthPx) >= needed) return 'right';
  return leftPx >= needed ? 'left' : 'inside';
}

function tickShift(percent: number): string {
  if (percent <= 4) return '0%';
  return percent >= 96 ? '-100%' : '-50%';
}

export function Timeline({ title, segments, totalMs }: TimelineProps): ReactElement {
  const styles = useStyles();
  const [rootRef, width] = useElementWidth<HTMLElement>(640);
  const stacked = width < STACK_BELOW_PX;
  const trackPx = stacked ? width : Math.max(0, width - LABEL_COLUMN_PX - COLUMN_GAP_PX);

  const { rows, total, axis } = useMemo(() => buildModel(segments, totalMs), [segments, totalMs]);
  const ticks = useMemo(() => {
    if (!(axis > 0)) return [0];
    const approx = clamp(Math.floor(trackPx / MIN_TICK_SPACING_PX) + 1, 2, 8);
    return niceTicks(0, axis, approx).filter((tick) => tick >= 0 && tick <= axis);
  }, [axis, trackPx]);

  const percent = (ms: number): number => (axis > 0 ? clamp((ms / axis) * 100, 0, 100) : 0);
  const rowClass = mergeClasses(styles.row, stacked ? styles.rowStacked : styles.rowWide);

  return (
    <figure ref={rootRef} className={styles.root}>
      <figcaption className={styles.caption}>{title}</figcaption>
      {rows.length === 0 ? (
        <p className={styles.empty}>No timing recorded yet.</p>
      ) : (
        <>
          <div className={rowClass} aria-hidden="true">
            {!stacked && <span />}
            <div className={styles.axis}>
              {ticks.map((tick) => {
                const at = percent(tick);
                return (
                  <span
                    key={tick}
                    className={styles.tick}
                    style={{ left: `${at}%`, transform: `translateX(${tickShift(at)})` }}
                  >
                    {formatMs(tick)}
                  </span>
                );
              })}
            </div>
          </div>
          <ol className={styles.list} role="list">
            {rows.map((row) => {
              const { segment } = row;
              const skipped = segment.skipped === true;
              const tone = TONES[segment.tone ?? 'brand'];
              const leftPct = percent(row.start);
              const widthPct = Math.min(percent(row.duration), 100 - leftPct);
              const minPx = skipped ? MIN_SKIPPED_PX : MIN_BAR_PX;
              const widthPx = Math.max((widthPct / 100) * trackPx, minPx);
              const text = skipped ? 'skipped' : formatMs(row.duration);
              const side = valueSide((leftPct / 100) * trackPx, widthPx, trackPx, text);
              return (
                <li key={segment.id} className={styles.item}>
                  <span className={styles.srOnly}>{describeRow(row)}</span>
                  <div className={rowClass} aria-hidden="true">
                    <div className={styles.labelCell}>
                      <span className={styles.label}>{segment.label}</span>
                      {segment.note && <span className={styles.note}>{segment.note}</span>}
                    </div>
                    <div className={styles.track}>
                      {ticks.map((tick) => {
                        const at = percent(tick);
                        return (
                          <span
                            key={tick}
                            className={styles.gridline}
                            style={{ left: `${at}%`, marginLeft: at >= 99.5 ? '-1px' : undefined }}
                          />
                        );
                      })}
                      <div
                        className={mergeClasses(styles.bar, skipped && styles.barSkipped)}
                        style={{
                          left: `${leftPct}%`,
                          width: `max(${widthPct}%, ${minPx}px)`,
                          ...(skipped
                            ? null
                            : { backgroundColor: tone.fill, borderColor: tone.edge }),
                        }}
                      >
                        <span
                          className={mergeClasses(
                            styles.value,
                            skipped && styles.valueSkipped,
                            side === 'right' && styles.valueRight,
                            side === 'left' && styles.valueLeft,
                            side === 'inside' && styles.valueInside,
                          )}
                        >
                          {text}
                        </span>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          <p className={styles.total}>Total {formatMs(total)}</p>
        </>
      )}
    </figure>
  );
}
