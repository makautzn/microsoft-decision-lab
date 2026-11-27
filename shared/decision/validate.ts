import type { z } from 'zod';
import { validateAssets } from './assets';
import { hasErrors, type ValidationIssue } from './issues';
import { isAbstentionOption, LIMITS } from './limits';
import { DecisionRequestSchema, type DecisionRequest, type Question } from './schema';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const blank = (value: string | undefined | null): boolean => !value || value.trim().length === 0;

/** The one key a JSON object cannot hold as an ordinary property: schema parsing drops it without a word. */
export const RESERVED_KEY = '__proto__';

export const isReservedKey = (name: string): boolean => name === RESERVED_KEY;

export const reservedKeyMessage = (what: string): string =>
  `"${RESERVED_KEY}" is reserved and cannot be used as ${what}. Choose another name.`;

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 } as const;

export function sortIssues(issues: readonly ValidationIssue[]): ValidationIssue[] {
  return [...issues].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

/**
 * Tidies pasted JSON before schema validation: drops a top-level `model` (the lab sets it from the
 * connection) and accepts `question` as an alias of `instructions`.
 */
export function normalizeRequestInput(input: unknown): {
  value: unknown;
  issues: ValidationIssue[];
} {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) return { value: input, issues };

  const value: Record<string, unknown> = { ...input };
  if ('model' in value) {
    delete value.model;
    issues.push({
      severity: 'info',
      code: 'request.model_ignored',
      path: 'model',
      message:
        'The "model" field is ignored: the lab sends the deployment name from the connection settings.',
    });
  }

  if (isRecord(value.questions)) {
    const entries: [string, unknown][] = [];
    for (const [name, question] of Object.entries(value.questions)) {
      if (isRecord(question) && 'question' in question && !('instructions' in question)) {
        const { question: text, ...rest } = question;
        entries.push([name, { ...rest, instructions: text }]);
        issues.push({
          severity: 'info',
          code: 'question.key_renamed',
          path: `questions.${name}`,
          message:
            'Renamed "question" to "instructions", the field name used in the Learn article.',
        });
      } else {
        entries.push([name, question]);
      }
    }
    // Not assignment: `questions["__proto__"] = x` would replace the prototype instead of adding a key.
    value.questions = Object.fromEntries(entries);
  }
  return { value, issues };
}

function describeZodIssue(issue: z.core.$ZodIssue): { code: string; message: string } {
  if (issue.code === 'unrecognized_keys') {
    const keys = issue.keys.map((key) => `"${key}"`).join(', ');
    return {
      code: 'schema.unknown_field',
      message: `Unknown field${issue.keys.length > 1 ? 's' : ''}: ${keys}. Questions accept "type", "instructions" and "criteria".`,
    };
  }
  if (issue.code === 'invalid_union') {
    const last = issue.path[issue.path.length - 1];
    return last === 'state'
      ? { code: 'schema.state', message: 'The state must be a string, an array or an object.' }
      : {
          code: 'schema.question_type',
          message: 'Each question needs a "type" of noul, choice or score.',
        };
  }
  return { code: `schema.${issue.code}`, message: issue.message };
}

export function zodIssuesToValidation(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => {
    const { code, message } = describeZodIssue(issue);
    return { severity: 'error', code, path: issue.path.map(String).join('.'), message };
  });
}

function isEmptyState(state: DecisionRequest['state']): boolean {
  if (typeof state === 'string') return blank(state);
  if (Array.isArray(state)) return state.length === 0;
  return Object.keys(state).length === 0;
}

