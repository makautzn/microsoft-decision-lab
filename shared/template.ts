import type { DatasetRecord, DatasetValue } from './dataset';
import type { EvalTask } from './eval';

const PLACEHOLDER = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;

/** Field names used in a template, unique and in order of first use. */
export function templateFields(template: string): string[] {
  const names: string[] = [];
  for (const match of template.matchAll(PLACEHOLDER)) {
    const name = match[1];
    if (name !== undefined && !names.includes(name)) names.push(name);
  }
  return names;
}

export function formatValue(value: DatasetValue | undefined): string {
  if (value === undefined || value === null) return 'n/a';
  if (Array.isArray(value)) return value.length === 0 ? 'none' : value.join(', ');
  return String(value);
}

/** Replaces {{field}} placeholders. Fields the record does not have are listed in `missing`. */
export function renderTemplate(
  template: string,
  record: DatasetRecord,
): { text: string; missing: string[] } {
  const missing: string[] = [];
  const text = template.replace(PLACEHOLDER, (_whole, name: string) => {
    if (!(name in record)) {
      if (!missing.includes(name)) missing.push(name);
      return '';
    }
    return formatValue(record[name]);
  });
  return { text, missing };
}

/** Builds the state sent for one record according to the task's state settings. */
export function recordToState(
  task: Pick<EvalTask, 'stateMode' | 'stateTemplate' | 'stateFields'>,
  record: DatasetRecord,
): { state: string | Record<string, unknown>; missing: string[] } {
  if (task.stateMode === 'template') {
    const { text, missing } = renderTemplate(task.stateTemplate, record);
    return { state: text, missing };
  }
  const missing = task.stateFields.filter((field) => !(field in record));
  const state = Object.fromEntries(
    task.stateFields.filter((field) => field in record).map((field) => [field, record[field]]),
  );
  return { state, missing };
}
