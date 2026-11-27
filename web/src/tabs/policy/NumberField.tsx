import type { ReactElement } from 'react';
import { Field, Input } from '@fluentui/react-components';
import { fieldProblem, type FieldName } from './fields';
import { editField, usePolicyStore } from './policyStore';
import { usePolicyStyles } from './styles';

export interface NumberFieldProps {
  name: FieldName;
  /** Names the quantity and its unit, for example "Cost of one missed fraud (US dollars)". */
  label: string;
  /** Shown under the field while it has no problem. */
  hint?: string;
  /** Written inside the input before the number, for example "$". The label also names the unit. */
  before?: string;
  after?: string;
  inputMode?: 'decimal' | 'numeric' | 'text';
  /** Called with the typed text after every edit. */
  onEdit?: (text: string) => void;
  /** Placement of the field inside a grid of fields. */
  className?: string;
}

/**
 * A number the person can type. The typed text is kept as typed; when it is not a valid number, the
 * calculation keeps using the last valid one and the field says so in words.
 */
export function NumberField({
  name,
  label,
  hint,
  before,
  after,
  inputMode = 'decimal',
  onEdit,
  className,
}: NumberFieldProps): ReactElement {
  const styles = usePolicyStyles();
  const { texts, values } = usePolicyStore();
  const text = texts[name];
  const problem = fieldProblem(name, text, values[name]);
  return (
    <Field
      className={className}
      label={label}
      hint={problem ? undefined : hint}
      validationState={problem ? 'error' : 'none'}
      validationMessage={
        problem ? { children: problem, className: styles.fieldMessage } : undefined
      }
    >
      <Input
        value={text}
        inputMode={inputMode}
        autoComplete="off"
        spellCheck={false}
        contentBefore={before}
        contentAfter={after}
        onChange={(_event, data) => {
          editField(name, data.value);
          onEdit?.(data.value);
        }}
      />
    </Field>
  );
}
