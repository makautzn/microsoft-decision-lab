import { useState, type ReactElement } from 'react';
import { Field, Input, Link, Select, makeStyles, tokens } from '@fluentui/react-components';
import { LINKS, type Usage } from '@shared/index';
import {
  DAYS_PER_MONTH,
  PRICE_PRESETS,
  costOfTokens,
  parsePrice,
  parseVolume,
  projectMonthlyCost,
  type Price,
  type TokenCounts,
} from '@shared/cost';
import { formatNumber, formatUsd, plural } from '../format';
import { usePricing } from './usePricing';

const DEFAULT_ORDERS_PER_DAY = 10_000;
const DEFAULT_CALLS_PER_ORDER = 1;

const useStyles = makeStyles({
  sentence: {
    margin: 0,
    maxWidth: '70ch',
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontVariantNumeric: 'tabular-nums',
    overflowWrap: 'anywhere',
  },
  value: {
    color: tokens.colorNeutralForeground1,
    fontWeight: tokens.fontWeightSemibold,
  },
  planner: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalM,
    minWidth: 0,
  },
  controls: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalL,
    rowGap: tokens.spacingVerticalM,
    minWidth: 0,
  },
  sourceField: { flex: '1 1 22ch', minWidth: 0, maxWidth: '30ch' },
  priceField: { flex: '1 1 34ch', minWidth: 0, maxWidth: '40ch' },
  volumeField: { flex: '1 1 20ch', minWidth: 0, maxWidth: '28ch' },
  results: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 16ch), 1fr))',
    columnGap: tokens.spacingHorizontalL,
    rowGap: tokens.spacingVerticalM,
    margin: 0,
    minWidth: 0,
  },
  result: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXS,
    minWidth: 0,
  },
  term: {
    color: tokens.colorNeutralForeground3,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
  },
  figure: {
    margin: 0,
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
    fontVariantNumeric: 'tabular-nums',
    overflowWrap: 'anywhere',
  },
  detail: {
    margin: 0,
    color: tokens.colorNeutralForeground3,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    fontVariantNumeric: 'tabular-nums',
    overflowWrap: 'anywhere',
  },
  notes: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXS,
    minWidth: 0,
  },
  note: {
    margin: 0,
    maxWidth: '70ch',
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    fontVariantNumeric: 'tabular-nums',
  },
  srOnly: {
    position: 'absolute',
    width: '1px',
    height: '1px',
    overflow: 'hidden',
    clipPath: 'inset(50%)',
    whiteSpace: 'nowrap',
  },
});

export interface CostPerCallProps {
  usage: Usage | null;
  price: Price;
}

/** One sentence with the cost of a single call. Output tokens are mentioned as free only when the price says so. */
export function CostPerCall({ usage, price }: CostPerCallProps): ReactElement {
  const styles = useStyles();
  const cost = costOfTokens(usage, price);
  if (usage === null || cost === null) {
    return <p className={styles.sentence}>No token usage was reported for this call.</p>;
  }

  const billsOutput = price.outputPerMillionUsd > 0;
  const input = `${plural(usage.inputTokens, 'input token')} at ${formatUsd(price.inputPerMillionUsd)} per 1M`;
  const output = billsOutput
    ? `, ${plural(usage.outputTokens, 'output token')} at ${formatUsd(price.outputPerMillionUsd)} per 1M`
    : '';
  return (
    <p className={styles.sentence}>
      Cost of this call: <span className={styles.value}>{formatUsd(cost)}</span> ({input}
      {output}).{billsOutput ? '' : ' Output tokens are free at this price.'}
    </p>
  );
}

const volumeFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 20 });
const formatVolumeText = (value: number): string => volumeFormat.format(value);
const formatPriceText = (value: number): string => String(value);

// Text that could still become a number, so a half-typed ".05" is not flagged before the field is left.
const PARTIAL_NUMBER = /^[\s$]*[\d.,]*$/;

interface NumberField {
  text: string;
  invalid: boolean;
  onChange(text: string): void;
  onBlur(): void;
  reset(): void;
}

/**
 * A text field for a number. Valid text is committed as it is typed; invalid text stays visible and is flagged,
 * and the last valid value stays in force. Without a draft the field shows the formatted value.
 */
function useNumberField(
  value: number,
  parse: (text: string) => number | null,
  format: (value: number) => string,
  commit: (value: number) => void,
): NumberField {
  const [draft, setDraft] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const parsed = draft === null ? null : parse(draft);
  const rejected = draft !== null && parsed === null;

  return {
    // A draft that no longer matches the value (it changed elsewhere) gives way to the value.
    text: draft !== null && (rejected || parsed === value) ? draft : format(value),
    invalid: draft !== null && parsed === null && (left || !PARTIAL_NUMBER.test(draft)),
    onChange: (text) => {
      setDraft(text);
      setLeft(false);
      const next = parse(text);
      if (next !== null) commit(next);
    },
    onBlur: () => {
      setLeft(true);
      if (parsed !== null) setDraft(null);
    },
    reset: () => {
      setDraft(null);
      setLeft(false);
    },
  };
}

const callsLabel = (calls: number): string =>
  `${formatNumber(calls)} ${calls === 1 ? 'call' : 'calls'}`;

