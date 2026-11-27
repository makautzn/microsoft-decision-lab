import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import type { ScoreAnswer } from '@shared/index';
import { formatPercent } from '../../format';
import { AnswerFrame } from './AnswerFrame';
import { barPercent, describeScorePosition, scoreRowFraction } from './geometry';
import { TONES } from './palette';

const useStyles = makeStyles({
  body: {
    display: 'grid',
    gridTemplateColumns: '28px minmax(0, 1fr)',
    columnGap: tokens.spacingHorizontalS,
  },
  axis: { position: 'relative' },
  axisLine: {
    position: 'absolute',
    top: tokens.spacingVerticalXXS,
    bottom: tokens.spacingVerticalXXS,
    left: '50%',
    width: '2px',
    marginLeft: '-1px',
    backgroundColor: tokens.colorNeutralStroke2,
  },
  marker: {
    position: 'absolute',
    left: '50%',
    boxSizing: 'border-box',
    width: '18px',
    height: '18px',
    borderRadius: tokens.borderRadiusCircular,
    border: `3px solid ${TONES.brand.edge}`,
    backgroundColor: tokens.colorNeutralBackground1,
    boxShadow: tokens.shadow4,
    transform: 'translate(-50%, -50%)',
    transitionProperty: 'top',
    transitionDuration: '420ms',
    transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
  },
  levels: {
    display: 'grid',
    gridAutoRows: '1fr',
    rowGap: tokens.spacingVerticalXS,
    margin: 0,
    padding: 0,
    listStyleType: 'none',
  },
  level: {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: tokens.spacingVerticalXXS,
    minWidth: 0,
  },
  line: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: tokens.spacingHorizontalM,
  },
  label: {
    minWidth: 0,
    overflowWrap: 'anywhere',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground1,
  },
  index: {
    marginRight: tokens.spacingHorizontalS,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.colorNeutralForeground3,
  },
  percent: {
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
    fontSize: tokens.fontSizeBase300,
    color: tokens.colorNeutralForeground1,
  },
  track: {
    height: '10px',
    overflow: 'hidden',
    borderRadius: tokens.borderRadiusSmall,
    backgroundColor: tokens.colorNeutralBackground5,
  },
  bar: {
    height: '100%',
    borderRadius: tokens.borderRadiusSmall,
    backgroundColor: tokens.colorNeutralForeground4,
    transitionProperty: 'width',
    transitionDuration: '420ms',
    transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
  },
  barNearest: { backgroundColor: TONES.brand.fill },
});

export interface ScoreDistributionProps {
  name: string;
  answer: ScoreAnswer;
  /** Level labels from the question, used when the response carries none. */
  levelLabels?: readonly string[];
}

/**
 * The levels in their own order with the probability on each. The ring on the left rail is the
 * probability-weighted score, so it can sit between two levels.
 */
export function ScoreDistribution({ name, answer, levelLabels = [] }: ScoreDistributionProps) {
  const styles = useStyles();
  const count = Math.max(answer.levels.length, levelLabels.length);
  const levels = Array.from({ length: count }, (_unused, index) => {
    const reported = answer.levels.find((level) => level.index === index);
    return {
      index,
      label: reported?.label ?? levelLabels[index] ?? null,
      probability: reported?.probability ?? null,
    };
  });
  const labels = levels.map((level) => level.label);
  const nearest = Math.round(answer.score);
  const position = describeScorePosition(answer.score, labels);
  const hasProbabilities = levels.some((level) => level.probability !== null);
  const note = [
    position,
    hasProbabilities ? null : 'The service returned no per-level probabilities.',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <AnswerFrame
      name={name}
      value={answer.score.toFixed(2)}
      unit={count > 0 ? `of 0 to ${count - 1}` : undefined}
      note={note || undefined}
    >
      {count > 0 && (
        <div className={styles.body}>
          <div
            className={styles.axis}
            role="img"
            aria-label={`Weighted score ${answer.score.toFixed(2)}. ${position}`}
          >
            <div className={styles.axisLine} />
            <div
              className={styles.marker}
              style={{ top: `${scoreRowFraction(answer.score, count) * 100}%` }}
            />
          </div>
          <ul className={styles.levels} aria-label={`${name}: probability by level`}>
            {levels.map((level) => (
              <li key={level.index} className={styles.level}>
                <div className={styles.line}>
                  <span className={styles.label}>
                    <span className={styles.index}>{level.index}</span>
                    {level.label ?? `Level ${level.index}`}
                  </span>
                  <span className={styles.percent}>
                    {level.probability === null ? '–' : formatPercent(level.probability)}
                  </span>
                </div>
                <div className={styles.track} aria-hidden="true">
                  <div
                    className={mergeClasses(
                      styles.bar,
                      level.index === nearest && styles.barNearest,
                    )}
                    style={{ width: `${barPercent(level.probability ?? 0)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </AnswerFrame>
  );
}