/** For editors that hold questions as rows: flags empty and duplicate names. */
export function validateQuestionNames(names: readonly string[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const seen = new Set<string>();
  names.forEach((name, index) => {
    const trimmed = name.trim();
    if (!trimmed) {
      issues.push({
        severity: 'error',
        code: 'question.name.empty',
        path: `questions[${index}]`,
        message: 'Every question needs a name; answers are returned under it.',
      });
    } else if (isReservedKey(trimmed)) {
      issues.push({
        severity: 'error',
        code: 'question.name.reserved',
        path: `questions.${trimmed}`,
        message: reservedKeyMessage('a question name'),
      });
    } else if (seen.has(trimmed)) {
      issues.push({
        severity: 'error',
        code: 'question.name.duplicate',
        path: `questions.${trimmed}`,
        message: `Two questions are named "${trimmed}". Names must be unique.`,
      });
    }
    seen.add(trimmed);
  });
  return issues;
}

function validateQuestion(name: string, question: Question): ValidationIssue[] {
  const path = `questions.${name}`;
  const issues: ValidationIssue[] = [];
  const add = (issue: Omit<ValidationIssue, 'path'> & { path?: string }): void => {
    issues.push({ ...issue, path: issue.path ?? path });
  };

  if (blank(name))
    add({
      severity: 'error',
      code: 'question.name.empty',
      message: 'A question has an empty name.',
    });

  switch (question.type) {
    case 'noul': {
      const hasTrue = !blank(question.criteria?.true);
      const hasFalse = !blank(question.criteria?.false);
      if (blank(question.instructions) && !hasTrue && !hasFalse) {
        add({
          severity: 'error',
          code: 'question.noul.empty',
          message: `"${name}" has no instructions and no criteria, so there is nothing to decide.`,
          fix: 'Describe the yes/no question in the instructions, or describe when it is true and false.',
        });
      } else if (hasTrue !== hasFalse) {
        add({
          severity: 'info',
          code: 'question.noul.one_sided',
          path: `${path}.criteria`,
          message: `"${name}" describes only the ${hasTrue ? 'true' : 'false'} case. That is allowed; describing both usually makes the probability easier to interpret.`,
        });
      }
      break;
    }
    case 'choice': {
      const options = Object.keys(question.criteria);
      if (options.length === 0) {
        add({
          severity: 'error',
          code: 'question.choice.no_options',
          path: `${path}.criteria`,
          message: `"${name}" has no options.`,
        });
        break;
      }
      if (options.some(blank)) {
        add({
          severity: 'error',
          code: 'question.choice.empty_option',
          path: `${path}.criteria`,
          message: `"${name}" has an option with an empty name.`,
        });
      }
      if (options.length > LIMITS.choiceOptions.max) {
        add({
          severity: 'warning',
          code: 'question.choice.too_many_options',
          path: `${path}.criteria`,
          message: `"${name}" has ${options.length} options. Microsoft's Azure Databricks reference for this question type gives a maximum of ${LIMITS.choiceOptions.max} and the Foundry article names none, so the service may refuse it.`,
        });
      }
      if (options.length === 1) {
        add({
          severity: 'info',
          code: 'question.choice.single_option',
          path: `${path}.criteria`,
          message: `"${name}" has a single option, so it will always win. Add at least one alternative.`,
        });
      } else if (!options.some(isAbstentionOption)) {
        add({
          severity: 'info',
          code: 'question.choice.no_abstention',
          path: `${path}.criteria`,
          message: `"${name}" has no abstention option. Adding one such as "cannot_tell" lets uncertain cases stay uncertain instead of being forced into a label.`,
          fix: 'Add an option such as "cannot_tell".',
        });
      }
      if (options.some((option) => /^\d+$/.test(option))) {
        add({
          severity: 'info',
          code: 'question.choice.numeric_options',
          path: `${path}.criteria`,
          message: `"${name}" has option names that are plain integers. JSON objects list those first and in ascending order, so their order cannot be changed. Use names like "option_1" if order matters.`,
        });
      }
      if (
        blank(question.instructions) &&
        Object.values(question.criteria).every((description) => blank(description))
      ) {
        add({
          severity: 'info',
          code: 'question.choice.undescribed',
          message: `"${name}" has no instructions and no option descriptions, so the model only sees the option names.`,
        });
      }
      break;
    }
    case 'score': {
      const levels = question.criteria;
      if (levels.length === 0) {
        add({
          severity: 'error',
          code: 'question.score.no_levels',
          path: `${path}.criteria`,
          message: `"${name}" has no levels.`,
        });
        break;
      }
      if (levels.some(blank)) {
        add({
          severity: 'error',
          code: 'question.score.empty_level',
          path: `${path}.criteria`,
          message: `"${name}" has a level with no description.`,
        });
      }
      if (levels.length > LIMITS.scoreLevels.max) {
        add({
          severity: 'warning',
          code: 'question.score.too_many_levels',
          path: `${path}.criteria`,
          message: `"${name}" has ${levels.length} levels. Microsoft's Azure Databricks reference for this question type gives a maximum of ${LIMITS.scoreLevels.max} and the Foundry article names none, so the service may refuse it.`,
        });
      }
      if (levels.length === 1) {
        add({
          severity: 'info',
          code: 'question.score.single_level',
          path: `${path}.criteria`,
          message: `"${name}" has a single level, so the score is always 0.`,
        });
      }
      if (new Set(levels.map((level) => level.trim().toLowerCase())).size < levels.length) {
        add({
          severity: 'warning',
          code: 'question.score.duplicate_levels',
          path: `${path}.criteria`,
          message: `"${name}" repeats a level description. Levels are ordered from lowest to highest and should be distinct.`,
        });
      }
      break;
    }
  }
  return issues;
}

/** Semantic checks on a request that already matches the schema. */
export function validateDecisionRequest(request: DecisionRequest): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (isEmptyState(request.state)) {
    issues.push({
      severity: 'error',
      code: 'state.empty',
      path: 'state',
      message: 'The state is empty. Describe the situation the questions are about.',
    });
  }
  const entries = Object.entries(request.questions);
  if (entries.length === 0) {
    issues.push({
      severity: 'error',
      code: 'questions.empty',
      path: 'questions',
      message: 'Add at least one question.',
    });
  }
  for (const [name, question] of entries) issues.push(...validateQuestion(name, question));
  issues.push(...validateAssets(request));
  return sortIssues(issues);
}