export interface CostPlannerProps {
  /** Tokens for one call, or null until a request has been measured or estimated. */
  perCall: TokenCounts | null;
  /** Images in the request. They are billed as input tokens, but the lab cannot tell how many. */
  imageCount?: number;
  basis?: 'measured' | 'estimated';
}

/** "What would this cost at my volume?" with an editable price. A calculation, not an invoice. */
export function CostPlanner({
  perCall,
  imageCount = 0,
  basis = 'measured',
}: CostPlannerProps): ReactElement {
  const styles = useStyles();
  const { prefs, price, setPreset, setCustomInput } = usePricing();
  const [ordersPerDay, setOrdersPerDay] = useState(DEFAULT_ORDERS_PER_DAY);
  const [callsPerOrder, setCallsPerOrder] = useState(DEFAULT_CALLS_PER_ORDER);
  const priceField = useNumberField(
    prefs.inputPerMillionUsd,
    parsePrice,
    formatPriceText,
    (value) => {
      setCustomInput(String(value));
    },
  );
  const ordersField = useNumberField(ordersPerDay, parseVolume, formatVolumeText, setOrdersPerDay);
  const callsField = useNumberField(callsPerOrder, parseVolume, formatVolumeText, setCallsPerOrder);

  if (perCall === null) {
    return (
      <p className={styles.sentence}>
        Run a request to measure tokens, or let the estimate use the request text.
      </p>
    );
  }

  const projection = projectMonthlyCost({
    unitsPerDay: ordersPerDay,
    callsPerUnit: callsPerOrder,
    perCall,
    price,
  });
  const rows: readonly { term: string; usd: number; detail?: string }[] = [
    {
      term: 'Per call',
      usd: projection.perCallUsd,
      detail: plural(perCall.inputTokens, 'input token'),
    },
    { term: 'Per 1,000 calls', usd: projection.per1000Usd },
    {
      term: 'Per day',
      usd: projection.perDayUsd,
      detail: callsLabel(ordersPerDay * callsPerOrder),
    },
    {
      term: `Per month (${DAYS_PER_MONTH} days)`,
      usd: projection.perMonthUsd,
      detail: callsLabel(projection.callsPerMonth),
    },
  ];

  const imageText = plural(imageCount, 'image');
  const imageNote =
    imageCount <= 0
      ? null
      : basis === 'estimated'
        ? `${imageText} ${imageCount === 1 ? 'is' : 'are'} not included in this estimate. Images are billed as input tokens; run one call to see the real number.`
        : `This request includes ${imageText}. Images are billed as input tokens, so they are part of the measured counts.`;

  return (
    <div className={styles.planner}>
      <div className={styles.controls}>
        <Field label="Price source" className={styles.sourceField}>
          <Select
            value={prefs.presetId}
            onChange={(_event, data) => {
              setPreset(data.value);
              priceField.reset();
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
          className={styles.priceField}
          validationState={priceField.invalid ? 'error' : 'none'}
          validationMessage={
            priceField.invalid
              ? `Enter a price such as 0.042. Results still use ${formatUsd(price.inputPerMillionUsd)}.`
              : undefined
          }
        >
          <Input
            value={priceField.text}
            inputMode="decimal"
            autoComplete="off"
            onChange={(_event, data) => {
              priceField.onChange(data.value);
            }}
            onBlur={priceField.onBlur}
          />
        </Field>
      </div>

      <div className={styles.controls}>
        <Field
          label="Orders per day"
          className={styles.volumeField}
          validationState={ordersField.invalid ? 'error' : 'none'}
          validationMessage={
            ordersField.invalid
              ? `Enter a number such as 10,000. Results still use ${formatVolumeText(ordersPerDay)}.`
              : undefined
          }
        >
          <Input
            value={ordersField.text}
            inputMode="numeric"
            autoComplete="off"
            onChange={(_event, data) => {
              ordersField.onChange(data.value);
            }}
            onBlur={ordersField.onBlur}
          />
        </Field>
        <Field
          label="Model calls per order"
          className={styles.volumeField}
          validationState={callsField.invalid ? 'error' : 'none'}
          validationMessage={
            callsField.invalid
              ? `Enter a number such as 1 or 1.5. Results still use ${formatVolumeText(callsPerOrder)}.`
              : undefined
          }
        >
          <Input
            value={callsField.text}
            inputMode="decimal"
            autoComplete="off"
            onChange={(_event, data) => {
              callsField.onChange(data.value);
            }}
            onBlur={callsField.onBlur}
          />
        </Field>
      </div>

      <dl className={styles.results}>
        {rows.map((row) => (
          <div key={row.term} className={styles.result}>
            <dt className={styles.term}>{row.term}</dt>
            <dd className={styles.figure}>{formatUsd(row.usd)}</dd>
            {row.detail ? <dd className={styles.detail}>{row.detail}</dd> : null}
          </div>
        ))}
      </dl>

      <div className={styles.notes}>
        <p className={styles.note}>
          Based on {basis} token counts and the list price above, not an invoice. Confirm prices on
          the{' '}
          <Link href={LINKS.pricing} target="_blank" rel="noreferrer">
            Azure pricing page
          </Link>
          <span className={styles.srOnly}> (opens in a new tab)</span>.
        </p>
        {imageNote ? <p className={styles.note}>{imageNote}</p> : null}
        {basis === 'estimated' ? (
          <p className={styles.note}>
            Token counts are estimated from text length (about 4 characters per token).
          </p>
        ) : null}
      </div>
    </div>
  );
}
