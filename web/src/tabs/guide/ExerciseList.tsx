import type { ReactElement } from 'react';
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { EXERCISES, groupExercises } from './exercises';
import { ExerciseItem } from './ExerciseItem';
import { progressLabel } from './progress';
import { Section } from './Section';
import { useGuideStyles } from './styles';
import { useProgress } from './useProgress';

const EXERCISE_IDS = EXERCISES.map((exercise) => exercise.id);
const GROUPS = groupExercises();

const useStyles = makeStyles({
  tally: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalL,
    rowGap: tokens.spacingVerticalS,
  },
  count: {
    margin: 0,
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXL,
    margin: 0,
    // The native numbers are the only numbering. Measured in ch so the room for them follows the type size.
    paddingLeft: '4ch',
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
  },
});

export function ExerciseList(): ReactElement {
  const guide = useGuideStyles();
  const styles = useStyles();
  const progress = useProgress(EXERCISE_IDS);
  const marked = new Set(progress.done);
  return (
    <Section title="Exercises">
      <p className={guide.prose}>
        Work through them in order or out of order. Each one opens the right tab; come back here to
        mark it done.
      </p>
      <div className={styles.tally}>
        <p role="status" className={styles.count}>
          {progressLabel(progress.done.length, EXERCISE_IDS.length)}
        </p>
        <Button disabledFocusable={progress.done.length === 0} onClick={progress.reset}>
          Reset progress
        </Button>
      </div>
      <p className={guide.note}>
        {progress.saved
          ? 'Progress is saved in this browser.'
          : 'This browser is not saving progress, so it will be lost when you leave this page.'}
      </p>
      {GROUPS.map((group) => (
        <div key={group.group} className={guide.stack}>
          <h3 className={guide.subhead}>{group.label}</h3>
          <ol className={styles.list} start={group.items[0]?.number}>
            {group.items.map(({ exercise, number }) => (
              <ExerciseItem
                key={exercise.id}
                exercise={exercise}
                number={number}
                checked={marked.has(exercise.id)}
                onCheckedChange={(checked) => progress.mark(exercise.id, checked)}
              />
            ))}
          </ol>
        </div>
      ))}
    </Section>
  );
}
