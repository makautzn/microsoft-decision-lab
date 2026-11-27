import { useId, useState, type ReactElement } from 'react';
import { Button, makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import {
  ChevronDownRegular,
  ChevronRightRegular,
  ErrorCircleRegular,
  InfoRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import type { IssueSeverity, ValidationIssue } from '@shared/index';
import { plural } from '../format';
import { visuallyHidden } from '../ui/visuallyHidden';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: tokens.spacingVerticalXS,
    minWidth: 0,
  },
  list: {
    listStyleType: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
    alignSelf: 'stretch',
    minWidth: 0,
  },
  row: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    columnGap: tokens.spacingHorizontalS,
    alignItems: 'start',
  },
  icon: { flexShrink: 0, fontSize: '16px', marginTop: '2px' },
  error: { color: tokens.colorStatusDangerForeground1 },
  warning: { color: tokens.colorStatusWarningForeground1 },
  info: { color: tokens.colorNeutralForeground3 },
  text: {
    minWidth: 0,
    overflowWrap: 'anywhere',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground1,
  },
  fix: { display: 'block', color: tokens.colorNeutralForeground2 },
  hidden: visuallyHidden,
  toggle: { marginInlineStart: `calc(-1 * ${tokens.spacingHorizontalS})` },
});

const ICONS = { error: ErrorCircleRegular, warning: WarningRegular, info: InfoRegular } as const;
const NAMES: Record<IssueSeverity, string> = {
  error: 'Error',
  warning: 'Warning',
  info: 'Suggestion',
};

/** True when the issue stops the request from running or is worth a second look. Suggestions are not problems. */
export function isProblem(issue: ValidationIssue): boolean {
  return issue.severity !== 'info';
}

function IssueRow({ issue }: { issue: ValidationIssue }): ReactElement {
  const styles = useStyles();
  const Icon = ICONS[issue.severity];
  return (
    <li className={styles.row}>
      <Icon className={mergeClasses(styles.icon, styles[issue.severity])} aria-hidden />
      <span className={styles.text}>
        <span className={styles.hidden}>{NAMES[issue.severity]}: </span>
        {issue.message}
        {issue.fix && <span className={styles.fix}>{issue.fix}</span>}
      </span>
    </li>
  );
}

function rowKey(issue: ValidationIssue, index: number): string {
  return `${issue.code}|${issue.path}|${index}`;
}

export interface IssueListProps {
  issues: readonly ValidationIssue[];
  /** Placed on the list of errors and warnings, so that a field can point at it with `aria-describedby`. */
  id?: string;
  className?: string;
}

/**
 * Errors and warnings are always shown. Suggestions are tucked behind a disclosure so that a draft that works
 * is not buried in advice.
 */
export function IssueList({ issues, id, className }: IssueListProps): ReactElement | null {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const notesId = useId();
  const problems = issues.filter(isProblem);
  const notes = issues.filter((issue) => !isProblem(issue));
  if (problems.length === 0 && notes.length === 0) return null;

  return (
    <div className={mergeClasses(styles.root, className)}>
      {problems.length > 0 && (
        <ul id={id} className={styles.list}>
          {problems.map((issue, index) => (
            <IssueRow key={rowKey(issue, index)} issue={issue} />
          ))}
        </ul>
      )}
      {notes.length > 0 && (
        <>
          <Button
            className={styles.toggle}
            size="small"
            appearance="subtle"
            icon={open ? <ChevronDownRegular /> : <ChevronRightRegular />}
            aria-expanded={open}
            aria-controls={open ? notesId : undefined}
            onClick={() => setOpen((current) => !current)}
          >
            {plural(notes.length, 'suggestion')}
          </Button>
          {open && (
            <ul id={notesId} className={styles.list}>
              {notes.map((issue, index) => (
                <IssueRow key={rowKey(issue, index)} issue={issue} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
