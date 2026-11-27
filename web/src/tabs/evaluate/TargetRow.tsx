import { useId, type ReactElement } from 'react';
import { Button, Field, Select, makeStyles, tokens } from '@fluentui/react-components';
import { AddRegular, DeleteRegular, DismissRegular } from '@fluentui/react-icons';
import {
  targetLabel,
  type BinaryTarget,
  type EvalTarget,
  type MulticlassTarget,
  type MultilabelTarget,
  type ValidationIssue,
} from '@shared/index';
import {
  changeTargetColumn,
  changeTargetQuestion,
  removeTarget,
  updateTarget,
} from '../../eval/evalStore';
import {
  TARGET_KIND_LABELS,
  TARGET_KIND_SUMMARIES,
  compatibleQuestions,
  nextLabelPair,
  optionsOf,
  positiveChoices,
  type LabelColumn,
  type QuestionSet,
  type TargetKind,
} from '../../eval/taskBuilder';
import { IssueList } from '../../questions/IssueList';
import { useEvaluateStyles } from './styles';

const useStyles = makeStyles({
  row: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    paddingTop: tokens.spacingVerticalM,
    paddingBottom: tokens.spacingVerticalM,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  head: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: tokens.spacingHorizontalM,
    rowGap: tokens.spacingVerticalXS,
  },
  pairs: {
    listStyleType: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalS,
    maxWidth: '720px',
  },
  pair: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    columnGap: tokens.spacingHorizontalM,
    rowGap: tokens.spacingVerticalS,
  },
  pairField: { flex: '1 1 200px', minWidth: 0 },
});

interface Option {
  value: string;
  label: string;
}

const toOption = (name: string): Option => ({ value: name, label: name });

/** The options, with the current value first when they do not hold it, so a select never shows a value it cannot name. */
function withCurrent(options: readonly Option[], current: string, note: string): Option[] {
  return options.some((option) => option.value === current)
    ? [...options]
    : [{ value: current, label: `${current} (${note})` }, ...options];
}

interface SelectFieldProps {
  label: string;
  hint?: string;
  value: string;
  options: readonly Option[];
  disabled: boolean;
  className?: string;
  onChange: (value: string) => void;
}

