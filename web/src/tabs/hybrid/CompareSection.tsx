import { useId, useState, type ReactElement } from 'react';
import { Field, Input, Link, Select, Spinner, mergeClasses } from '@fluentui/react-components';
import { MIN_OVERLAP } from '../../eval/results/comparison';
import { formatInteger, formatUsd, plural } from '../../format';
import { formatHash } from '../../nav';
import { useSession } from '../../shell/SessionContext';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { usePricing } from '../../ui/usePricing';
import { loadScenarioCatalog } from '../playground/playgroundStore';
import { MAX_ROW_COUNT, MIN_ROW_COUNT, readRowCount } from './rows';
import { Section } from './Section';
import { useHybridStyles } from './styles';
import { readBudget, readInputs, readPrice, type Amount } from './typedInputs';
import { useHybridSettings } from './useHybridSettings';
import type { HybridSource } from './useHybridSource';

// Text that could still become a number, so a half-typed ".5" is not flagged before the field is left.
const PARTIAL_AMOUNT = /^[\s$]*[\d.,]*$/;
const PARTIAL_COUNT = /^\d{0,6}$/;

function ExamplePicker({ source }: { source: HybridSource }): ReactElement {
  const styles = useHybridStyles();
  const { client } = useSession();
  const { list, scenario } = source;

  if (list.status === 'loading')
    return <Spinner size="tiny" labelPosition="after" label="Loading the examples…" />;
  if (list.status === 'failed') {
    return (
      <ErrorNotice
        error={list.error}
        title="The examples could not be loaded"
        onRetry={() => {
          void loadScenarioCatalog(client);
        }}
      />
    );
  }
  if (!scenario) {
    return (
      <p className={styles.prose}>
        No example has orders with known answers yet, so there is nothing to compare on.
      </p>
    );
  }
  return (
    <div className={styles.tight}>
      <Field label="Example" hint="Only examples whose orders have known answers are listed.">
        <Select
          value={scenario.id}
          onChange={(_event, data) => {
            source.select(data.value);
          }}
        >
          {list.scenarios.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </Select>
      </Field>
      <p className={styles.note}>{scenario.summary}</p>
    </div>
  );
}

function OrdersBlock({ source }: { source: HybridSource }): ReactElement | null {
  const styles = useHybridStyles();
  const { info } = useSession();
  const { settings, update } = useHybridSettings();
  const [draft, setDraft] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const { orders, chosen, scenario } = source;

  if (!scenario) return null;
  if (orders.status === 'failed') {
    return (
      <ErrorNotice
        error={orders.error}
        title="The orders could not be loaded"
        onRetry={source.retry}
      />
    );
  }
  if (orders.status !== 'ready' || !chosen) {
    return <Spinner size="tiny" labelPosition="after" label="Loading the orders…" />;
  }

  const reading = draft === null ? null : readRowCount(draft);
  // A draft that no longer matches the setting gives way to the setting.
  let text = String(settings.rowCount);
  if (draft !== null && reading !== null && (!reading.ok || reading.value === settings.rowCount))
    text = draft;
  const problem =
    reading !== null && !reading.ok && (left || !PARTIAL_COUNT.test(draft ?? ''))
      ? reading.problem
      : null;
  const recordedGap = info.mode === 'recorded' && chosen.beyondRecorded > 0;

  return (
    <div className={styles.stack}>
      <Field
        label="Orders to compare"
        hint={
          problem
            ? undefined
            : `From ${MIN_ROW_COUNT} to ${MAX_ROW_COUNT}. A comparison needs at least ${MIN_OVERLAP} orders that both models answered, or it shows no statistics.`
        }
        validationState={problem ? 'error' : 'none'}
        validationMessage={problem ?? undefined}
      >
        <Input
          value={text}
          inputMode="numeric"
          autoComplete="off"
          onChange={(_event, data) => {
            setDraft(data.value);
            setLeft(false);
            const next = readRowCount(data.value);
            if (next.ok) update({ rowCount: next.value });
          }}
          onBlur={() => {
            setLeft(true);
            if (reading?.ok) setDraft(null);
          }}
        />
      </Field>
      <dl className={styles.facts}>
        <dt className={styles.factTerm}>Orders in the example</dt>
        <dd className={mergeClasses(styles.factValue, 'num')}>{formatInteger(chosen.available)}</dd>
        <dt className={styles.factTerm}>Orders compared</dt>
        <dd className={mergeClasses(styles.factValue, 'num')}>
          {formatInteger(chosen.records.length)}
        </dd>
      </dl>
      <p className={styles.note}>
        Both models answer the first orders of the example&apos;s usual sample, in the same order,
        so Recorded mode can replay Decision&apos;s answers for them.
      </p>
      {recordedGap && (
        <p className={styles.note}>
          Recorded mode has saved Decision answers for the first {formatInteger(chosen.recorded)} of
          these orders. The other {plural(chosen.beyondRecorded, 'order was', 'orders were')} not
          recorded, so Decision cannot answer {chosen.beyondRecorded === 1 ? 'it' : 'them'} in
          Recorded mode. Choose {formatInteger(chosen.recorded)} orders or fewer to replay them all.
        </p>
      )}
    </div>
  );
}

interface AmountFieldProps {
  label: string;
  hint: string;
  value: string;
  read(text: string): Amount;
  onChange(text: string): void;
}

function AmountField({ label, hint, value, read, onChange }: AmountFieldProps): ReactElement {
  const [left, setLeft] = useState(false);
  const reading = read(value);
  const problem = !reading.ok && (left || !PARTIAL_AMOUNT.test(value)) ? reading.problem : null;
  return (
    <Field
      label={label}
      hint={problem ? undefined : hint}
      validationState={problem ? 'error' : 'none'}
      validationMessage={problem ?? undefined}
    >
      <Input
        value={value}
        inputMode="decimal"
        autoComplete="off"
        onChange={(_event, data) => {
          setLeft(false);
          onChange(data.value);
        }}
        onBlur={() => {
          setLeft(true);
        }}
      />
    </Field>
  );
}

function PricesBlock(): ReactElement {
  const styles = useHybridStyles();
  const headingId = useId();
  const { price } = usePricing();
  const { settings, update } = useHybridSettings();
  const inputs = readInputs(settings);

  return (
    <div className={styles.stack} role="group" aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.subhead}>
        Prices and budget
      </h3>
      <p className={styles.prose}>
        The lab has no price list for chat models. Enter the prices from your own agreement to see
        what the chat model costs. Without them the comparison still runs and shows token counts.
      </p>
      <dl className={styles.facts}>
        <dt className={styles.factTerm}>Decision price</dt>
        <dd className={styles.factValue}>
          <span className="num">{formatUsd(price.inputPerMillionUsd)}</span> per 1M input tokens and{' '}
          <span className="num">{formatUsd(price.outputPerMillionUsd)}</span> per 1M output tokens.{' '}
          <Link href={formatHash('evaluate')}>Change it in Evaluate</Link>
        </dd>
      </dl>
      <div className={styles.fields}>
        <AmountField
          label="Chat model input price per 1M tokens (USD)"
          hint="Leave blank if you do not want a cost estimate."
          value={settings.chatInputPrice}
          read={readPrice}
          onChange={(text) => {
            update({ chatInputPrice: text });
          }}
        />
        <AmountField
          label="Chat model output price per 1M tokens (USD)"
          hint="Output tokens are usually priced higher than input tokens."
          value={settings.chatOutputPrice}
          read={readPrice}
          onChange={(text) => {
            update({ chatOutputPrice: text });
          }}
        />
        <AmountField
          label="Budget for the chat model run (USD, optional)"
          hint={
            inputs.chatPrice
              ? 'The run stops starting orders once the spend reaches this amount. Orders already running finish, so the total can be slightly higher.'
              : 'Needs both prices. The run stops starting orders once the spend reaches this amount.'
          }
          value={settings.budget}
          read={readBudget}
          onChange={(text) => {
            update({ budget: text });
          }}
        />
      </div>
      {inputs.problem === null && inputs.chatPrice === null && (
        <p className={styles.note}>Enter prices to see cost.</p>
      )}
    </div>
  );
}

export interface CompareSectionProps {
  source: HybridSource;
}

/** The example, the orders both models answer, and the prices behind every cost figure. */
export function CompareSection({ source }: CompareSectionProps): ReactElement {
  const styles = useHybridStyles();
  return (
    <Section title="What to compare">
      <div className={styles.stack}>
        <p className={styles.prose}>
          Both models answer the same orders, so the comparison is on data like yours. Choose an
          example, how many of its orders to use, and the prices.
        </p>
        <ExamplePicker source={source} />
        <OrdersBlock source={source} />
        <PricesBlock />
      </div>
    </Section>
  );
}
