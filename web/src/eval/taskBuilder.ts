import {
  isAbstentionOption,
  matchesPositive,
  parseLabelList,
  sortIssues,
  targetQuestions,
  templateFields,
  validateEvalTask,
  type BinaryTarget,
  type DatasetField,
  type DatasetManifest,
  type DatasetRecord,
  type EvalTarget,
  type EvalTask,
  type MulticlassTarget,
  type MultilabelTarget,
  type OrdinalTarget,
  type Question,
  type ValidationIssue,
} from '@shared/index';
import { isListValue } from './datasetStats';

/**
 * Turning what the Evaluate tab holds into an `EvalTask`, checking it against the dataset, and suggesting which
 * label column each question should be scored against. Pure functions: no React, no network.
 */

export type StateMode = EvalTask['stateMode'];
export type TargetKind = EvalTarget['kind'];
export type QuestionSet = Readonly<Record<string, Question>>;
export type LabelValue = string | number | boolean;

export const TARGET_KINDS: readonly TargetKind[] = [
  'binary',
  'multiclass',
  'ordinal',
  'multilabel',
];

export const TARGET_KIND_LABELS: Readonly<Record<TargetKind, string>> = {
  binary: 'Yes or no',
  multiclass: 'One category',
  ordinal: 'Score level',
  multilabel: 'Several labels',
};

export const TARGET_KIND_SUMMARIES: Readonly<Record<TargetKind, string>> = {
  binary:
    'A yes/no question, or one option of a choice question, against a column that marks the positive records.',
  multiclass: 'A choice question against a column that holds the correct option.',
  ordinal: 'A score question against a column that holds the correct level, counted from 0.',
  multilabel:
    'One yes/no question per label, against a column that lists the labels each record has.',
};

/** The question types a target of each kind can score. */
const QUESTION_TYPES_FOR_KIND: Readonly<Record<TargetKind, readonly Question['type'][]>> = {
  binary: ['noul', 'score', 'choice'],
  multiclass: ['choice'],
  ordinal: ['score'],
  multilabel: ['noul'],
};

/** Names of the questions a target of this kind can use, in question order. */
export function compatibleQuestions(kind: TargetKind, questions: QuestionSet): string[] {
  const types = QUESTION_TYPES_FOR_KIND[kind];
  return Object.entries(questions)
    .filter(([, question]) => types.includes(question.type))
    .map(([name]) => name);
}

/** The options of a choice question, in order; empty for any other question or none. */
export function optionsOf(question: Question | undefined): string[] {
  return question?.type === 'choice' ? Object.keys(question.criteria) : [];
}

function levelsOf(question: Question | undefined): number {
  return question?.type === 'score' ? question.criteria.length : 0;
}

// ---------------------------------------------------------------------------------------------------
// The state

export function fieldNamed(manifest: DatasetManifest, name: string): DatasetField | undefined {
  return manifest.fields.find((field) => field.name === name);
}

/**
 * The columns the model may be shown: the dataset's state columns, then its id column. Label, slice, baseline and
 * meta columns are never inputs, because each would hand the model the answer or the comparison.
 */
export function inputColumns(manifest: DatasetManifest): string[] {
  const names = manifest.fields
    .filter((field) => field.role === 'state')
    .map((field) => field.name);
  if (!names.includes(manifest.idColumn)) names.push(manifest.idColumn);
  return names;
}

/** The fields a JSON state starts with: the state columns, without the id. */
export function defaultStateFields(manifest: DatasetManifest): string[] {
  return manifest.fields.filter((field) => field.role === 'state').map((field) => field.name);
}

