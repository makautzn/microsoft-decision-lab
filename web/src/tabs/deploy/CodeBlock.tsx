import type { ReactElement } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';
import { CopyButton } from '../../ui/CopyButton';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXS,
    minWidth: 0,
    maxWidth: '100%',
  },
  pre: {
    margin: 0,
    overflow: 'auto',
    padding: tokens.spacingHorizontalM,
    borderRadius: tokens.borderRadiusMedium,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground3,
    color: tokens.colorNeutralForeground1,
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    whiteSpace: 'pre',
    tabSize: 2,
  },
  footer: {
    display: 'flex',
    alignItems: 'center',
    minHeight: '28px',
  },
  copy: {
    position: 'relative',
    display: 'inline-flex',
  },
  note: {
    margin: 0,
    maxWidth: '70ch',
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    overflowWrap: 'anywhere',
  },
});

export interface CodeBlockProps {
  /** What the command does. Names the scrollable block for screen readers. */
  label: string;
  code: string;
  /** Names the copy action, for example "Copy deploy command". */
  copyLabel: string;
  /** While set, the command is still shown but cannot be copied, and this says what to fix. */
  blockedReason?: string;
}

/** A command that scrolls sideways inside its own box, with a copy button once it is complete. */
export function CodeBlock({ label, code, copyLabel, blockedReason }: CodeBlockProps): ReactElement {
  const styles = useStyles();
  return (
    <div className={styles.root}>
      <pre className={styles.pre} role="group" tabIndex={0} aria-label={label}>
        {code}
      </pre>
      <div className={styles.footer}>
        {blockedReason ? (
          <p className={styles.note}>{blockedReason}</p>
        ) : (
          <span className={styles.copy}>
            <CopyButton text={code} label={copyLabel} />
          </span>
        )}
      </div>
    </div>
  );
}
