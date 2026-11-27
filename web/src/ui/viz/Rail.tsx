import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { formatPercent } from '../../format';
import { percentAlong, PROBABILITY_TICKS, thresholdLabelAlignment } from './geometry';
import { TONES, type Tone } from './palette';

export interface RailBand {
  from: number;
  to: number;
  tone: Tone;
  label: string;
}

export interface RailThreshold {
  at: number;
  label: string;
}

export interface RailProps {
  /** The text alternative for the whole drawing. The drawing itself is hidden from assistive technology. */
  summary: string;
  /** Where the answer sits. Omit to draw only the scale. */
  value?: number | null;
  min?: number;
  max?: number;
  ticks?: readonly number[];
  formatTick?: (value: number) => string;
  /** Labeled regions, for example approve, review and hold. When present they replace the filled stretch. */
  bands?: readonly RailBand[];
  threshold?: RailThreshold | null;
  tone?: Tone;
}

const TRACK = 12;
const BAND_TRACK = 26;
// The answer is a needle: a funnel cap above the track, on a 3px stem that crosses it and ends just below.
const NEEDLE_WIDTH = 8;
const NEEDLE_STEM = 3;
const NEEDLE_HEAD = 5;
const NEEDLE_NECK = 2;
const NEEDLE_FOOT = 3;
const NEEDLE_LEFT = (NEEDLE_WIDTH - NEEDLE_STEM) / 2;
const NEEDLE_RIGHT = NEEDLE_LEFT + NEEDLE_STEM;
const NEEDLE_CLIP = [
  '0 0',
  `${NEEDLE_WIDTH}px 0`,
  `${NEEDLE_RIGHT}px ${NEEDLE_HEAD}px`,
  `${NEEDLE_RIGHT}px 100%`,
  `${NEEDLE_LEFT}px 100%`,
  `${NEEDLE_LEFT}px ${NEEDLE_HEAD}px`,
].join(', ');
// Room above the track for the cap, and with a threshold also for its 16px label and a gap under it.
const NEEDLE_ZONE = NEEDLE_HEAD + NEEDLE_NECK + 1;
const THRESHOLD_ZONE = 28;

const useStyles = makeStyles({
  root: { position: 'relative', width: '100%', minWidth: 0 },
  plot: { position: 'relative' },
  track: {
    position: 'absolute',
    left: 0,
    right: 0,
    boxSizing: 'border-box',
    overflow: 'hidden',
    backgroundColor: tokens.colorNeutralBackground5,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    transitionProperty: 'width',
    transitionDuration: '420ms',
    transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
  },
  band: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxSizing: 'border-box',
    minWidth: 0,
    paddingInline: tokens.spacingHorizontalXS,
    borderLeft: `1px solid ${tokens.colorNeutralBackground1}`,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground1,
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
    overflow: 'hidden',
  },
  needle: {
    position: 'absolute',
    width: `${NEEDLE_WIDTH}px`,
    backgroundColor: 'currentColor',
    clipPath: `polygon(${NEEDLE_CLIP})`,
    transform: 'translateX(-50%)',
    transitionProperty: 'left',
    transitionDuration: '420ms',
    transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
    '@media (forced-colors: active)': { forcedColorAdjust: 'none', backgroundColor: 'CanvasText' },
  },
  threshold: {
    position: 'absolute',
    width: '2px',
    marginLeft: '-1px',
    backgroundColor: tokens.colorNeutralForeground1,
  },
  thresholdLabel: {
    position: 'absolute',
    top: 0,
    whiteSpace: 'nowrap',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground2,
  },
  ticks: { position: 'relative', height: '22px', marginTop: tokens.spacingVerticalXS },
  tick: {
    position: 'absolute',
    top: 0,
    paddingTop: '6px',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground3,
    fontVariantNumeric: 'tabular-nums',
    '::before': {
      content: '""',
      position: 'absolute',
      top: 0,
      left: '50%',
      width: '1px',
      height: '4px',
      backgroundColor: tokens.colorNeutralStroke1,
    },
  },
  tickStart: { transform: 'none', '::before': { left: 0 } },
  tickCenter: { transform: 'translateX(-50%)' },
  tickEnd: { transform: 'translateX(-100%)', '::before': { left: 'auto', right: 0 } },
  alignStart: { transform: 'none' },
  alignCenter: { transform: 'translateX(-50%)' },
  alignEnd: { transform: 'translateX(-100%)' },
});

