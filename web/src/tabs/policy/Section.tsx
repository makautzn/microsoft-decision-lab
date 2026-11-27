import { useId, type ReactElement, type ReactNode } from 'react';
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalM,
    minWidth: 0,
    paddingTop: tokens.spacingVerticalXXL,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  first: {
    paddingTop: 0,
    borderTop: 'none',
  },
  heading: {
    margin: 0,
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase500,
    lineHeight: tokens.lineHeightBase500,
    fontWeight: tokens.fontWeightSemibold,
  },
});

export interface SectionProps {
  title: string;
  /** The first part of a column has no hairline above it. */
  first?: boolean;
  children: ReactNode;
}

/** One part of the page: a hairline above, a level-two heading, then its content. */
export function Section({ title, first = false, children }: SectionProps): ReactElement {
  const styles = useStyles();
  const headingId = useId();
  return (
    <section
      className={mergeClasses(styles.root, first && styles.first)}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className={styles.heading}>
        {title}
      </h2>
      {children}
    </section>
  );
}
