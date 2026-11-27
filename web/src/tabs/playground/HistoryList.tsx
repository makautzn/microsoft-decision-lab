import { useId, type ReactElement } from 'react';
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import type { RunRecord } from './history';
import { describeRun } from './history';
import { formatRunTime } from './runStatus';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalS, minWidth: 0 },
  head: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalM,
  },
  heading: {
    margin: 0,
    fontSize: tokens.fontSizeBase400,
    lineHeight: tokens.lineHeightBase400,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  list: {
    margin: 0,
    padding: 0,
    listStyleType: 'none',
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalM,
    rowGap: tokens.spacingVerticalXXS,
    padding: `${tokens.spacingVerticalXS} 0`,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  text: { display: 'flex', flexDirection: 'column', minWidth: 0, flexGrow: 1, flexBasis: '16ch' },
  label: {
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground1,
    overflowWrap: 'anywhere',
  },
  labelShown: { fontWeight: tokens.fontWeightSemibold },
  meta: {
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground3,
    overflowWrap: 'anywhere',
  },
  actions: { display: 'flex', alignItems: 'center', gap: tokens.spacingHorizontalXS },
  shown: {
    paddingRight: tokens.spacingHorizontalS,
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
  },
});

export interface HistoryListProps {
  history: readonly RunRecord[];
  /** The run whose answer is in the Answer tab. */
  shownRunId: string | null;
  onView: (id: string) => void;
  onRestore: (record: RunRecord) => void;
  onClear: () => void;
}

/** Earlier runs of this session. A run can be looked at again, or its request can be put back in the editor. */
export function HistoryList({
  history,
  shownRunId,
  onView,
  onRestore,
  onClear,
}: HistoryListProps): ReactElement {
  const styles = useStyles();
  const headingId = useId();

  return (
    <section className={styles.root} aria-labelledby={headingId}>
      <div className={styles.head}>
        <h3 id={headingId} className={styles.heading}>
          Run history
        </h3>
        <Button size="small" appearance="subtle" onClick={onClear}>
          Clear history
        </Button>
      </div>
      <ul className={styles.list}>
        {history.map((record) => {
          const shown = record.id === shownRunId;
          const time = formatRunTime(record.at);
          return (
            <li key={record.id} className={styles.row} aria-current={shown ? 'true' : undefined}>
              <div className={styles.text}>
                <span className={shown ? `${styles.label} ${styles.labelShown}` : styles.label}>
                  {record.label}
                </span>
                <span className={styles.meta}>
                  <time dateTime={record.at}>{time}</time> · {describeRun(record)}
                </span>
              </div>
              <div className={styles.actions}>
                {shown ? (
                  <span className={styles.shown}>Shown</span>
                ) : (
                  <Button
                    size="small"
                    appearance="subtle"
                    aria-label={`View the ${time} run`}
                    onClick={() => onView(record.id)}
                  >
                    View
                  </Button>
                )}
                <Button
                  size="small"
                  appearance="subtle"
                  aria-label={`Restore the request from the ${time} run`}
                  onClick={() => onRestore(record)}
                >
                  Restore request
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
