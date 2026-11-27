import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { Button, Field, Input, Slider } from '@fluentui/react-components';
import { targetLabel, type SavedRun } from '@shared/index';
import { plural } from '../../format';
import { usePricing } from '../../ui/usePricing';
import {
  analyseCascade,
  bandsFromScenario,
  cascadeTarget,
  describeEscalation,
  describeIgnored,
  readThreshold,
  setBand,
  summarizeCascade,
  thresholdText,
  type Bands,
} from './cascade';
import { costTable, decisionsTable } from './cascadeTables';
import { DataTable } from './DataTable';
import { Facts } from './Facts';
import { useHybridRun, type ComparedRuns } from './hybridRun';
import { Section } from './Section';
import { useHybridStyles } from './styles';
import { readInputs } from './typedInputs';
import { useHybridSettings } from './useHybridSettings';
import type { HybridSource } from './useHybridSource';

const INTRO =
  "A cascade lets Decision answer the orders it is sure about and sends only the unsure ones to the chat model. Below the first threshold Decision decides no, from the second threshold up it decides yes, and the chat model's own yes or no decides the orders in between. This replays the two runs above on the same orders and makes no new calls.";

const NOT_BINARY =
  'A cascade sends the orders Decision is unsure about to the chat model, so it needs one yes-or-no target, such as fraud or not fraud. This example has none, so there is nothing to escalate.';

const MISSING_RUN = {
  decision:
    'There is no Decision run for these orders, so there is nothing to compare. Run Decision above, or choose a saved run.',
  chat: 'There is no chat-model run for these orders, so there is nothing to compare. Run the chat model above, or import a saved run.',
};

/** How long after the last change to a threshold the effect on the orders is read out. */
const ANNOUNCE_DELAY_MS = 700;

// Text that is not a number yet but is on its way to one: an emptied field, or a lone point.
const TRANSIENT_TEXT = /^\s*\.?\s*$/;

interface ThresholdFieldProps {
  label: string;
  hint: string;
  /** The threshold in effect, as a probability. */
  value: number;
  /** Why a typed number cannot be used. Null when it can. */
  conflict(typed: number): string | null;
  onType(typed: number): void;
  onSlide(position: number): void;
}

/** A threshold as a percentage. A number that is typed is used as soon as it can be, and the slider moves both ways. */
function ThresholdField({
  label,
  hint,
  value,
  conflict,
  onType,
  onSlide,
}: ThresholdFieldProps): ReactElement {
  const styles = useHybridStyles();
  const [draft, setDraft] = useState<string | null>(null);
  const [left, setLeft] = useState(false);

  const reading = draft === null ? null : readThreshold(draft);
  const clash = reading !== null && reading.ok ? conflict(reading.value) : null;
  let problem: string | null = null;
  if (reading !== null) {
    if (!reading.ok) {
      if (left || !TRANSIENT_TEXT.test(draft ?? '')) problem = reading.problem;
    } else if (left) {
      problem = clash;
    }
  }
  // What was typed stands while it cannot be used, or when it is the threshold written another way, like 30.0.
  let text = thresholdText(value);
  if (
    draft !== null &&
    reading !== null &&
    (!reading.ok || clash !== null || reading.value === value)
  )
    text = draft;

  return (
    <div className={styles.tight}>
      <Field
        label={label}
        hint={problem ? undefined : hint}
        validationState={problem ? 'error' : 'none'}
        validationMessage={problem ?? undefined}
      >
        <Input
          value={text}
          inputMode="decimal"
          autoComplete="off"
          contentAfter={<span aria-hidden="true">%</span>}
          onChange={(_event, data) => {
            setDraft(data.value);
            setLeft(false);
            const next = readThreshold(data.value);
            if (next.ok && conflict(next.value) === null) onType(next.value);
          }}
          onBlur={() => {
            setLeft(true);
            if (reading !== null && reading.ok && clash === null) setDraft(null);
          }}
        />
      </Field>
      <Slider
        min={0}
        max={100}
        step={1}
        value={Math.round(value * 100)}
        aria-label={`${label}, slider`}
        aria-valuetext={`${thresholdText(value)} percent`}
        onChange={(_event, data) => {
          setDraft(null);
          onSlide(data.value / 100);
        }}
      />
    </div>
  );
}

interface AnalysisProps {
  pair: ComparedRuns;
  decision: SavedRun;
  chat: SavedRun;
  announce(message: string): void;
}

