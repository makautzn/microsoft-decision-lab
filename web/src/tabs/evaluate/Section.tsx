import { useId, type ReactElement, type ReactNode, type Ref } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalM,
    minWidth: 0,
    paddingTop: tokens.spacingVerticalXXL,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  heading: {
    margin: 0,
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase500,
    lineHeight: tokens.lineHeightBase500,
    fontWeight: tokens.fontWeightSemibold,
    ':focus': { outlineStyle: 'none' },
  },
});

export interface SectionProps {
  title: string;
  /** For a heading that a button moves focus to. It can be focused by script but is not a tab stop. */
  headingRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}

/** One step of the evaluation: a hairline above, a level-two heading, then its content. */
export function Section({ title, headingRef, children }: SectionProps): ReactElement {
  const styles = useStyles();
  const headingId = useId();
  return (
    <section className={styles.root} aria-labelledby={headingId}>
      <h2
        id={headingId}
        ref={headingRef}
        tabIndex={headingRef ? -1 : undefined}
        className={styles.heading}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The same rhythm as a section, for content that brings its own heading, like the shared question list. */
export function SectionFrame({ children }: { children: ReactNode }): ReactElement {
  const styles = useStyles();
  return <div className={styles.root}>{children}</div>;
}
