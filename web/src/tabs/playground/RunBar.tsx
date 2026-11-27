import { useId, type ReactElement, type ReactNode } from 'react';
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { PlayRegular, StopRegular } from '@fluentui/react-icons';
import { useFocusTarget } from '../../questions/focus';

/** The focus target for the Run (or Cancel) button, for moving focus back here after a bar above it closes. */
export const RUN_FOCUS_ID = 'playground:run';

const useStyles = makeStyles({
  bar: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalM,
    rowGap: tokens.spacingVerticalS,
    padding: `${tokens.spacingVerticalS} 0`,
  },
  action: { minWidth: '96px' },
  status: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '16ch',
    minWidth: 0,
    maxWidth: '68ch',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
  tools: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    marginLeft: 'auto',
  },
});

export interface RunBarProps {
  running: boolean;
  /** False while the request has errors. The button stays focusable and the status says why. */
  canRun: boolean;
  /** Why a run cannot start yet, or what it will do. */
  status: string;
  onRun: () => void;
  onCancel: () => void;
  /** The example menu and the paste button. */
  children?: ReactNode;
}

/** Run, or cancel the run in progress, with a sentence saying what will happen. */
export function RunBar({
  running,
  canRun,
  status,
  onRun,
  onCancel,
  children,
}: RunBarProps): ReactElement {
  const styles = useStyles();
  const statusId = useId();
  const focusRef = useFocusTarget(RUN_FOCUS_ID);

  return (
    <div className={styles.bar}>
      {running ? (
        <Button
          ref={focusRef}
          className={styles.action}
          icon={<StopRegular />}
          aria-describedby={statusId}
          onClick={onCancel}
        >
          Cancel
        </Button>
      ) : (
        <Button
          ref={focusRef}
          className={styles.action}
          appearance="primary"
          icon={<PlayRegular />}
          disabledFocusable={!canRun}
          aria-describedby={statusId}
          aria-keyshortcuts="Control+Enter Meta+Enter"
          title="Run (Ctrl+Enter, or Cmd+Enter on a Mac)"
          onClick={onRun}
        >
          Run
        </Button>
      )}
      <span id={statusId} className={styles.status}>
        {status}
      </span>
      <div className={styles.tools}>{children}</div>
    </div>
  );
}
