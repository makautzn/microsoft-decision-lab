import { useId, type ReactElement } from 'react';
import {
  Button,
  Field,
  Input,
  Textarea,
  Tooltip,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components';
import {
  AddRegular,
  ArrowDownRegular,
  ArrowShuffleRegular,
  ArrowUpRegular,
  DeleteRegular,
} from '@fluentui/react-icons';
import {
  ABSTENTION_OPTION_NAME,
  updateLevel,
  updateOption,
  updateQuestion,
  type DraftLevel,
  type DraftOption,
  type DraftQuestion,
} from './draft';
import type { QuestionEditing } from './editing';
import { focusId, useFocusTarget } from './focus';
import {
  addLevelTo,
  addOptionTo,
  moveLevelBy,
  moveOptionBy,
  removeLevelFrom,
  removeOptionFrom,
  shuffleQuestionOptions,
} from './questionActions';
import {
  canAddAbstention,
  levelLabels,
  moveAvailability,
  optionLabels,
  shuffleBlockedReason,
  type Direction,
  type QuestionFlags,
  type RowActionLabels,
} from './questionView';

const useStyles = makeStyles({
  section: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalS, minWidth: 0 },
  groupLabel: {
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground1,
  },
  hint: {
    margin: 0,
    maxWidth: '68ch',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground2,
  },
  rows: {
    listStyleType: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
    minWidth: 0,
  },
  row: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalXS, minWidth: 0 },
  line: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalS,
    rowGap: tokens.spacingVerticalXS,
    minWidth: 0,
  },
  grow: { flex: '1 1 8rem', minWidth: 0 },
  full: { width: '100%', minWidth: 0 },
  marker: {
    flex: '0 0 1.25rem',
    textAlign: 'end',
    fontSize: tokens.fontSizeBase300,
    color: tokens.colorNeutralForeground3,
  },
  actions: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalXXS,
    marginInlineStart: 'auto',
  },
  buttons: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalS,
    rowGap: tokens.spacingVerticalXS,
    marginInlineStart: `calc(-1 * ${tokens.spacingHorizontalS})`,
  },
});

const SHUFFLE_HINT =
  'Put the options in a random order. Useful for checking that the answer does not depend on the order.';

export interface TypeEditorProps {
  editing: QuestionEditing;
  question: DraftQuestion;
  flags: QuestionFlags;
  /** The id of the question's list of errors and warnings. Set only while that list is on the page. */
  problemsId: string | undefined;
}

interface RowActionsProps {
  itemId: string;
  labels: RowActionLabels;
  index: number;
  count: number;
  onMove(direction: Direction): void;
  onRemove(): void;
}

