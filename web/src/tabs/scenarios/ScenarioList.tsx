import { useId, type ReactElement } from 'react';
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { scenarioHref, type PatternGroup } from './selection';

const useStyles = makeStyles({
  list: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
  },
  group: {
    paddingBlock: tokens.spacingVerticalM,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    ':first-child': {
      borderTop: 'none',
      paddingTop: 0,
    },
  },
  heading: {
    margin: 0,
    paddingInline: tokens.spacingHorizontalM,
    fontSize: tokens.fontSizeBase400,
    lineHeight: tokens.lineHeightBase400,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  blurb: {
    margin: `2px 0 ${tokens.spacingVerticalXS}`,
    paddingInline: tokens.spacingHorizontalM,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground3,
  },
  rows: {
    listStyleType: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
  },
  row: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: '2px',
    paddingBlock: tokens.spacingVerticalS,
    paddingInline: tokens.spacingHorizontalM,
    borderRadius: tokens.borderRadiusMedium,
    border: '1px solid transparent',
    color: tokens.colorNeutralForeground1,
    textDecorationLine: 'none',
    overflowWrap: 'anywhere',
    ':hover': {
      backgroundColor: tokens.colorSubtleBackgroundHover,
      color: tokens.colorNeutralForeground1,
    },
    ':focus-visible': {
      outline: `2px solid ${tokens.colorStrokeFocus2}`,
      outlineOffset: '-2px',
    },
  },
  rowSelected: {
    backgroundColor: tokens.colorSubtleBackgroundSelected,
    ':hover': {
      backgroundColor: tokens.colorSubtleBackgroundSelected,
    },
    // Background colours are dropped in forced-colors mode, so the selected row gets an outline there.
    '@media (forced-colors: active)': {
      border: '1px solid Highlight',
    },
  },
  title: {
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightRegular,
  },
  titleSelected: {
    fontWeight: tokens.fontWeightSemibold,
  },
  summary: {
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground3,
  },
});

export interface ScenarioListProps {
  groups: readonly PatternGroup[];
  selectedId: string | null;
}

/** Scenarios grouped by design pattern. Each row is a link, so it works with the keyboard, in a new tab and from history. */
export function ScenarioList({ groups, selectedId }: ScenarioListProps): ReactElement {
  const styles = useStyles();
  const base = useId();
  return (
    <nav aria-label="Scenario list" className={styles.list}>
      {groups.map((group) => {
        const headingId = `${base}-${group.pattern}`;
        return (
          <section key={group.pattern} aria-labelledby={headingId} className={styles.group}>
            <h2 id={headingId} className={styles.heading}>
              {group.label}
            </h2>
            <p className={styles.blurb}>{group.blurb}</p>
            <ul className={styles.rows}>
              {group.scenarios.map((scenario) => {
                const selected = scenario.id === selectedId;
                const titleId = `${base}-${scenario.id}-title`;
                const summaryId = `${base}-${scenario.id}-summary`;
                return (
                  <li key={scenario.id}>
                    <a
                      href={scenarioHref(scenario.id)}
                      data-scenario={scenario.id}
                      className={mergeClasses(styles.row, selected && styles.rowSelected)}
                      aria-current={selected ? 'true' : undefined}
                      aria-labelledby={titleId}
                      aria-describedby={summaryId}
                    >
                      <span
                        id={titleId}
                        className={mergeClasses(styles.title, selected && styles.titleSelected)}
                      >
                        {scenario.title}
                      </span>
                      <span id={summaryId} className={styles.summary}>
                        {scenario.summary}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}
