import { useRef, type KeyboardEvent, type ReactElement } from 'react';
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactElement;
  disabled?: boolean;
  /** Longer explanation, shown as the native tooltip. */
  title?: string;
}

export interface SegmentedProps<T extends string> {
  /** Names the group for assistive technology. */
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange(value: T): void;
  disabled?: boolean;
  className?: string;
}

const useStyles = makeStyles({
  group: {
    display: 'inline-flex',
    alignItems: 'stretch',
    width: 'fit-content',
    maxWidth: '100%',
    gap: '2px',
    padding: '2px',
    backgroundColor: tokens.colorNeutralBackground3,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
  },
  option: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalXS,
    minHeight: '28px',
    padding: `0 ${tokens.spacingHorizontalM}`,
    border: 'none',
    borderRadius: tokens.borderRadiusSmall,
    backgroundColor: 'transparent',
    color: tokens.colorNeutralForeground2,
    cursor: 'pointer',
    fontFamily: 'inherit',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightRegular,
    transitionProperty: 'background-color, color, box-shadow',
    transitionDuration: tokens.durationFaster,
    transitionTimingFunction: tokens.curveEasyEase,
    ':hover': {
      backgroundColor: tokens.colorNeutralBackground3Hover,
      color: tokens.colorNeutralForeground1,
    },
    ':active': { backgroundColor: tokens.colorNeutralBackground3Pressed },
    ':focus-visible': {
      outline: `2px solid ${tokens.colorStrokeFocus2}`,
      outlineOffset: '1px',
    },
    // A finger needs more height than a pointer; the width comes back out of the padding.
    '@media (max-width: 719.98px)': {
      minHeight: '36px',
      padding: `0 ${tokens.spacingHorizontalS}`,
    },
  },
  selected: {
    backgroundColor: tokens.colorNeutralBackground1,
    color: tokens.colorNeutralForeground1,
    fontWeight: tokens.fontWeightSemibold,
    boxShadow: tokens.shadow4,
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
    ':active': { backgroundColor: tokens.colorNeutralBackground1Pressed },
  },
  disabled: {
    color: tokens.colorNeutralForegroundDisabled,
    cursor: 'not-allowed',
    ':hover': { backgroundColor: 'transparent', color: tokens.colorNeutralForegroundDisabled },
    ':active': { backgroundColor: 'transparent' },
  },
  // Two stacked copies of the label: the hidden bold one reserves the width, so selecting an option never shifts its neighbours.
  label: { display: 'inline-grid', justifyItems: 'center' },
  labelText: { gridArea: '1 / 1' },
  labelSizer: { gridArea: '1 / 1', visibility: 'hidden', fontWeight: tokens.fontWeightSemibold },
});

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  className,
}: SegmentedProps<T>) {
  const styles = useStyles();
  const buttons = useRef(new Map<T, HTMLButtonElement>());
  const enabled = options.filter((option) => !disabled && !option.disabled);
  const tabStop = enabled.find((option) => option.value === value) ?? enabled[0];

  function select(option: SegmentedOption<T> | undefined) {
    if (!option) return;
    onChange(option.value);
    buttons.current.get(option.value)?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = enabled.findIndex((option) => option.value === value);
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        select(enabled[(index + 1) % enabled.length]);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        select(enabled[(index - 1 + enabled.length) % enabled.length]);
        break;
      case 'Home':
        select(enabled[0]);
        break;
      case 'End':
        select(enabled.at(-1));
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={mergeClasses(styles.group, className)}
      onKeyDown={onKeyDown}
    >
      {options.map((option) => {
        const isDisabled = disabled || option.disabled === true;
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(node) => {
              if (node) buttons.current.set(option.value, node);
              else buttons.current.delete(option.value);
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-disabled={isDisabled || undefined}
            tabIndex={tabStop?.value === option.value ? 0 : -1}
            title={option.title}
            className={mergeClasses(
              styles.option,
              selected && styles.selected,
              isDisabled && styles.disabled,
            )}
            onClick={() => {
              if (!isDisabled && !selected) onChange(option.value);
            }}
          >
            {option.icon}
            <span className={styles.label}>
              <span className={styles.labelText}>{option.label}</span>
              <span className={styles.labelSizer} aria-hidden="true">
                {option.label}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
