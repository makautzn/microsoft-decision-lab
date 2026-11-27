import { useState, type ReactElement } from 'react';
import { Field, Input, Select } from '@fluentui/react-components';
import { PRICE_PRESETS, parsePrice } from '@shared/index';
import { formatUsd } from '../../format';
import { usePricing } from '../../ui/usePricing';

// Text that could still become a price, so a half-typed ".05" is not flagged before the field is left.
const PARTIAL_PRICE = /^[\s$]*[\d.,]*$/;

export interface PriceFieldsProps {
  disabled: boolean;
}

/** The list price behind the estimate and the budget. The choice is shared with every cost figure in the lab. */
export function PriceFields({ disabled }: PriceFieldsProps): ReactElement {
  const { prefs, price, setPreset, setCustomInput } = usePricing();
  const [draft, setDraft] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const parsed = draft === null ? null : parsePrice(draft);
  // A draft that no longer matches the price (a preset replaced it) gives way to the price.
  const text =
    draft !== null && (parsed === null || parsed === prefs.inputPerMillionUsd)
      ? draft
      : String(prefs.inputPerMillionUsd);
  const invalid = draft !== null && parsed === null && (left || !PARTIAL_PRICE.test(draft));

  return (
    <>
      <Field label="Price source">
        <Select
          value={prefs.presetId}
          disabled={disabled}
          onChange={(_event, data) => {
            setPreset(data.value);
            setDraft(null);
            setLeft(false);
          }}
        >
          {PRICE_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
          <option value="custom">Custom price</option>
        </Select>
      </Field>
      <Field
        label="Input price per 1M tokens (USD)"
        hint={invalid ? undefined : 'Used for the estimate and the budget.'}
        validationState={invalid ? 'error' : 'none'}
        validationMessage={
          invalid
            ? `Enter a price such as 0.042. The estimate still uses ${formatUsd(price.inputPerMillionUsd)}.`
            : undefined
        }
      >
        <Input
          value={text}
          inputMode="decimal"
          autoComplete="off"
          disabled={disabled}
          onChange={(_event, data) => {
            setDraft(data.value);
            setLeft(false);
            setCustomInput(data.value);
          }}
          onBlur={() => {
            setLeft(true);
            if (parsed !== null) setDraft(null);
          }}
        />
      </Field>
    </>
  );
}
