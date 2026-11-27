import type { ReactElement } from 'react';
import { Button, Checkbox, makeStyles, tokens } from '@fluentui/react-components';
import { useShell } from '../../shell/ShellContext';
import { exerciseCheckLabel, exerciseLinks, type Exercise } from './exercises';
import { guideHref } from './link';
import { useGuideStyles } from './styles';

const useStyles = makeStyles({
  item: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalS,
    minWidth: 0,
  },
  optional: {
    color: tokens.colorNeutralForeground2,
    fontWeight: tokens.fontWeightRegular,
  },
});

export interface ExerciseItemProps {
  exercise: Exercise;
  /** The position in the whole list. The list supplies the visible number, and this one names the checkbox. */
  number: number;
  checked: boolean;
  onCheckedChange(checked: boolean): void;
}

/** One exercise: what to do, what to notice, where to go and a checkbox to mark it done. */
export function ExerciseItem({
  exercise,
  number,
  checked,
  onCheckedChange,
}: ExerciseItemProps): ReactElement {
  const shell = useShell();
  const guide = useGuideStyles();
  const styles = useStyles();
  return (
    <li>
      <div className={styles.item}>
        <h4 className={guide.minorHead}>
          {exercise.title}
          {exercise.optional ? <span className={styles.optional}> (optional)</span> : null}
        </h4>
        <p className={guide.prose}>{exercise.summary}</p>
        <p className={guide.prose}>
          <strong>What to notice:</strong> {exercise.notice}
        </p>
        <div className={guide.actions}>
          {exercise.opensConnection ? (
            <Button onClick={() => shell.openConnection()}>Open connection settings</Button>
          ) : null}
          {exerciseLinks(exercise).map((link) => (
            <Button key={guideHref(link)} as="a" href={guideHref(link)}>
              {link.label}
            </Button>
          ))}
          <Checkbox
            label={`Mark exercise ${number} done`}
            aria-label={exerciseCheckLabel(number, exercise.title)}
            checked={checked}
            onChange={(_event, data) => onCheckedChange(data.checked === true)}
          />
        </div>
      </div>
    </li>
  );
}
