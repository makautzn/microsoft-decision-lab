import type { ReactElement } from 'react';
import { Field, Input } from '@fluentui/react-components';
import { useDeployStyles } from './styles';

export interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Shown under the field while it has no problem. */
  hint?: string | ReactElement;
  /** Names the problem and the fix. Replaces the hint. */
  message?: string;
  placeholder?: string;
  inputMode?: 'text' | 'numeric';
  onBlur?: () => void;
}

/** A labelled text input whose validation message stays neutral; the error icon and border carry the status. */
export function TextField({
  label,
  value,
  onChange,
  hint,
  message,
  placeholder,
  inputMode,
  onBlur,
}: TextFieldProps): ReactElement {
  const styles = useDeployStyles();
  return (
    <Field
      label={label}
      hint={message ? undefined : hint}
      validationState={message ? 'error' : 'none'}
      validationMessage={
        message ? { children: message, className: styles.fieldMessage } : undefined
      }
    >
      <Input
        value={value}
        placeholder={placeholder}
        inputMode={inputMode}
        autoComplete="off"
        spellCheck={false}
        onChange={(_event, data) => onChange(data.value)}
        onBlur={onBlur}
      />
    </Field>
  );
}
