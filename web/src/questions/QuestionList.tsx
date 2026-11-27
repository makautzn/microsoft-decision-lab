import { useId, type ReactElement } from 'react';
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons';
import { QUESTION_TYPES } from '@shared/index';
import { requestIssues } from './draft';
import type { QuestionEditing } from './editing';
import { focusId, useFocusTarget } from './focus';
import { IssueList } from './IssueList';
import { QUESTION_TYPE_LABELS, QUESTION_TYPE_SUMMARIES } from './labels';
import { QuestionEditor } from './QuestionEditor';
import { addQuestionOfType, toggleAllQuestions } from './questionActions';
import { addQuestionLabel, bulkToggle } from './questionView';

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
  count: { fontWeight: tokens.fontWeightRegular, color: tokens.colorNeutralForeground3 },
  list: {
    listStyleType: 'none',
    margin: 0,
    padding: 0,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  item: {
    minWidth: 0,
    padding: `${tokens.spacingVerticalXS} 0`,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  empty: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalS, minWidth: 0 },
  hint: {
    margin: 0,
    maxWidth: '68ch',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
  types: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    margin: 0,
    minWidth: 0,
  },
  typeName: {
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  typeSummary: {
    margin: 0,
    maxWidth: '68ch',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
  add: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalXS, minWidth: 0 },
  addLabel: {
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
  addButtons: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalS,
    rowGap: tokens.spacingVerticalXS,
  },
});

/**
 * The questions of a draft: a flat list of rows that open into their fields, and the buttons that add one. The tab
 * that hosts it supplies `editing`, and calls `flushFocus` once it has rendered.
 */
export function QuestionList({ editing }: { editing: QuestionEditing }): ReactElement {
  const styles = useStyles();
  const headingId = useId();
  const addLabelId = useId();
  const addRef = useFocusTarget(focusId.addQuestion);
  const { questions } = editing.draft;
  const bulk = bulkToggle(editing.draft, editing.expanded);

  return (
    <section className={styles.root} aria-labelledby={headingId}>
      <div className={styles.head}>
        <h2 id={headingId} className={styles.heading}>
          Questions
          {questions.length > 0 && <span className={styles.count}>{` (${questions.length})`}</span>}
        </h2>
        {questions.length >= 2 && (
          <Button size="small" appearance="subtle" onClick={() => toggleAllQuestions(editing)}>
            {bulk.label}
          </Button>
        )}
      </div>
      <IssueList issues={requestIssues(editing.issues)} />
      {questions.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.hint}>
            A question says what the model should decide about the situation. Add one, then choose
            the kind of answer you need.
          </p>
          <dl className={styles.types}>
            {QUESTION_TYPES.map((type) => (
              <div key={type}>
                <dt className={styles.typeName}>{QUESTION_TYPE_LABELS[type]}</dt>
                <dd className={styles.typeSummary}>{QUESTION_TYPE_SUMMARIES[type]}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <ul className={styles.list} role="list">
          {questions.map((question, index) => (
            <li key={question.id} className={styles.item}>
              <QuestionEditor editing={editing} question={question} index={index} />
            </li>
          ))}
        </ul>
      )}
      <div className={styles.add} role="group" aria-labelledby={addLabelId}>
        <span id={addLabelId} className={styles.addLabel}>
          Add a question
        </span>
        <div className={styles.addButtons}>
          {QUESTION_TYPES.map((type, index) => (
            <Button
              key={type}
              ref={index === 0 ? addRef : undefined}
              size="small"
              icon={<AddRegular />}
              aria-label={addQuestionLabel(type)}
              onClick={() => addQuestionOfType(editing, type)}
            >
              {QUESTION_TYPE_LABELS[type]}
            </Button>
          ))}
        </div>
      </div>
    </section>
  );
}