function SelectField({
  label,
  hint,
  value,
  options,
  disabled,
  className,
  onChange,
}: SelectFieldProps): ReactElement {
  return (
    <Field className={className} label={label} hint={hint}>
      <Select
        value={value}
        disabled={disabled}
        onChange={(_event, data) => {
          onChange(data.value);
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </Field>
  );
}

interface FieldsProps<T extends EvalTarget> {
  index: number;
  target: T;
  questions: QuestionSet;
  columns: readonly LabelColumn[];
  disabled: boolean;
}

function QuestionField({
  index,
  kind,
  current,
  questions,
  disabled,
}: {
  index: number;
  kind: TargetKind;
  current: string;
  questions: QuestionSet;
  disabled: boolean;
}): ReactElement {
  const options = withCurrent(
    compatibleQuestions(kind, questions).map(toOption),
    current,
    questions[current] ? 'wrong type of question' : 'no longer a question',
  );
  return (
    <SelectField
      label="Question"
      value={current}
      options={options}
      disabled={disabled}
      onChange={(name) => {
        changeTargetQuestion(index, name);
      }}
    />
  );
}

function ColumnField({
  index,
  kind,
  current,
  columns,
  disabled,
  label,
}: {
  index: number;
  kind: TargetKind;
  current: string;
  columns: readonly LabelColumn[];
  disabled: boolean;
  label: string;
}): ReactElement {
  const fitting = columns.filter((column) => kind === 'binary' || column[kind]);
  const pool = fitting.length > 0 ? fitting : columns;
  const options = withCurrent(
    pool.map((column) => toOption(column.name)),
    current,
    'not a label column',
  );
  return (
    <SelectField
      label={label}
      value={current}
      options={options}
      disabled={disabled}
      onChange={(name) => {
        changeTargetColumn(index, name);
      }}
    />
  );
}

const sameValue = (a: string | number | boolean, b: string | number | boolean): boolean =>
  String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

function BinaryFields({
  index,
  target,
  questions,
  columns,
  disabled,
}: FieldsProps<BinaryTarget>): ReactElement {
  const shared = useEvaluateStyles();
  const question = questions[target.question];
  const column = columns.find((entry) => entry.name === target.labelColumn);
  const choices = positiveChoices(column);
  const found = choices.findIndex((choice) => sameValue(choice, target.positive));
  const positiveOptions: Option[] = choices.map((choice, position) => ({
    value: String(position),
    label: String(choice),
  }));
  if (found < 0)
    positiveOptions.push({
      value: String(choices.length),
      label: `${String(target.positive)} (not in the data)`,
    });

  const optionNames = optionsOf(question).map(toOption);
  const chosenOption = target.positiveOption ?? '';
  const optionChoices: Option[] =
    chosenOption === ''
      ? [{ value: '', label: 'Choose an option' }, ...optionNames]
      : withCurrent(optionNames, chosenOption, 'not an option');

  return (
    <div className={shared.fields}>
      <QuestionField
        index={index}
        kind="binary"
        current={target.question}
        questions={questions}
        disabled={disabled}
      />
      {question?.type === 'choice' && (
        <SelectField
          label="Option that means positive"
          value={chosenOption}
          options={optionChoices}
          disabled={disabled}
          onChange={(value) => {
            if (value !== '') updateTarget(index, { ...target, positiveOption: value });
          }}
        />
      )}
      <ColumnField
        index={index}
        kind="binary"
        current={target.labelColumn}
        columns={columns}
        disabled={disabled}
        label="Column with the correct answer"
      />
      <SelectField
        label="Value that marks a positive record"
        value={String(found < 0 ? choices.length : found)}
        options={positiveOptions}
        disabled={disabled}
        onChange={(value) => {
          const choice = choices[Number(value)];
          if (choice !== undefined) updateTarget(index, { ...target, positive: choice });
        }}
      />
    </div>
  );
}

function MulticlassFields({
  index,
  target,
  questions,
  columns,
  disabled,
}: FieldsProps<MulticlassTarget>): ReactElement {
  const shared = useEvaluateStyles();
  const options = optionsOf(questions[target.question]);
  const abstainOptions: Option[] = [{ value: '', label: 'None' }, ...options.map(toOption)];
  if (target.abstain !== undefined && !options.includes(target.abstain))
    abstainOptions.push({ value: target.abstain, label: `${target.abstain} (not an option)` });

  return (
    <div className={shared.fields}>
      <QuestionField
        index={index}
        kind="multiclass"
        current={target.question}
        questions={questions}
        disabled={disabled}
      />
      <ColumnField
        index={index}
        kind="multiclass"
        current={target.labelColumn}
        columns={columns}
        disabled={disabled}
        label="Column with the correct category"
      />
      <SelectField
        label="Option that means “cannot tell”"
        hint="Optional. Picking it counts as declining to answer, not as wrong."
        value={target.abstain ?? ''}
        options={abstainOptions}
        disabled={disabled}
        onChange={(value) => {
          const next: MulticlassTarget = {
            kind: 'multiclass',
            question: target.question,
            labelColumn: target.labelColumn,
          };
          if (target.name !== undefined) next.name = target.name;
          if (value !== '') next.abstain = value;
          updateTarget(index, next);
        }}
      />
    </div>
  );
}

function MultilabelFields({
  index,
  target,
  questions,
  columns,
  disabled,
}: FieldsProps<MultilabelTarget>): ReactElement {
  const styles = useStyles();
  const shared = useEvaluateStyles();
  const column = columns.find((entry) => entry.name === target.labelColumn);
  const names = compatibleQuestions('multilabel', questions);
  const next = nextLabelPair(target, questions, column);

  function changePair(position: number, patch: Partial<MultilabelTarget['labels'][number]>): void {
    updateTarget(index, {
      ...target,
      labels: target.labels.map((entry, at) => (at === position ? { ...entry, ...patch } : entry)),
    });
  }

  return (
    <div className={shared.stack}>
      <div className={shared.fields}>
        <ColumnField
          index={index}
          kind="multilabel"
          current={target.labelColumn}
          columns={columns}
          disabled={disabled}
          label="Column listing each record’s labels"
        />
      </div>
      <ul className={styles.pairs} aria-label="Labels and the question for each">
        {target.labels.map((entry, position) => (
          <li key={position} className={styles.pair}>
            <SelectField
              className={styles.pairField}
              label="Yes/no question"
              value={entry.question}
              options={withCurrent(
                names.map(toOption),
                entry.question,
                questions[entry.question] ? 'wrong type of question' : 'no longer a question',
              )}
              disabled={disabled}
              onChange={(question) => {
                changePair(position, { question });
              }}
            />
            <SelectField
              className={styles.pairField}
              label="Is yes when the column lists"
              value={entry.label}
              options={withCurrent(
                (column?.values ?? []).map(toOption),
                entry.label,
                'not in the data',
              )}
              disabled={disabled}
              onChange={(label) => {
                changePair(position, { label });
              }}
            />
            <Button
              size="small"
              appearance="subtle"
              icon={<DismissRegular />}
              disabledFocusable={disabled}
              aria-label={`Remove the label ${entry.label}`}
              onClick={() => {
                updateTarget(index, {
                  ...target,
                  labels: target.labels.filter((_entry, at) => at !== position),
                });
              }}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <div className={shared.controls}>
        <Button
          size="small"
          icon={<AddRegular />}
          disabledFocusable={disabled || next === null}
          onClick={() => {
            if (next) updateTarget(index, { ...target, labels: [...target.labels, next] });
          }}
        >
          Add a label
        </Button>
        {next === null && (
          <span className={shared.note}>
            Every yes/no question has a label. Add another yes/no question to add one.
          </span>
        )}
      </div>
    </div>
  );
}

export interface TargetRowProps {
  index: number;
  target: EvalTarget;
  questions: QuestionSet;
  columns: readonly LabelColumn[];
  /** The problems found with this target. */
  issues: readonly ValidationIssue[];
  disabled: boolean;
  announce: (message: string) => void;
  /** Called after the target is removed, so focus can move somewhere that still exists. */
  onRemoved: () => void;
}

/** One thing the answers are scored against: a question, the column holding the correct answer, and what counts as positive. */
export function TargetRow({
  index,
  target,
  questions,
  columns,
  issues,
  disabled,
  announce,
  onRemoved,
}: TargetRowProps): ReactElement {
  const styles = useStyles();
  const shared = useEvaluateStyles();
  const headingId = useId();
  const title = `${TARGET_KIND_LABELS[target.kind]}: ${targetLabel(target)}`;
  const fields = { index, questions, columns, disabled };

  return (
    <li className={styles.row}>
      <div role="group" aria-labelledby={headingId} className={shared.stack}>
        <div className={styles.head}>
          <h3 id={headingId} className={shared.subhead}>
            {title}
          </h3>
          <Button
            size="small"
            appearance="subtle"
            icon={<DeleteRegular />}
            disabledFocusable={disabled}
            aria-label={`Remove the target ${title}`}
            onClick={() => {
              removeTarget(index);
              announce(`Removed the target ${title}.`);
              onRemoved();
            }}
          >
            Remove
          </Button>
        </div>
        <p className={shared.note}>{TARGET_KIND_SUMMARIES[target.kind]}</p>
        {target.kind === 'binary' && <BinaryFields {...fields} target={target} />}
        {target.kind === 'multiclass' && <MulticlassFields {...fields} target={target} />}
        {target.kind === 'ordinal' && (
          <div className={shared.fields}>
            <QuestionField
              index={index}
              kind="ordinal"
              current={target.question}
              questions={questions}
              disabled={disabled}
            />
            <ColumnField
              index={index}
              kind="ordinal"
              current={target.labelColumn}
              columns={columns}
              disabled={disabled}
              label="Column with the correct level"
            />
          </div>
        )}
        {target.kind === 'multilabel' && <MultilabelFields {...fields} target={target} />}
        <IssueList issues={issues} />
      </div>
    </li>
  );
}
