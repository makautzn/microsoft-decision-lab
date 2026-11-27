import { useId, type ReactElement } from 'react';
import {
  Badge,
  Button,
  Field,
  Input,
  Menu,
  MenuDivider,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Textarea,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowDownRegular,
  ArrowUpRegular,
  ChevronDownRegular,
  ChevronRightRegular,
  CopyRegular,
  DeleteRegular,
  ErrorCircleRegular,
  MoreHorizontalRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import { QUESTION_TYPES, type QuestionType } from '@shared/index';
import { Segmented, type SegmentedOption } from '../ui/Segmented';
import { issuesForQuestion, setQuestionType, updateQuestion, type DraftQuestion } from './draft';
import { isQuestionOpen, type QuestionEditing } from './editing';
import { focusId, useFocusTarget } from './focus';
import { IssueList } from './IssueList';
import { QUESTION_TYPE_LABELS, QUESTION_TYPE_SUMMARIES } from './labels';
import { duplicateQuestionById, moveQuestionBy, removeQuestionById } from './questionActions';
import { moveAvailability, questionFlags, questionView } from './questionView';
import { ChoiceEditor, NoulEditor, ScoreEditor, type TypeEditorProps } from './TypeEditors';

const useStyles = makeStyles({
  head: {
    display: 'flex',
    alignItems: 'flex-start',
    columnGap: tokens.spacingHorizontalXS,
    minWidth: 0,
  },
  heading: {
    flex: '1 1 auto',
    minWidth: 0,
    margin: 0,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightRegular,
  },
  // The button's own look is a centred, one-line control, so every part of that is undone to let the row wrap.
  toggle: {
    width: '100%',
    minWidth: 0,
    height: 'auto',
    justifyContent: 'flex-start',
    alignItems: 'flex-start',
    textAlign: 'start',
    whiteSpace: 'normal',
    fontWeight: tokens.fontWeightRegular,
    paddingInlineStart: tokens.spacingHorizontalXS,
  },
  summary: {
    flex: '1 1 auto',
    minWidth: 0,
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalS,
    rowGap: tokens.spacingVerticalXXS,
    // Matches the 20px line of the chevron beside it, so a wrapped row keeps the chevron on its first line.
    minHeight: tokens.lineHeightBase300,
  },
  name: {
    minWidth: 0,
    overflowWrap: 'anywhere',
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  unnamed: { color: tokens.colorNeutralForeground3 },
  badge: { flexShrink: 0 },
  problems: {
    display: 'inline-flex',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalXS,
    minWidth: 0,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    fontWeight: tokens.fontWeightRegular,
    color: tokens.colorNeutralForeground2,
  },
  problemIcon: { flexShrink: 0, fontSize: '16px' },
  error: { color: tokens.colorStatusDangerForeground1 },
  warning: { color: tokens.colorStatusWarningForeground1 },
  more: { flexShrink: 0 },
  body: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalM,
    // Lines the fields up with the name, which starts after the chevron: its padding, 20px of icon and the gap.
    paddingInlineStart: `calc(${tokens.spacingHorizontalXS} + 20px + ${tokens.spacingHorizontalSNudge})`,
    paddingTop: tokens.spacingVerticalXS,
    paddingBottom: tokens.spacingVerticalM,
    minWidth: 0,
    '@media (max-width: 479.98px)': { paddingInlineStart: tokens.spacingHorizontalM },
  },
  type: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalXS, minWidth: 0 },
  fieldLabel: {
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground1,
  },
  segmented: { alignSelf: 'flex-start', maxWidth: '100%' },
  hint: {
    margin: 0,
    maxWidth: '68ch',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground2,
  },
  full: { width: '100%', minWidth: 0 },
});

const TYPE_OPTIONS: readonly SegmentedOption<QuestionType>[] = QUESTION_TYPES.map((type) => ({
  value: type,
  label: QUESTION_TYPE_LABELS[type],
}));

function TypeEditor(props: TypeEditorProps): ReactElement {
  switch (props.question.type) {
    case 'noul':
      return <NoulEditor {...props} />;
    case 'choice':
      return <ChoiceEditor {...props} />;
    case 'score':
      return <ScoreEditor {...props} />;
  }
}

export interface QuestionEditorProps {
  editing: QuestionEditing;
  question: DraftQuestion;
  /** Where the question stands in the list, counting from 0. */
  index: number;
}

/**
 * One question as a row that opens into its fields. The row is built here rather than from an accordion so that the
 * heading holds a single button and the actions menu can sit beside it instead of inside it.
 */
