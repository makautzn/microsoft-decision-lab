import { isLabError, labError, type LabError } from '@shared/index';

/** Lets server code throw a structured LabError and keep a stack for diagnosis. */
export class LabException extends Error {
  readonly error: LabError;

  constructor(error: LabError) {
    super(error.message);
    this.name = 'LabException';
    this.error = error;
  }
}

export function toLabError(value: unknown): LabError {
  if (value instanceof LabException) return value.error;
  if (isLabError(value)) return value;
  return labError('internal', 'The lab server hit an unexpected problem.', {
    hint: 'Check the terminal that is running the lab for details, then try again.',
  });
}