/** Move up, move down and delete for one option or level. Moving keeps focus on the button that was pressed. */
function RowActions({
  itemId,
  labels,
  index,
  count,
  onMove,
  onRemove,
}: RowActionsProps): ReactElement {
  const styles = useStyles();
  const upRef = useFocusTarget(focusId.itemMove(itemId, 'up'));
  const downRef = useFocusTarget(focusId.itemMove(itemId, 'down'));
  const can = moveAvailability(index, count);
  return (
    <div className={styles.actions}>
      <Tooltip content={labels.moveUp} relationship="label">
        <Button
          ref={upRef}
          size="small"
          appearance="subtle"
          icon={<ArrowUpRegular />}
          aria-label={labels.moveUp}
          disabledFocusable={!can.up}
          onClick={() => onMove('up')}
        />
      </Tooltip>
      <Tooltip content={labels.moveDown} relationship="label">
        <Button
          ref={downRef}
          size="small"
          appearance="subtle"
          icon={<ArrowDownRegular />}
          aria-label={labels.moveDown}
          disabledFocusable={!can.down}
          onClick={() => onMove('down')}
        />
      </Tooltip>
      <Tooltip content={labels.remove} relationship="label">
        <Button
          size="small"
          appearance="subtle"
          icon={<DeleteRegular />}
          aria-label={labels.remove}
          onClick={onRemove}
        />
      </Tooltip>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
// Yes/no

export function NoulEditor({
  editing,
  question,
  flags,
  problemsId,
}: TypeEditorProps): ReactElement {
  const styles = useStyles();
  const hintId = useId();
  const describedBy = flags.noul && problemsId ? `${hintId} ${problemsId}` : hintId;
  return (
    <div className={styles.section}>
      <p id={hintId} className={styles.hint}>
        Describe when the answer counts as true and when it counts as false. Either instructions or
        at least one criterion is required.
      </p>
      <Field label="Counts as true when">
        <Textarea
          className={styles.full}
          rows={2}
          resize="vertical"
          value={question.whenTrue}
          aria-invalid={flags.noul || undefined}
          aria-describedby={describedBy}
          onChange={(_, data) =>
            editing.edit((draft) => updateQuestion(draft, question.id, { whenTrue: data.value }))
          }
        />
      </Field>
      <Field label="Counts as false when">
        <Textarea
          className={styles.full}
          rows={2}
          resize="vertical"
          value={question.whenFalse}
          aria-invalid={flags.noul || undefined}
          aria-describedby={describedBy}
          onChange={(_, data) =>
            editing.edit((draft) => updateQuestion(draft, question.id, { whenFalse: data.value }))
          }
        />
      </Field>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
// Choice

interface OptionRowProps {
  editing: QuestionEditing;
  questionId: string;
  option: DraftOption;
  index: number;
  count: number;
  /** The question has an option with no name. */
  blankInvalid: boolean;
  problemsId: string | undefined;
}

function OptionRow({
  editing,
  questionId,
  option,
  index,
  count,
  blankInvalid,
  problemsId,
}: OptionRowProps): ReactElement {
  const styles = useStyles();
  const nameRef = useFocusTarget(focusId.itemName(option.id));
  const labels = optionLabels(index + 1);
  const nameInvalid = blankInvalid && option.name.trim() === '';
  return (
    <li className={styles.row}>
      <div className={styles.line}>
        <Input
          ref={nameRef}
          className={styles.grow}
          aria-label={labels.name}
          aria-invalid={nameInvalid || undefined}
          aria-describedby={nameInvalid ? problemsId : undefined}
          placeholder="Option name"
          value={option.name}
          onChange={(_, data) =>
            editing.edit((draft) =>
              updateOption(draft, questionId, option.id, { name: data.value }),
            )
          }
        />
        <RowActions
          itemId={option.id}
          labels={labels}
          index={index}
          count={count}
          onMove={(direction) => moveOptionBy(editing, questionId, option.id, direction)}
          onRemove={() => removeOptionFrom(editing, questionId, option.id)}
        />
      </div>
      <Textarea
        className={styles.full}
        aria-label={labels.description}
        placeholder="When this option applies (optional)"
        rows={2}
        resize="vertical"
        value={option.description}
        onChange={(_, data) =>
          editing.edit((draft) =>
            updateOption(draft, questionId, option.id, { description: data.value }),
          )
        }
      />
    </li>
  );
}

export function ChoiceEditor({
  editing,
  question,
  flags,
  problemsId,
}: TypeEditorProps): ReactElement {
  const styles = useStyles();
  const labelId = useId();
  const addRef = useFocusTarget(focusId.addItem(question.id));
  const { options } = question;
  const blockedReason = shuffleBlockedReason(question);
  return (
    <div className={styles.section} role="group" aria-labelledby={labelId}>
      <span id={labelId} className={styles.groupLabel}>
        Options
      </span>
      {options.length > 0 && (
        <>
          <ol className={styles.rows} role="list">
            {options.map((option, index) => (
              <OptionRow
                key={option.id}
                editing={editing}
                questionId={question.id}
                option={option}
                index={index}
                count={options.length}
                blankInvalid={flags.blankOption}
                problemsId={problemsId}
              />
            ))}
          </ol>
          <p className={styles.hint}>Options are listed to the model in this order.</p>
        </>
      )}
      <div className={styles.buttons}>
        <Button
          ref={addRef}
          size="small"
          appearance="subtle"
          icon={<AddRegular />}
          onClick={() => addOptionTo(editing, question.id)}
        >
          Add option
        </Button>
        {canAddAbstention(options) && (
          <Button
            size="small"
            appearance="subtle"
            icon={<AddRegular />}
            onClick={() => addOptionTo(editing, question.id, true)}
          >
            {`Add "${ABSTENTION_OPTION_NAME}"`}
          </Button>
        )}
        <Tooltip content={blockedReason ?? SHUFFLE_HINT} relationship="description">
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowShuffleRegular />}
            disabledFocusable={blockedReason !== null}
            onClick={() => shuffleQuestionOptions(editing, question.id)}
          >
            Shuffle order
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
// Score

interface LevelRowProps {
  editing: QuestionEditing;
  questionId: string;
  level: DraftLevel;
  index: number;
  count: number;
  /** The question has a level with no text. */
  blankInvalid: boolean;
  problemsId: string | undefined;
}

function LevelRow({
  editing,
  questionId,
  level,
  index,
  count,
  blankInvalid,
  problemsId,
}: LevelRowProps): ReactElement {
  const styles = useStyles();
  const nameRef = useFocusTarget(focusId.itemName(level.id));
  const labels = levelLabels(index);
  const textInvalid = blankInvalid && level.text.trim() === '';
  return (
    <li className={styles.line}>
      <span className={mergeClasses(styles.marker, 'num')} aria-hidden="true">
        {index}
      </span>
      <Input
        ref={nameRef}
        className={styles.grow}
        aria-label={labels.text}
        aria-invalid={textInvalid || undefined}
        aria-describedby={textInvalid ? problemsId : undefined}
        placeholder="What this level means"
        value={level.text}
        onChange={(_, data) =>
          editing.edit((draft) => updateLevel(draft, questionId, level.id, data.value))
        }
      />
      <RowActions
        itemId={level.id}
        labels={labels}
        index={index}
        count={count}
        onMove={(direction) => moveLevelBy(editing, questionId, level.id, direction)}
        onRemove={() => removeLevelFrom(editing, questionId, level.id)}
      />
    </li>
  );
}

export function ScoreEditor({
  editing,
  question,
  flags,
  problemsId,
}: TypeEditorProps): ReactElement {
  const styles = useStyles();
  const labelId = useId();
  const hintId = useId();
  const addRef = useFocusTarget(focusId.addItem(question.id));
  const { levels } = question;
  return (
    <div
      className={styles.section}
      role="group"
      aria-labelledby={labelId}
      aria-describedby={hintId}
    >
      <span id={labelId} className={styles.groupLabel}>
        Levels
      </span>
      <p id={hintId} className={styles.hint}>
        Levels run from lowest to highest. The first level scores 0, the next 1, and so on.
      </p>
      {levels.length > 0 && (
        <ol className={styles.rows} role="list">
          {levels.map((level, index) => (
            <LevelRow
              key={level.id}
              editing={editing}
              questionId={question.id}
              level={level}
              index={index}
              count={levels.length}
              blankInvalid={flags.blankLevel}
              problemsId={problemsId}
            />
          ))}
        </ol>
      )}
      <div className={styles.buttons}>
        <Button
          ref={addRef}
          size="small"
          appearance="subtle"
          icon={<AddRegular />}
          onClick={() => addLevelTo(editing, question.id)}
        >
          Add level
        </Button>
      </div>
    </div>
  );
}
