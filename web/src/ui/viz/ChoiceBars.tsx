import { useState } from 'react';
import { Button, makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { CheckmarkCircleFilled } from '@fluentui/react-icons';
import {
  choiceMargin,
  isAbstentionOption,
  rankedOptions,
  topProbability,
  type ChoiceAnswer,
} from '@shared/index';
import { formatPercent } from '../../format';
import { AnswerFrame } from './AnswerFrame';
import { barPercent } from './geometry';
import { HATCH, TONES } from './palette';

const COLLAPSED_ROWS = 10;

const useStyles = makeStyles({
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    margin: 0,
    padding: 0,
    listStyleType: 'none',
  },
  row: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalXXS, minWidth: 0 },
  line: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: tokens.spacingHorizontalM,
  },
  option: {
    minWidth: 0,
    overflowWrap: 'anywhere',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground1,
  },
  selected: { fontWeight: tokens.fontWeightSemibold },
  mark: {
    display: 'inline-block',
    marginRight: tokens.spacingHorizontalXS,
    verticalAlign: '-2px',
    color: TONES.brand.icon,
  },
  tag: {
    marginLeft: tokens.spacingHorizontalS,
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
  },
  percent: {
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
    fontSize: tokens.fontSizeBase300,
    color: tokens.colorNeutralForeground1,
  },
  track: {
    height: '12px',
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
  barSelected: { backgroundColor: TONES.brand.fill },
  barAbstain: {
    backgroundColor: 'transparent',
    backgroundImage: HATCH,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
  },
  more: { alignSelf: 'flex-start' },
});

export interface ChoiceBarsProps {
  name: string;
  answer: ChoiceAnswer;
}

/** Options ranked by probability. The pick is marked with an icon and a bold name, abstentions are hatched and tagged. */
export function ChoiceBars({ name, answer }: ChoiceBarsProps) {
  const styles = useStyles();
  const [expanded, setExpanded] = useState(false);
  const ranked = rankedOptions(answer);
  const shown = expanded ? ranked : ranked.slice(0, COLLAPSED_ROWS);
  const top = topProbability(answer);
  const margin = choiceMargin(answer);
  const noteParts = [
    margin === null ? null : `Lead over the runner-up: ${(margin * 100).toFixed(1)} points.`,
  ];
  if (ranked.length === 0) noteParts.push('The service returned no per-option probabilities.');

  return (
    <AnswerFrame
      name={name}
      value={answer.choice}
      unit={top === null ? undefined : formatPercent(top)}
      note={noteParts.filter(Boolean).join(' ') || undefined}
    >
      <ul className={styles.list} aria-label={`${name}: probability by option`}>
        {shown.map(({ option, probability }) => {
          const picked = option === answer.choice;
          const abstains = isAbstentionOption(option);
          return (
            <li key={option} className={styles.row}>
              <div className={styles.line}>
                <span className={mergeClasses(styles.option, picked && styles.selected)}>
                  {picked && (
                    <CheckmarkCircleFilled
                      className={styles.mark}
                      aria-label="Selected"
                      fontSize={16}
                    />
                  )}
                  {option}
                  {abstains && <span className={styles.tag}>(abstains)</span>}
                </span>
                <span className={styles.percent}>{formatPercent(probability)}</span>
              </div>
              <div className={styles.track} aria-hidden="true">
                <div
                  className={mergeClasses(
                    styles.bar,
                    picked && styles.barSelected,
                    abstains && !picked && styles.barAbstain,
                  )}
                  style={{ width: `${barPercent(probability)}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {ranked.length > COLLAPSED_ROWS && (
        <Button
          className={styles.more}
          size="small"
          appearance="subtle"
          onClick={() => setExpanded((open) => !open)}
        >
          {expanded ? 'Show fewer options' : `Show all ${ranked.length} options`}
        </Button>
      )}
    </AnswerFrame>
  );
}
