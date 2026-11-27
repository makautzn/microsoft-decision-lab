import { useId, type ReactElement } from 'react';
import {
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Skeleton,
  SkeletonItem,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type { ContentWarning } from '@shared/index';
import { plural } from '../../format';

const useStyles = makeStyles({
  details: {
    marginTop: tokens.spacingVerticalXS,
  },
  summary: { color: tokens.colorNeutralForeground2 },
  files: {
    margin: `${tokens.spacingVerticalXS} 0 0`,
    paddingLeft: tokens.spacingHorizontalXL,
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXS,
    overflowWrap: 'anywhere',
  },
  code: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    overflowWrap: 'anywhere',
  },
  empty: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalS,
    maxWidth: '68ch',
  },
  emptyHeading: {
    margin: 0,
    fontSize: tokens.fontSizeBase400,
    lineHeight: tokens.lineHeightBase400,
    fontWeight: tokens.fontWeightSemibold,
  },
  emptyText: {
    margin: 0,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase400,
    color: tokens.colorNeutralForeground2,
  },
  skeleton: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalL,
    maxWidth: '380px',
  },
  skeletonGroup: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalS,
  },
});

/** Scenario files that were skipped. The scenarios that did load are unaffected, so this is information, not an alarm. */
export function LoadWarnings({
  warnings,
}: {
  warnings: readonly ContentWarning[];
}): ReactElement | null {
  const styles = useStyles();
  if (warnings.length === 0) return null;
  return (
    <MessageBar intent="info" layout="multiline">
      <MessageBarBody>
        <MessageBarTitle>
          {plural(warnings.length, 'scenario file')} could not be loaded
        </MessageBarTitle>
        The scenarios that did load are not affected.
        <details className={styles.details}>
          <summary className={styles.summary}>Show the files and what is wrong</summary>
          <ul className={styles.files}>
            {warnings.map((warning, index) => (
              <li key={`${warning.file}:${index}`}>
                <span className={styles.code}>{warning.file}</span> {warning.message}
              </li>
            ))}
          </ul>
        </details>
      </MessageBarBody>
    </MessageBar>
  );
}

export function ScenarioNotFound({ id }: { id: string }): ReactElement {
  const styles = useStyles();
  return (
    <MessageBar intent="warning" layout="multiline">
      <MessageBarBody>
        <MessageBarTitle>Scenario not found</MessageBarTitle>
        No scenario has the id <span className={styles.code}>{id}</span>. Choose one from the list.
      </MessageBarBody>
    </MessageBar>
  );
}

export function NoScenarios(): ReactElement {
  const styles = useStyles();
  const headingId = useId();
  return (
    <section className={styles.empty} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.emptyHeading}>
        No scenarios found
      </h2>
      <p className={styles.emptyText}>
        The lab reads scenarios from the <span className={styles.code}>scenarios</span> folder, one{' '}
        <span className={styles.code}>.json</span> file per scenario. Add a file there and reload
        this page.
      </p>
    </section>
  );
}

export function LoadingScenarios(): ReactElement {
  const styles = useStyles();
  return (
    <Skeleton className={styles.skeleton} animation="pulse" aria-label="Loading scenarios">
      {[0, 1, 2].map((group) => (
        <div key={group} className={styles.skeletonGroup}>
          <SkeletonItem size={16} />
          <SkeletonItem size={40} />
          <SkeletonItem size={40} />
        </div>
      ))}
    </Skeleton>
  );
}
