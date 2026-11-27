import type { Response } from 'express';
import type { ZodError, ZodType } from 'zod';
import { httpStatusForCode, labError, type LabError, type ValidationIssue } from '@shared/index';

const MIN_SECRET_LENGTH = 6;

export function sendFailure(res: Response, error: LabError): void {
  res.status(httpStatusForCode(error.code)).json({ ok: false, error });
}

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function invalidRequest(
  message: string,
  issues: ValidationIssue[],
  hint?: string,
): LabError {
  return labError('invalid_request', message, { issues, ...(hint ? { hint } : {}) });
}

export const notAnObject = (subject: string): LabError =>
  invalidRequest(`The ${subject} must be sent as a JSON object.`, [
    {
      severity: 'error',
      code: 'body.not_object',
      path: '',
      message: `Send the ${subject} as a JSON object with the Content-Type application/json.`,
    },
  ]);

/** Masks user-supplied secrets in free text an upstream service could have echoed back. */
export function scrubText(text: string, secrets: readonly string[]): string {
  let result = text;
  for (const secret of secrets) {
    if (secret.length >= MIN_SECRET_LENGTH) result = result.split(secret).join('[redacted]');
  }
  return result;
}

export function scrubError(error: LabError, secrets: readonly string[]): LabError {
  if (!secrets.some((secret) => secret.length >= MIN_SECRET_LENGTH)) return error;
  const scrubbed: LabError = { ...error, message: scrubText(error.message, secrets) };
  if (error.hint !== undefined) scrubbed.hint = scrubText(error.hint, secrets);
  if (error.detail !== undefined) scrubbed.detail = scrubText(error.detail, secrets);
  if (error.issues) {
    scrubbed.issues = error.issues.map((issue) => ({
      ...issue,
      message: scrubText(issue.message, secrets),
      ...(issue.fix === undefined ? {} : { fix: scrubText(issue.fix, secrets) }),
    }));
  }
  return scrubbed;
}

/** Validates the small control bodies (connection, mode, recording) and reports field-level issues. */
export function parseControlBody<T>(
  schema: ZodType<T>,
  body: unknown,
  subject: string,
): { ok: true; value: T } | { ok: false; error: LabError } {
  if (!isPlainObject(body)) return { ok: false, error: notAnObject(subject) };
  const parsed = schema.safeParse(body);
  if (parsed.success) return { ok: true, value: parsed.data };
  return {
    ok: false,
    error: invalidRequest(`The ${subject} is not valid.`, zodToIssues(parsed.error)),
  };
}

/** Field-level issues for the small control bodies (connection, mode, recording). */
export function zodToIssues(error: ZodError): ValidationIssue[] {
  return error.issues.map((issue) => {
    if (issue.code === 'unrecognized_keys') {
      const keys = issue.keys.map((key) => `"${key}"`).join(', ');
      return {
        severity: 'error',
        code: 'schema.unknown_field',
        path: issue.path.map(String).join('.'),
        message: `Unknown field${issue.keys.length > 1 ? 's' : ''}: ${keys}.`,
      };
    }
    return {
      severity: 'error',
      code: `schema.${issue.code}`,
      path: issue.path.map(String).join('.'),
      message: issue.message,
    };
  });
}
