import { useId, type ReactElement } from 'react';
import { Button, Textarea, makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { BracesRegular } from '@fluentui/react-icons';
import { estimateTextTokens } from '@shared/index';
import { formatInteger } from '../../format';
import { AssetsEditor } from '../../images';
import { Segmented } from '../../ui/Segmented';
import {
  activeStateText,
  formatJsonText,
  setStateMode,
  setStateText,
  stateIssues,
  type Draft,
  type DraftIssue,
  type StateMode,
} from '../../questions/draft';
import { IssueList, isProblem } from '../../questions/IssueList';
import { editDraft } from './playgroundStore';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalS, minWidth: 0 },
  head: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalM,
    rowGap: tokens.spacingVerticalXS,
  },
  heading: {
    margin: 0,
    fontSize: tokens.fontSizeBase400,
    lineHeight: tokens.lineHeightBase400,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  hint: {
    margin: 0,
    maxWidth: '68ch',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
  area: { width: '100%' },
  mono: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
  },
  foot: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalM,
    minHeight: '28px',
  },
  meta: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
});

const FORMATS = [
  { value: 'text' as const, label: 'Text' },
  { value: 'json' as const, label: 'JSON' },
];

export interface StateEditorProps {
  draft: Draft;
  issues: readonly DraftIssue[];
  announce: (message: string) => void;
}

/** The situation the questions are asked about, as plain text or as JSON, and the images it can point to. */
export function StateEditor({ draft, issues, announce }: StateEditorProps): ReactElement {
  const styles = useStyles();
  const headingId = useId();
  const hintId = useId();
  const issuesId = useId();
  const text = activeStateText(draft);
  const json = draft.stateMode === 'json';
  const mine = stateIssues(issues);
  const hasProblems = mine.some(isProblem);
  const hasErrors = mine.some((issue) => issue.severity === 'error');
  const formatted = json ? formatJsonText(text) : null;
  const estimate = text.trim() === '' ? 0 : estimateTextTokens(text);

  return (
    <section className={styles.root} aria-labelledby={headingId}>
      <div className={styles.head}>
        <h2 id={headingId} className={styles.heading}>
          Situation
        </h2>
        <Segmented<StateMode>
          label="State format"
          value={draft.stateMode}
          options={FORMATS}
          onChange={(mode) => editDraft((current) => setStateMode(current, mode))}
        />
      </div>
      <p id={hintId} className={styles.hint}>
        What the model should know. Write it as text, or switch to JSON for structured data.
      </p>
      <Textarea
        className={styles.area}
        textarea={{ className: mergeClasses(json && styles.mono) }}
        aria-labelledby={headingId}
        aria-describedby={hasProblems ? `${hintId} ${issuesId}` : hintId}
        aria-invalid={hasErrors || undefined}
        rows={9}
        resize="vertical"
        spellCheck={!json}
        value={text}
        onChange={(_, data) => editDraft((current) => setStateText(current, data.value))}
      />
      <div className={styles.foot}>
        <span className={styles.meta}>
          {estimate > 0 ? `≈ ${formatInteger(estimate)} tokens (estimate)` : ''}
        </span>
        {json && (
          <Button
            size="small"
            appearance="subtle"
            icon={<BracesRegular />}
            disabled={formatted === null || formatted === text}
            onClick={() => {
              if (formatted !== null) editDraft((current) => setStateText(current, formatted));
            }}
          >
            Format JSON
          </Button>
        )}
      </div>
      <AssetsEditor draft={draft} edit={editDraft} announce={announce} />
      <IssueList issues={mine} id={issuesId} />
    </section>
  );
}
