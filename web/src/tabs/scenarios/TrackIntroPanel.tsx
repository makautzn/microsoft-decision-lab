import { useId, type ReactElement } from 'react';
import { Link, makeStyles, tokens } from '@fluentui/react-components';
import { scenarioHref } from './selection';
import type { TrackIntro } from './text';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalM,
    minWidth: 0,
    maxWidth: '68ch',
  },
  heading: {
    margin: 0,
    fontSize: tokens.fontSizeBase500,
    lineHeight: tokens.lineHeightBase500,
    fontWeight: tokens.fontWeightSemibold,
  },
  paragraph: {
    margin: 0,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase400,
    color: tokens.colorNeutralForeground2,
  },
});

/** Shown beside the list while no scenario is selected. */
export function TrackIntroPanel({ intro }: { intro: TrackIntro }): ReactElement {
  const styles = useStyles();
  const headingId = useId();
  return (
    <section className={styles.root} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>
        {intro.heading}
      </h2>
      {intro.paragraphs.map((paragraph) => (
        <p key={paragraph} className={styles.paragraph}>
          {paragraph}
        </p>
      ))}
      {intro.start && (
        <p className={styles.paragraph}>
          Choose a scenario from the list, or{' '}
          <Link href={scenarioHref(intro.start.id)}>start with {intro.start.title}</Link>.
        </p>
      )}
    </section>
  );
}