function humanise(name: string): string {
  const text = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A starting template with one line per column, for example `Declared value usd: {{declared_value_usd}}`. */
export function defaultTemplate(columns: readonly string[]): string {
  return columns.map((name) => `${humanise(name)}: {{${name}}}`).join('\n');
}

/** Puts `{{field}}` at the selection, replacing any selected text. The caret lands after it. */
export function insertPlaceholder(
  template: string,
  field: string,
  selection?: { start: number; end: number },
): { text: string; caret: number } {
  const token = `{{${field}}}`;
  const start = Math.min(Math.max(selection?.start ?? template.length, 0), template.length);
  const end = Math.min(Math.max(selection?.end ?? start, start), template.length);
  return {
    text: template.slice(0, start) + token + template.slice(end),
    caret: start + token.length,
  };
}

/** The columns the state reads: the placeholders of a template, or the chosen fields. */
export function stateColumnsOf(
  task: Pick<EvalTask, 'stateMode' | 'stateTemplate' | 'stateFields'>,
): string[] {
  return task.stateMode === 'template' ? templateFields(task.stateTemplate) : [...task.stateFields];
}

// ---------------------------------------------------------------------------------------------------
// Building the task

export interface TaskInputs {
  manifest: DatasetManifest;
  stateMode: StateMode;
  stateTemplate: string;
  stateFields: readonly string[];
  questions: QuestionSet;
  targets: readonly EvalTarget[];
  sliceColumns: readonly string[];
  baselineColumn: string | null;
}

/**
 * The task the tab runs. Only the active state mode's setting is kept, so switching modes and back never changes
 * the requests of a run in the other mode. The question objects are passed through as they are.
 */
export function buildEvalTask(inputs: TaskInputs): EvalTask {
  const task: EvalTask = {
    datasetId: inputs.manifest.id,
    stateMode: inputs.stateMode,
    stateTemplate: inputs.stateMode === 'template' ? inputs.stateTemplate : '',
    stateFields: inputs.stateMode === 'json' ? [...inputs.stateFields] : [],
    questions: { ...inputs.questions },
    targets: [...inputs.targets],
    sliceColumns: [...inputs.sliceColumns],
    idColumn: inputs.manifest.idColumn,
  };
  if (inputs.baselineColumn) task.baselineColumn = inputs.baselineColumn;
  return task;
}

// ---------------------------------------------------------------------------------------------------
// Checking the task

const FIXES: Readonly<Record<string, string>> = {
  'eval.state.template_empty': 'Write what the model should read, or insert columns from the list.',
  'eval.state.fields_empty': 'Choose at least one column.',
  'eval.target.question_missing': 'Choose one of the current questions for this target.',
  'eval.target.question_type':
    'Choose a question of the right type, or change the type of the question.',
  'eval.target.positive_option': 'Choose the option that means positive.',
  'eval.column.missing': 'Choose a column the dataset has.',
};

function withFix(issue: ValidationIssue): ValidationIssue {
  const fix = FIXES[issue.code];
  return issue.fix !== undefined || fix === undefined ? issue : { ...issue, fix };
}

function quoted(values: readonly string[], max = 3): string {
  const shown = values.slice(0, max).map((value) => `"${value}"`);
  const extra = values.length - shown.length;
  if (extra > 0) return `${shown.join(', ')} and ${extra} more`;
  const last = shown[shown.length - 1];
  return shown.length > 1 && last !== undefined
    ? `${shown.slice(0, -1).join(', ')} and ${last}`
    : shown.join('');
}

function showValue(value: LabelValue): string {
  return typeof value === 'string' ? `"${value}"` : String(value);
}

/** Distinct values of a scalar column as trimmed text. A list column contributes each of its items. */
function scalarValues(records: readonly DatasetRecord[], column: string): string[] {
  const seen = new Set<string>();
  for (const record of records) {
    const value = record[column];
    if (value === undefined || value === null) continue;
    for (const item of isListValue(value) ? value : [value]) {
      const text = String(item).trim();
      if (text !== '') seen.add(text);
    }
  }
  return [...seen];
}

function listValues(records: readonly DatasetRecord[], column: string): string[] {
  const seen = new Set<string>();
  for (const record of records) for (const label of parseLabelList(record[column])) seen.add(label);
  return [...seen];
}

function stateIssues(task: EvalTask, manifest: DatasetManifest): ValidationIssue[] {
  const roles = new Map(manifest.fields.map((field) => [field.name, field.role] as const));
  const labels = new Set<string>([
    ...manifest.labelColumns,
    ...task.targets.map((target) => target.labelColumn),
  ]);
  const baselines = new Set<string>(
    [manifest.baselineColumn, task.baselineColumn].filter(
      (name): name is string => typeof name === 'string',
    ),
  );
  const slices = new Set<string>([...manifest.sliceColumns, ...task.sliceColumns]);
  const path = task.stateMode === 'template' ? 'stateTemplate' : 'stateFields';
  const issues: ValidationIssue[] = [];
  const blocked = (code: string, message: string): void => {
    issues.push({ severity: 'error', code, path, message, fix: 'Remove it from the state.' });
  };

  for (const column of stateColumnsOf(task)) {
    const role = roles.get(column);
    // A column the dataset does not have is reported by `eval.column.missing`.
    if (role === undefined) continue;
    if (role === 'label' || labels.has(column)) {
      blocked(
        'eval.state.label_leak',
        `The state shows "${column}", the column the answers are scored against. The model would be reading the answer.`,
      );
    } else if (role === 'baseline' || baselines.has(column)) {
      blocked(
        'eval.state.baseline_input',
        `The state shows "${column}", the score of your current engine. Comparing the model with it means nothing if the model can read it.`,
      );
    } else if (role === 'slice' || slices.has(column)) {
      blocked(
        'eval.state.slice_input',
        `"${column}" is used to group the results, not as an input. If the model reads it, the groups are no longer a fair comparison.`,
      );
    } else if (role === 'meta' || role === 'note') {
      blocked(
        'eval.state.meta_input',
        `"${column}" is bookkeeping that can reveal the answer, so the model must not read it.`,
      );
    }
  }
  if (
    task.stateMode === 'template' &&
    task.stateTemplate.trim() !== '' &&
    templateFields(task.stateTemplate).length === 0
  ) {
    issues.push({
      severity: 'warning',
      code: 'eval.state.no_fields',
      path,
      message: 'The template has no {{field}} placeholders, so every record sends the same state.',
      fix: 'Insert the columns the model should read.',
    });
  }
  return issues;
}

function targetIssues(task: EvalTask, records: readonly DatasetRecord[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  task.targets.forEach((target, index) => {
    const path = `targets[${index}]`;
    const add = (
      severity: ValidationIssue['severity'],
      code: string,
      message: string,
      fix: string,
    ): void => {
      issues.push({ severity, code, path, message, fix });
    };
    const column = target.labelColumn;

    if (target.kind === 'multilabel') {
      if (target.labels.length === 0)
        add(
          'error',
          'eval.target.labels_empty',
          'This target has no labels.',
          'Add at least one label with its question.',
        );
      const present = new Set(listValues(records, column).map((label) => label.toLowerCase()));
      const absent = target.labels
        .map((entry) => entry.label)
        .filter((label) => !present.has(label.toLowerCase()));
      if (present.size > 0 && absent.length > 0) {
        add(
          'warning',
          'eval.target.label_absent',
          `No record lists ${quoted(absent)} in "${column}", so nothing can be measured for ${absent.length === 1 ? 'it' : 'them'}.`,
          'Check the spelling of the label, or remove it.',
        );
      }
      return;
    }

    const question = task.questions[target.question];
    if (target.kind === 'binary') {
      let seen = 0;
      let positives = 0;
      for (const record of records) {
        const value = record[column];
        if (value === undefined || value === null) continue;
        seen += 1;
        if (matchesPositive(value, target.positive)) positives += 1;
      }
      if (seen > 0 && positives === 0) {
        add(
          'error',
          'eval.target.positive_absent',
          `No record has ${showValue(target.positive)} in "${column}", so there is nothing for the model to find.`,
          'Choose the value that marks the cases you want to catch.',
        );
      } else if (seen > 0 && positives === seen) {
        add(
          'warning',
          'eval.target.positive_all',
          `Every record has ${showValue(target.positive)} in "${column}", so false alarms cannot be measured.`,
          'Choose another value, or another column.',
        );
      }
    } else if (target.kind === 'multiclass') {
      const options = optionsOf(question);
      const known = new Set(options.map((option) => option.trim().toLowerCase()));
      const unknown =
        options.length === 0
          ? []
          : scalarValues(records, column).filter((value) => !known.has(value.toLowerCase()));
      if (unknown.length > 0) {
        add(
          'warning',
          'eval.target.class_unknown',
          `"${column}" holds ${quoted(unknown)}, which "${target.question}" has no option for. Those records always count as wrong.`,
          `Add an option with that name to "${target.question}", or choose another label column.`,
        );
      }
    } else {
      const levels = levelsOf(question);
      const numbers = scalarValues(records, column).map(Number);
      if (numbers.some((value) => !Number.isInteger(value) || value < 0)) {
        add(
          'warning',
          'eval.target.ordinal_values',
          `"${column}" should hold whole numbers from 0 for the lowest level, and some values are not.`,
          'Choose another label column.',
        );
      } else if (levels > 0 && numbers.length > 0 && Math.max(...numbers) >= levels) {
        add(
          'warning',
          'eval.target.ordinal_range',
          `"${column}" goes up to ${Math.max(...numbers)}, but "${target.question}" has ${levels} levels, numbered 0 to ${levels - 1}.`,
          `Add levels to "${target.question}", or choose another label column.`,
        );
      }
    }
  });
  return issues;
}

/**
 * Everything wrong or doubtful about a task: the checks of `validateEvalTask`, a state that reads a column it must
 * not (label, baseline, slice or meta), a task with no target, and, when `records` are given, targets that the
 * data cannot support (no positive record, labels the question has no option for, levels out of range).
 */
export function checkEvalTask(
  task: EvalTask,
  manifest: DatasetManifest,
  records: readonly DatasetRecord[] = [],
): ValidationIssue[] {
  const issues: ValidationIssue[] = validateEvalTask(task, manifest).map(withFix);
  if (task.targets.length === 0) {
    issues.push({
      severity: 'error',
      code: 'eval.targets.empty',
      path: 'targets',
      message: 'There is no target, so the answers have nothing to be compared with.',
      fix: 'Add a target: choose a question and the label column that holds the correct answer.',
    });
  }
  issues.push(...stateIssues(task, manifest), ...targetIssues(task, records));
  return sortIssues(issues);
}

// ---------------------------------------------------------------------------------------------------
// Label columns

export interface LabelColumn {
  name: string;
  type: DatasetField['type'];
  /** Distinct values as text, most common first. A list column contributes each of its items. */
  values: readonly string[];
  /** Which kinds of target the column can serve, judged from its declared type and its values. */
  binary: boolean;
  multiclass: boolean;
  ordinal: boolean;
  multilabel: boolean;
}

const MAX_CLASSES = 50;
const MAX_ORDINAL = 9;

function distinctByFrequency(records: readonly DatasetRecord[], column: string): string[] {
  const counts = new Map<string, number>();
  for (const record of records) {
    const value = record[column];
    if (value === undefined || value === null) continue;
    for (const item of new Set(
      (isListValue(value) ? value : [value]).map((entry) => String(entry).trim()),
    )) {
      if (item !== '') counts.set(item, (counts.get(item) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([value]) => value);
}

/** The manifest's label columns with what each can serve. Without records the declared type alone decides. */
export function describeLabelColumns(
  manifest: DatasetManifest,
  records: readonly DatasetRecord[] = [],
): LabelColumn[] {
  const known = records.length > 0;
  return manifest.labelColumns.flatMap((name): LabelColumn[] => {
    const field = fieldNamed(manifest, name);
    if (!field) return [];
    const values = distinctByFrequency(records, name);
    const base = {
      name,
      type: field.type,
      values,
      binary: false,
      multiclass: false,
      ordinal: false,
      multilabel: false,
    };
    switch (field.type) {
      case 'boolean':
        return [{ ...base, binary: true }];
      case 'string[]':
        return [{ ...base, multilabel: true }];
      case 'number': {
        const numbers = values.map(Number);
        const whole = numbers.every((value) => Number.isInteger(value) && value >= 0);
        const zeroOne =
          known && numbers.length > 0 && numbers.every((value) => value === 0 || value === 1);
        const levels =
          whole &&
          numbers.length > 0 &&
          Math.max(...numbers) >= 2 &&
          Math.max(...numbers) <= MAX_ORDINAL;
        return [{ ...base, binary: zeroOne, ordinal: known ? levels : true }];
      }
      case 'string':
        return [
          {
            ...base,
            binary: known && values.length === 2,
            multiclass: known ? values.length >= 2 && values.length <= MAX_CLASSES : true,
          },
        ];
    }
  });
}

/** The values a binary target can count as positive, typed as the column stores them. */
export function positiveChoices(column: LabelColumn | undefined): LabelValue[] {
  if (!column) return [];
  if (column.type === 'boolean') return [true, false];
  if (column.type === 'number') return column.values.map(Number).sort((a, b) => a - b);
  return [...column.values];
}

const POSITIVE_WORDS = new Set([
  'true',
  'yes',
  'y',
  '1',
  'fraud',
  'fraudulent',
  'positive',
  'high',
  'flagged',
  'suspicious',
  'risky',
  'discrepancy',
  'mismatch',
  'invalid',
]);

/** The value that most likely means positive: true, 1, a word like "fraud", or else the rarer of two values. */
export function guessPositive(column: LabelColumn): LabelValue | null {
  if (!column.binary) return null;
  if (column.type === 'boolean') return true;
  if (column.type === 'number') return 1;
  const word = column.values.find((value) => POSITIVE_WORDS.has(value.toLowerCase()));
  if (word !== undefined) return word;
  return column.values.length === 2 ? (column.values[1] ?? null) : null;
}

// ---------------------------------------------------------------------------------------------------
// Matching names

const STOP_TOKENS = new Set(['is', 'has', 'have', 'a', 'an', 'the', 'of', 'for', 'to', 'in']);
const GENERIC_TOKENS = new Set([
  'type',
  'types',
  'kind',
  'level',
  'levels',
  'score',
  'class',
  'category',
  'label',
  'labels',
  'status',
  'flag',
  'flags',
  'value',
]);
const MIN_STEM = 3;

function tokensOf(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** The name without a leading "is" or "has", so `is_fraud` and `fraud` compare equal. */
function stemOf(name: string): string {
  const tokens = tokensOf(name);
  while (tokens.length > 1 && STOP_TOKENS.has(tokens[0] ?? '')) tokens.shift();
  return tokens.join('');
}

function distinctiveTokens(name: string): string[] {
  return tokensOf(name).filter((token) => !STOP_TOKENS.has(token) && !GENERIC_TOKENS.has(token));
}

/** 4 for the same name, 3 when one contains the other, 2 when they share a telling word, otherwise 0. */
function nameScore(a: string, b: string): number {
  const stemA = stemOf(a);
  const stemB = stemOf(b);
  if (stemA === '' || stemB === '') return 0;
  if (stemA === stemB) return 4;
  if (
    stemA.length >= MIN_STEM &&
    stemB.length >= MIN_STEM &&
    (stemA.includes(stemB) || stemB.includes(stemA))
  )
    return 3;
  const other = distinctiveTokens(b);
  return distinctiveTokens(a).some((token) => other.includes(token)) ? 2 : 0;
}

/** The value of a list column that a question is named after, if any. */
function matchLabel(questionName: string, values: readonly string[]): string | null {
  let best: string | null = null;
  let bestScore = 2;
  for (const value of values) {
    const score = nameScore(questionName, value);
    if (score > bestScore) {
      best = value;
      bestScore = score;
    }
  }
  return best;
}

/** The option of a choice question that most likely stands for a positive record. */
function guessPositiveOption(options: readonly string[], columnName: string): string | null {
  const named = options.find((option) => nameScore(option, columnName) >= 3);
  if (named !== undefined) return named;
  return options.find((option) => POSITIVE_WORDS.has(option.trim().toLowerCase())) ?? null;
}

// ---------------------------------------------------------------------------------------------------
// Building targets

type SingleKind = 'binary' | 'multiclass' | 'ordinal';

function binaryTarget(
  name: string,
  question: Question | undefined,
  column: LabelColumn,
  lenient: boolean,
): BinaryTarget | null {
  const positive = guessPositive(column) ?? (lenient ? (positiveChoices(column)[0] ?? true) : null);
  if (positive === null) return null;
  const target: BinaryTarget = {
    kind: 'binary',
    question: name,
    labelColumn: column.name,
    positive,
  };
  if (question?.type === 'choice') {
    const options = optionsOf(question);
    const option = guessPositiveOption(options, column.name) ?? (lenient ? options[0] : undefined);
    if (option === undefined) return null;
    target.positiveOption = option;
  }
  return target;
}

function multiclassTarget(
  name: string,
  question: Question | undefined,
  column: LabelColumn,
): MulticlassTarget {
  const target: MulticlassTarget = { kind: 'multiclass', question: name, labelColumn: column.name };
  const abstain = optionsOf(question).find(isAbstentionOption);
  if (abstain !== undefined) target.abstain = abstain;
  return target;
}

function ordinalTarget(name: string, column: LabelColumn): OrdinalTarget {
  return { kind: 'ordinal', question: name, labelColumn: column.name };
}

function multilabelTarget(
  column: LabelColumn,
  labels: MultilabelTarget['labels'],
): MultilabelTarget {
  return { kind: 'multilabel', labelColumn: column.name, labels: [...labels] };
}

/**
 * A new target of this kind for the Add buttons: the first fitting question and label column that no other target
 * uses yet. Null when no question can serve the kind, or the dataset has no label column.
 */
export function blankTarget(
  kind: TargetKind,
  questions: QuestionSet,
  columns: readonly LabelColumn[],
  taken: readonly EvalTarget[] = [],
): EvalTarget | null {
  const names = compatibleQuestions(kind, questions);
  const usedQuestions = new Set(taken.flatMap(targetQuestions));
  const usedColumns = new Set(taken.map((target) => target.labelColumn));
  const column =
    columns.find((candidate) => candidate[kind] && !usedColumns.has(candidate.name)) ??
    columns.find((candidate) => candidate[kind]) ??
    columns[0];
  const name = names.find((candidate) => !usedQuestions.has(candidate)) ?? names[0];
  if (column === undefined || name === undefined) return null;
  const question = questions[name];
  switch (kind) {
    case 'binary':
      return binaryTarget(name, question, column, true);
    case 'multiclass':
      return multiclassTarget(name, question, column);
    case 'ordinal':
      return ordinalTarget(name, column);
    case 'multilabel':
      return multilabelTarget(column, [
        { question: name, label: matchLabel(name, column.values) ?? name },
      ]);
  }
}

/** Points a target at another question, keeping what still applies: a positive option or a "cannot tell" option. */
export function retargetQuestion(
  target: EvalTarget,
  name: string,
  questions: QuestionSet,
): EvalTarget {
  const question = questions[name];
  const options = optionsOf(question);
  switch (target.kind) {
    case 'binary': {
      const next: BinaryTarget = {
        kind: 'binary',
        question: name,
        labelColumn: target.labelColumn,
        positive: target.positive,
      };
      if (target.name !== undefined) next.name = target.name;
      if (question?.type === 'choice') {
        const keep =
          target.positiveOption !== undefined && options.includes(target.positiveOption)
            ? target.positiveOption
            : (guessPositiveOption(options, target.labelColumn) ?? options[0]);
        if (keep !== undefined) next.positiveOption = keep;
      }
      return next;
    }
    case 'multiclass': {
      const next: MulticlassTarget = {
        kind: 'multiclass',
        question: name,
        labelColumn: target.labelColumn,
      };
      if (target.name !== undefined) next.name = target.name;
      const keep =
        target.abstain !== undefined && options.includes(target.abstain)
          ? target.abstain
          : options.find(isAbstentionOption);
      if (keep !== undefined) next.abstain = keep;
      return next;
    }
    case 'ordinal': {
      const next: OrdinalTarget = {
        kind: 'ordinal',
        question: name,
        labelColumn: target.labelColumn,
      };
      if (target.name !== undefined) next.name = target.name;
      return next;
    }
    case 'multilabel':
      return target;
  }
}

/** Points a target at another label column. A binary target takes the new column's likely positive value, because `true` means nothing in a column of words. */
export function retargetColumn(
  target: EvalTarget,
  name: string,
  columns: readonly LabelColumn[],
): EvalTarget {
  if (target.kind !== 'binary') return { ...target, labelColumn: name };
  const column = columns.find((candidate) => candidate.name === name);
  const positive = column ? (guessPositive(column) ?? positiveChoices(column)[0]) : undefined;
  return { ...target, labelColumn: name, positive: positive ?? target.positive };
}

/** The next yes/no question a multilabel target does not use yet, with the label it is named after. */
export function nextLabelPair(
  target: MultilabelTarget,
  questions: QuestionSet,
  column: LabelColumn | undefined,
): MultilabelTarget['labels'][number] | null {
  const used = new Set(target.labels.map((entry) => entry.question));
  const name = compatibleQuestions('multilabel', questions).find(
    (candidate) => !used.has(candidate),
  );
  if (name === undefined) return null;
  return { question: name, label: matchLabel(name, column?.values ?? []) ?? name };
}

// ---------------------------------------------------------------------------------------------------
// Suggesting targets

/** Question types and the kinds of target they can serve, in order of preference. */
const KINDS_FOR_TYPE: Readonly<Record<Question['type'], readonly SingleKind[]>> = {
  noul: ['binary'],
  score: ['ordinal', 'binary'],
  choice: ['multiclass', 'binary'],
};

interface Candidate {
  question: string;
  column: LabelColumn;
  kind: SingleKind;
  score: number;
  preference: number;
  questionIndex: number;
  columnIndex: number;
}

/**
 * Pairs each question with the label column it most likely measures, as a starting point to edit.
 *
 * Names are compared ignoring a leading "is" or "has" (`fraud_risk` and `is_fraud` share "fraud"), and the kind of
 * question must fit the column: a yes/no or score question with a boolean or 0/1 column, a choice question with a
 * column of categories, a score question with a column of levels, several yes/no questions named after the items
 * of a list column. A pair with no name in common is still made when it is the only one left of its kind.
 * A question belongs to at most one target, except that several questions can share one multilabel target.
 * Targets come in the order of the dataset's label columns, so the first is the dataset's primary label.
 */
export function suggestTargets(
  manifest: DatasetManifest,
  questions: QuestionSet,
  records: readonly DatasetRecord[] = [],
): EvalTarget[] {
  const columns = describeLabelColumns(manifest, records);
  const names = Object.keys(questions);
  const usedQuestions = new Set<string>();
  const usedColumns = new Set<string>();
  const found = new Map<string, EvalTarget>();

  const take = (target: EvalTarget): void => {
    found.set(target.labelColumn, target);
    usedColumns.add(target.labelColumn);
    for (const name of targetQuestions(target)) usedQuestions.add(name);
  };
  const free = (type: Question['type']): string[] =>
    names.filter((name) => !usedQuestions.has(name) && questions[name]?.type === type);
  const freeColumns = (kind: TargetKind): LabelColumn[] =>
    columns.filter((column) => column[kind] && !usedColumns.has(column.name));
  const single = (name: string, column: LabelColumn, kind: SingleKind): EvalTarget | null => {
    const question = questions[name];
    if (kind === 'binary') return binaryTarget(name, question, column, false);
    return kind === 'multiclass'
      ? multiclassTarget(name, question, column)
      : ordinalTarget(name, column);
  };

  // Several yes/no questions named after the items of a list column.
  for (const column of columns.filter((candidate) => candidate.multilabel)) {
    const labels = free('noul').flatMap((name) => {
      const label = matchLabel(name, column.values);
      return label === null ? [] : [{ question: name, label }];
    });
    if (labels.length > 0) take(multilabelTarget(column, labels));
  }

  // Pairs with a name in common, the closest names first.
  const candidates: Candidate[] = [];
  names.forEach((name, questionIndex) => {
    const question = questions[name];
    if (!question) return;
    columns.forEach((column, columnIndex) => {
      KINDS_FOR_TYPE[question.type].forEach((kind, preference) => {
        const score = column[kind] ? nameScore(name, column.name) : 0;
        if (score > 0)
          candidates.push({
            question: name,
            column,
            kind,
            score,
            preference,
            questionIndex,
            columnIndex,
          });
      });
    });
  });
  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      a.preference - b.preference ||
      a.questionIndex - b.questionIndex ||
      a.columnIndex - b.columnIndex,
  );
  for (const candidate of candidates) {
    if (usedQuestions.has(candidate.question) || usedColumns.has(candidate.column.name)) continue;
    const target = single(candidate.question, candidate.column, candidate.kind);
    if (target) take(target);
  }

  // Yes/no questions left over, for a list column that none of them is named after.
  const lists = columns.filter((column) => column.multilabel && !usedColumns.has(column.name));
  const leftover = free('noul');
  const only = lists[0];
  if (lists.length === 1 && only && leftover.length >= 2) {
    take(
      multilabelTarget(
        only,
        leftover.map((name) => ({ question: name, label: name })),
      ),
    );
  }

  // The only question and the only column left of a kind belong together.
  const lone = (type: Question['type'], kind: SingleKind): void => {
    const [name, extra] = free(type);
    const [column, otherColumn] = freeColumns(kind);
    if (
      name === undefined ||
      extra !== undefined ||
      column === undefined ||
      otherColumn !== undefined
    )
      return;
    const target = single(name, column, kind);
    if (target) take(target);
  };
  lone('choice', 'multiclass');
  lone('score', 'ordinal');
  lone('noul', 'binary');
  lone('score', 'binary');

  return columns.flatMap((column) => found.get(column.name) ?? []);
}