export function QuestionEditor({ editing, question, index }: QuestionEditorProps): ReactElement {
  const styles = useStyles();
  const bodyId = useId();
  const issuesId = useId();
  const toggleRef = useFocusTarget(focusId.questionToggle(question.id));
  const moreRef = useFocusTarget(focusId.questionMore(question.id));
  const nameRef = useFocusTarget(focusId.questionName(question.id));

  const count = editing.draft.questions.length;
  const open = isQuestionOpen(editing.expanded, question.id, index, count);
  const issues = issuesForQuestion(editing.issues, question.id);
  const view = questionView(question, issues);
  const flags = questionFlags(issues);
  const hasProblems = view.worst !== null;
  const problemsId = hasProblems ? issuesId : undefined;
  const can = moveAvailability(index, count);
  const ProblemIcon = view.worst === 'error' ? ErrorCircleRegular : WarningRegular;

  return (
    <div>
      <div className={styles.head}>
        <h3 className={styles.heading}>
          <Button
            ref={toggleRef}
            className={styles.toggle}
            appearance="subtle"
            icon={open ? <ChevronDownRegular /> : <ChevronRightRegular />}
            aria-expanded={open}
            aria-controls={open ? bodyId : undefined}
            aria-label={view.toggleLabel}
            onClick={() => editing.setOpen(question.id, !open)}
          >
            <span className={styles.summary}>
              <span className={mergeClasses(styles.name, !view.named && styles.unnamed)}>
                {view.title}
              </span>
              <Badge className={styles.badge} appearance="outline" color="informative">
                {view.typeLabel}
              </Badge>
              {!open && hasProblems && (
                <span className={styles.problems}>
                  <ProblemIcon
                    className={mergeClasses(
                      styles.problemIcon,
                      view.worst === 'error' ? styles.error : styles.warning,
                    )}
                    aria-hidden
                  />
                  {view.problems}
                </span>
              )}
            </span>
          </Button>
        </h3>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button
              ref={moreRef}
              className={styles.more}
              appearance="subtle"
              icon={<MoreHorizontalRegular />}
              aria-label={view.actionsLabel}
            />
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              <MenuItem
                icon={<ArrowUpRegular />}
                disabled={!can.up}
                onClick={() => moveQuestionBy(editing, question.id, 'up')}
              >
                Move up
              </MenuItem>
              <MenuItem
                icon={<ArrowDownRegular />}
                disabled={!can.down}
                onClick={() => moveQuestionBy(editing, question.id, 'down')}
              >
                Move down
              </MenuItem>
              <MenuItem
                icon={<CopyRegular />}
                onClick={() => duplicateQuestionById(editing, question.id)}
              >
                Duplicate
              </MenuItem>
              <MenuDivider />
              <MenuItem
                icon={<DeleteRegular />}
                onClick={() => removeQuestionById(editing, question.id)}
              >
                Remove
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>
      </div>

      {open && (
        <div id={bodyId} role="group" aria-label={view.title} className={styles.body}>
          <Field label="Name">
            <Input
              ref={nameRef}
              value={question.name}
              placeholder="Name used in the answer"
              aria-invalid={flags.name || undefined}
              aria-describedby={flags.name ? issuesId : undefined}
              onChange={(_, data) =>
                editing.edit((draft) => updateQuestion(draft, question.id, { name: data.value }))
              }
            />
          </Field>

          <div className={styles.type}>
            <span className={styles.fieldLabel} aria-hidden="true">
              Answer type
            </span>
            <Segmented
              className={styles.segmented}
              label="Answer type"
              value={question.type}
              options={TYPE_OPTIONS}
              onChange={(type) =>
                editing.edit((draft) => setQuestionType(draft, question.id, type))
              }
            />
            <p className={styles.hint}>{QUESTION_TYPE_SUMMARIES[question.type]}</p>
          </div>

          <Field label="Instructions">
            <Textarea
              className={styles.full}
              rows={2}
              resize="vertical"
              value={question.instructions}
              placeholder="What should the model decide?"
              aria-invalid={(question.type === 'noul' && flags.noul) || undefined}
              aria-describedby={question.type === 'noul' && flags.noul ? issuesId : undefined}
              onChange={(_, data) =>
                editing.edit((draft) =>
                  updateQuestion(draft, question.id, { instructions: data.value }),
                )
              }
            />
          </Field>

          <TypeEditor editing={editing} question={question} flags={flags} problemsId={problemsId} />

          <IssueList issues={issues} id={issuesId} />
        </div>
      )}
    </div>
  );
}