const percent = (value: number): string => `${value}%`;

/**
 * A horizontal 0 to 100% scale with an answer marker, optional threshold and optional labeled bands.
 * It is the lab's recurring graphic: every probability, threshold and policy band is drawn on one.
 */
export function Rail({
  summary,
  value = null,
  min = 0,
  max = 1,
  ticks = PROBABILITY_TICKS,
  formatTick = (tick) => formatPercent(tick, 0),
  bands,
  threshold = null,
  tone = 'brand',
}: RailProps) {
  const styles = useStyles();
  const banded = bands !== undefined && bands.length > 0;
  const trackHeight = banded ? BAND_TRACK : TRACK;
  const trackTop = threshold ? THRESHOLD_ZONE : NEEDLE_ZONE;
  const plotHeight = trackTop + trackHeight + 4;
  const valuePercent = value === null ? null : percentAlong(value, min, max);
  const thresholdPercent = threshold ? percentAlong(threshold.at, min, max) : null;
  const thresholdAlign =
    thresholdPercent === null ? 'center' : thresholdLabelAlignment(thresholdPercent, valuePercent);
  const needleColor = tone === 'neutral' ? tokens.colorNeutralForeground1 : TONES[tone].edge;

  return (
    <div className={styles.root} role="img" aria-label={summary}>
      <div className={styles.plot} style={{ height: plotHeight }}>
        <div
          className={styles.track}
          style={{ top: trackTop, height: trackHeight, borderRadius: trackHeight / 2 }}
        >
          {banded
            ? bands.map((band) => {
                const from = percentAlong(band.from, min, max);
                const to = percentAlong(band.to, min, max);
                return (
                  <div
                    key={`${band.label}-${band.from}`}
                    className={styles.band}
                    style={{
                      left: percent(from),
                      width: percent(Math.max(0, to - from)),
                      backgroundColor: TONES[band.tone].fill,
                    }}
                    title={band.label}
                  >
                    {band.label}
                  </div>
                );
              })
            : valuePercent !== null && (
                <div
                  className={styles.fill}
                  style={{ width: percent(valuePercent), backgroundColor: TONES[tone].fill }}
                />
              )}
        </div>

        {threshold && thresholdPercent !== null && (
          <>
            <div
              className={styles.threshold}
              style={{
                left: percent(thresholdPercent),
                top: trackTop - 5,
                height: trackHeight + 10,
              }}
            />
            <span
              className={mergeClasses(
                styles.thresholdLabel,
                thresholdAlign === 'start' && styles.alignStart,
                thresholdAlign === 'center' && styles.alignCenter,
                thresholdAlign === 'end' && styles.alignEnd,
              )}
              style={{ left: percent(thresholdPercent) }}
            >
              {threshold.label}
            </span>
          </>
        )}

        {valuePercent !== null && (
          <div
            className={styles.needle}
            style={{
              left: percent(valuePercent),
              top: trackTop - NEEDLE_HEAD - NEEDLE_NECK,
              height: NEEDLE_HEAD + NEEDLE_NECK + trackHeight + NEEDLE_FOOT,
              color: needleColor,
            }}
          />
        )}
      </div>

      <div className={styles.ticks} aria-hidden="true">
        {ticks.map((tick) => {
          const at = percentAlong(tick, min, max);
          return (
            <span
              key={tick}
              className={mergeClasses(
                styles.tick,
                at <= 0 ? styles.tickStart : at >= 100 ? styles.tickEnd : styles.tickCenter,
              )}
              style={{ left: percent(at) }}
            >
              {formatTick(tick)}
            </span>
          );
        })}
      </div>
    </div>
  );
}
