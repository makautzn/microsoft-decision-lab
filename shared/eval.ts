import { z } from 'zod';
import { QuestionsSchema, type DecisionRequest } from './decision/schema';
import type { ValidationIssue } from './decision/issues';
import type { DatasetManifest } from './dataset';

const nonEmpty = z.string().min(1);
const labelValue = z.union([z.string(), z.number(), z.boolean()]);

/** One question's positive class against a label column. The question is a noul, a score, or a choice with `positiveOption`. */
export const BinaryTargetSchema = z.strictObject({
  kind: z.literal('binary'),
  name: nonEmpty.optional(),
  question: nonEmpty,
  /** For a choice question: the option whose probability is the positive-class score. */
  positiveOption: nonEmpty.optional(),
  labelColumn: nonEmpty,
  /** The label value that counts as positive (for example "fraud" or true). */
  positive: labelValue,
});

/** A choice question against a label column holding the option name. */
export const MulticlassTargetSchema = z.strictObject({
  kind: z.literal('multiclass'),
  name: nonEmpty.optional(),
  question: nonEmpty,
  labelColumn: nonEmpty,
  /** The option meaning "cannot tell"; counted separately as abstention. */
  abstain: nonEmpty.optional(),
});

/** A score question against a label column holding the level index (0 for the lowest level). */
export const OrdinalTargetSchema = z.strictObject({
  kind: z.literal('ordinal'),
  name: nonEmpty.optional(),
  question: nonEmpty,
  labelColumn: nonEmpty,
});

/** One noul per label, against a label column that holds a list of labels. */
export const MultilabelTargetSchema = z.strictObject({
  kind: z.literal('multilabel'),
  name: nonEmpty.optional(),
  labelColumn: nonEmpty,
  labels: z.array(z.strictObject({ question: nonEmpty, label: nonEmpty })).min(1),
});

export const EvalTargetSchema = z.discriminatedUnion('kind', [
  BinaryTargetSchema,
  MulticlassTargetSchema,
  OrdinalTargetSchema,
  MultilabelTargetSchema,
]);

export const EvalTaskSchema = z.strictObject({
  datasetId: nonEmpty,
  /** `template` renders a string from `stateTemplate`; `json` sends the chosen fields as an object. */
  stateMode: z.enum(['template', 'json']),
  /** Text with {{field}} placeholders. */
  stateTemplate: z.string().default(''),
  stateFields: z.array(nonEmpty).default([]),
  questions: QuestionsSchema,
  /** The first target is the primary one shown in headline metrics. */
  targets: z.array(EvalTargetSchema).min(1),
  sliceColumns: z.array(nonEmpty).default([]),
  /** Column holding the customer's current engine score (0 to 1), plotted next to the model. */
  baselineColumn: nonEmpty.optional(),
  idColumn: nonEmpty.optional(),
});

export type BinaryTarget = z.infer<typeof BinaryTargetSchema>;
export type MulticlassTarget = z.infer<typeof MulticlassTargetSchema>;
export type OrdinalTarget = z.infer<typeof OrdinalTargetSchema>;
export type MultilabelTarget = z.infer<typeof MultilabelTargetSchema>;
export type EvalTarget = z.infer<typeof EvalTargetSchema>;
export type EvalTask = z.infer<typeof EvalTaskSchema>;

export function targetQuestions(target: EvalTarget): string[] {
  return target.kind === 'multilabel'
    ? target.labels.map((entry) => entry.question)
    : [target.question];
}

export function targetLabel(target: EvalTarget): string {
  if (target.name) return target.name;
  return target.kind === 'multilabel' ? target.labelColumn : target.question;
}

/** The request a batch run sends for one record: the task's questions with the rendered state. */
export function requestForRecord(
  task: Pick<EvalTask, 'questions'>,
  state: DecisionRequest['state'],
): DecisionRequest {
  return { state, questions: task.questions };
}

/** Checks that targets, columns and questions fit together; `manifest` adds column checks when available. */
export function validateEvalTask(task: EvalTask, manifest?: DatasetManifest): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (
    severity: ValidationIssue['severity'],
    code: string,
    path: string,
    message: string,
  ): void => {
    issues.push({ severity, code, path, message });
  };

  if (Object.keys(task.questions).length === 0) {
    add('error', 'eval.questions.empty', 'questions', 'Add at least one question to evaluate.');
  }
  if (task.stateMode === 'template' && task.stateTemplate.trim() === '') {
    add(
      'error',
      'eval.state.template_empty',
      'stateTemplate',
      'Write a state template, for example "Order {{order_id}}: {{notes}}".',
    );
  }
  if (task.stateMode === 'json' && task.stateFields.length === 0) {
    add(
      'error',
      'eval.state.fields_empty',
      'stateFields',
      'Choose at least one field to send as the state.',
    );
  }

  task.targets.forEach((target, index) => {
    const path = `targets[${index}]`;
    for (const name of targetQuestions(target)) {
      const question = task.questions[name];
      if (!question) {
        add(
          'error',
          'eval.target.question_missing',
          path,
          `The target refers to question "${name}", which does not exist.`,
        );
        continue;
      }
      const expected =
        target.kind === 'multiclass'
          ? 'choice'
          : target.kind === 'ordinal'
            ? 'score'
            : target.kind === 'multilabel'
              ? 'noul'
              : undefined;
      if (expected && question.type !== expected) {
        add(
          'error',
          'eval.target.question_type',
          path,
          `A ${target.kind} target needs a ${expected} question, but "${name}" is ${question.type}.`,
        );
      }
      if (target.kind === 'binary') {
        if (question.type === 'choice') {
          if (!target.positiveOption)
            add(
              'error',
              'eval.target.positive_option',
              path,
              `"${name}" is a choice question: set positiveOption to the option that means positive.`,
            );
          else if (!(target.positiveOption in question.criteria))
            add(
              'error',
              'eval.target.positive_option',
              path,
              `"${target.positiveOption}" is not an option of "${name}".`,
            );
        } else if (target.positiveOption) {
          add(
            'warning',
            'eval.target.positive_option_ignored',
            path,
            `positiveOption is only used with choice questions.`,
          );
        }
      }
      if (
        target.kind === 'multiclass' &&
        target.abstain &&
        question.type === 'choice' &&
        !(target.abstain in question.criteria)
      ) {
        add(
          'warning',
          'eval.target.abstain',
          path,
          `"${target.abstain}" is not an option of "${name}".`,
        );
      }
    }
  });

  if (manifest) {
    const columns = new Set(manifest.fields.map((field) => field.name));
    const need = (column: string | undefined, path: string): void => {
      if (column && !columns.has(column))
        add(
          'error',
          'eval.column.missing',
          path,
          `The dataset "${manifest.id}" has no column "${column}".`,
        );
    };
    task.targets.forEach((target, index) =>
      need(target.labelColumn, `targets[${index}].labelColumn`),
    );
    task.stateFields.forEach((column, index) => need(column, `stateFields[${index}]`));
    task.sliceColumns.forEach((column, index) => need(column, `sliceColumns[${index}]`));
    need(task.baselineColumn, 'baselineColumn');
    need(task.idColumn, 'idColumn');
    for (const field of task.stateTemplate.matchAll(/\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g))
      need(field[1], 'stateTemplate');
  }
  return issues;
}