/** The thresholds and what they make of the two runs. It starts again when the example changes. */
function Analysis({ pair, decision, chat, announce }: AnalysisProps): ReactElement | null {
  const styles = useHybridStyles();
  const thresholdsId = useId();
  const decisionsId = useId();
  const costId = useId();
  const { price } = usePricing();
  const { settings, update } = useHybridSettings();
  const { chatPrice } = readInputs(settings);
  const [resets, setResets] = useState(0);

  const chosen =
    settings.bands !== null && settings.bands.scenarioId === pair.scenarioId
      ? settings.bands
      : null;
  const { low, high } = chosen ?? bandsFromScenario(pair.suggestedBands);

  const report = analyseCascade({
    task: pair.task,
    decisionRun: decision,
    chatRun: chat,
    bands: { low, high },
    decisionPrice: price,
    ...(chatPrice ? { chatPrice } : {}),
  });

  const latest = useRef({ announce, sentence: report ? describeEscalation(report) : '' });
  useEffect(() => {
    latest.current = { announce, sentence: report ? describeEscalation(report) : '' };
  });
  const announced = useRef({ low, high });
  useEffect(() => {
    if (announced.current.low === low && announced.current.high === high) return undefined;
    announced.current = { low, high };
    const timer = window.setTimeout(() => {
      latest.current.announce(latest.current.sentence);
    }, ANNOUNCE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [low, high]);

  if (report === null) return null;

  const choose = (next: Bands): void => {
    update({ bands: { scenarioId: pair.scenarioId, low: next.low, high: next.high } });
  };
  const ignored = describeIgnored(report.ignored);

  if (report.matched === 0) {
    return (
      <div className={styles.stack}>
        <p className={styles.prose}>{summarizeCascade(report)}</p>
        {ignored !== null && <p className={styles.note}>{ignored}</p>}
      </div>
    );
  }

  const { target } = report;
  const rateMissing = [report.decision, report.chat, report.cascade].some(
    (arm) => arm.rates.precision === null || arm.rates.recall === null || arm.rates.f1 === null,
  );

  return (
    <div className={styles.stack}>
      <Facts
        facts={[
          {
            term: 'Target',
            value: `${targetLabel(target)}, positive when ${target.labelColumn} is ${String(target.positive)}`,
          },
        ]}
      />
      <div className={styles.stack} role="group" aria-labelledby={thresholdsId}>
        <h3 id={thresholdsId} className={styles.subhead}>
          Thresholds
        </h3>
        <div className={styles.fields}>
          <ThresholdField
            key={`low-${resets}`}
            label="Decision decides no below"
            hint="Percent, 0 to 100. Orders Decision scores below this are decided no."
            value={low}
            conflict={(typed) =>
              typed > high
                ? `This cannot be above ${thresholdText(high)}%, where Decision starts to decide yes.`
                : null
            }
            onType={(typed) => {
              choose({ low: typed, high });
            }}
            onSlide={(position) => {
              choose(setBand({ low, high }, 'low', position));
            }}
          />
          <ThresholdField
            key={`high-${resets}`}
            label="Decision decides yes from"
            hint="Percent, 0 to 100. Orders Decision scores at or above this are decided yes."
            value={high}
            conflict={(typed) =>
              typed < low
                ? `This cannot be below ${thresholdText(low)}%, where Decision stops deciding no.`
                : null
            }
            onType={(typed) => {
              choose({ low, high: typed });
            }}
            onSlide={(position) => {
              choose(setBand({ low, high }, 'high', position));
            }}
          />
        </div>
        <div className={styles.controls}>
          <Button
            disabledFocusable={chosen === null}
            onClick={() => {
              update({ bands: null });
              setResets((count) => count + 1);
            }}
          >
            Reset thresholds
          </Button>
        </div>
        {low === high && (
          <p className={styles.note}>
            The two thresholds are equal, so no order goes to the chat model and the cascade decides
            the same as Decision alone.
          </p>
        )}
      </div>
      <p className={styles.prose}>{summarizeCascade(report)}</p>
      {ignored !== null && <p className={styles.note}>{ignored}</p>}
      <div className={styles.stack} role="group" aria-labelledby={decisionsId}>
        <h3 id={decisionsId} className={styles.subhead}>
          Decisions
        </h3>
        <DataTable table={decisionsTable(report)} />
        {rateMissing && (
          <p className={styles.note}>
            A dash is a figure that cannot be worked out, such as precision for an arm that flags no
            order.
          </p>
        )}
      </div>
      <div className={styles.stack} role="group" aria-labelledby={costId}>
        <h3 id={costId} className={styles.subhead}>
          Cost and speed
        </h3>
        <DataTable table={costTable(report, chatPrice !== null)} />
        <p className={styles.note}>
          Cost counts the tokens each call reported: Decision&apos;s for every order, and the chat
          model&apos;s only for the orders sent to it, each at the prices above. Time adds
          Decision&apos;s median time and the chat model&apos;s median time for the orders it sees.
          It is a sum of medians for a cascade that asks one after the other, not a measurement.
        </p>
      </div>
      <p className={styles.note}>
        Thresholds are the business&apos;s choice. The lab does not recommend values. The figures
        come from {plural(report.matched, 'order')}, and a small sample can move them a lot.
      </p>
    </div>
  );
}

export interface EscalationSectionProps {
  source: HybridSource;
  announce(message: string): void;
}

/** What a cascade would do on the two runs: Decision decides the clear orders, the chat model sees the uncertain ones. */
export function EscalationSection({ source, announce }: EscalationSectionProps): ReactElement {
  const styles = useHybridStyles();
  const pair = useHybridRun((state) => state.pair);
  const running = useHybridRun((state) => state.active !== null);
  const task = pair?.task ?? source.scenario?.evaluation ?? null;

  let body: ReactElement;
  if (task !== null && cascadeTarget(task) === null) {
    body = <p className={styles.prose}>{NOT_BINARY}</p>;
  } else {
    let content: ReactElement;
    if (pair === null) {
      content = (
        <p className={styles.prose}>
          Run both models above to see what a cascade would do on the same orders.
        </p>
      );
    } else if (pair.decision === null || pair.chat === null) {
      content = (
        <p className={styles.prose}>
          {pair.decision === null ? MISSING_RUN.decision : MISSING_RUN.chat}
        </p>
      );
    } else {
      content = (
        <>
          {running && (
            <p className={styles.note}>A run is going. These figures are from the one before it.</p>
          )}
          <Analysis
            key={pair.scenarioId}
            pair={pair}
            decision={pair.decision}
            chat={pair.chat}
            announce={announce}
          />
        </>
      );
    }
    body = (
      <>
        <p className={styles.prose}>{INTRO}</p>
        {content}
      </>
    );
  }

  return (
    <Section title="Escalation">
      <div className={styles.stack}>{body}</div>
    </Section>
  );
}