export interface RequestCheck {
  /** The parsed request, or null when it does not match the schema. */
  request: DecisionRequest | null;
  issues: ValidationIssue[];
  /** True when the request parsed and has no error-level issues. */
  valid: boolean;
}

/** Reports `__proto__` keys in raw input, before schema parsing would drop them and leave a confusing result. */
function reservedKeyIssues(input: unknown): ValidationIssue[] {
  if (!isRecord(input)) return [];
  const issues: ValidationIssue[] = [];
  const has = (value: Record<string, unknown>): boolean =>
    Object.prototype.hasOwnProperty.call(value, RESERVED_KEY);
  const { questions, assets } = input;
  if (isRecord(questions)) {
    if (has(questions)) {
      issues.push({
        severity: 'error',
        code: 'question.name.reserved',
        path: 'questions',
        message: reservedKeyMessage('a question name'),
      });
    }
    for (const [name, question] of Object.entries(questions)) {
      if (isRecord(question) && isRecord(question.criteria) && has(question.criteria)) {
        issues.push({
          severity: 'error',
          code: 'question.choice.reserved_option',
          path: `questions.${name}.criteria`,
          message: reservedKeyMessage('an option name'),
        });
      }
    }
  }
  if (isRecord(assets) && has(assets)) {
    issues.push({
      severity: 'error',
      code: 'asset.name.reserved',
      path: 'assets',
      message: reservedKeyMessage('an image name'),
    });
  }
  return issues;
}

export function checkDecisionRequest(input: unknown): RequestCheck {
  // Scan the raw input: the reserved key must be seen before anything can drop it.
  const reserved = reservedKeyIssues(input);
  const { value, issues: notes } = normalizeRequestInput(input);
  if (reserved.length > 0)
    return { request: null, issues: sortIssues([...reserved, ...notes]), valid: false };
  const parsed = DecisionRequestSchema.safeParse(value);
  if (!parsed.success) {
    return {
      request: null,
      issues: sortIssues([...zodIssuesToValidation(parsed.error), ...notes]),
      valid: false,
    };
  }
  const issues = sortIssues([...validateDecisionRequest(parsed.data), ...notes]);
  return { request: parsed.data, issues, valid: !hasErrors(issues) };
}

export function checkDecisionRequestJson(text: string): RequestCheck {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'invalid JSON';
    return {
      request: null,
      valid: false,
      issues: [
        {
          severity: 'error',
          code: 'json.syntax',
          path: '',
          message: `The JSON could not be parsed: ${reason}`,
        },
      ],
    };
  }
  return checkDecisionRequest(input);
}
