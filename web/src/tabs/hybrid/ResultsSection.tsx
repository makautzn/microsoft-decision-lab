import { useId, type ReactElement } from 'react';
import { Button } from '@fluentui/react-components';
import { ArrowDownloadRegular } from '@fluentui/react-icons';
import { serializeSavedRun, type Price, type SavedRun } from '@shared/index';
import { RunComparison } from '../../eval/results/RunComparison';
import { RunResults } from '../../eval/results/RunResults';
import { exportRun } from '../../eval/runStore';
import { formatInteger } from '../../format';
import { useSession } from '../../shell/SessionContext';
import { Disclosure } from './Disclosure';
import { downloadText } from './download';
import { Facts } from './Facts';
import { HealthBlock } from './HealthBlock';
import { describeSavedRun } from './hybridPlan';
import { useHybridRun, type ComparedRuns } from './hybridRun';
import { ImportRun } from './ImportRun';
import { chatRunFileName, summarizeHealth } from './llmRun';
import { Section } from './Section';
import { useHybridStyles } from './styles';
import { readInputs } from './typedInputs';
import { useHybridSettings } from './useHybridSettings';
import type { HybridSource } from './useHybridSource';

const CONFIDENCE_CAVEAT =
  "The chat model's score is its own stated confidence. It is not a calibrated probability, so compare ranking quality and decisions, not the probability values.";

const NO_CHAT_PRICE = "Enter both chat model prices above to see the chat model's cost here.";

const hasAnswers = (run: SavedRun | null): run is SavedRun =>
  run !== null && run.rows.some((row) => row.answers !== null);

function describeMissing(pair: ComparedRuns): string {
  if (!hasAnswers(pair.decision)) {
    return hasAnswers(pair.chat)
      ? 'Decision has no answered order in this pair, so there is nothing to compare.'
      : 'Neither run has an answered order, so there is nothing to compare.';
  }
  return 'The chat model has no answered order in this pair, so there is nothing to compare.';
}

const describeRun = (run: SavedRun | null): string =>
  run === null ? 'None' : `${run.label} (${describeSavedRun(run)})`;

function SideBySide({
  pair,
  chatPrice,
}: {
  pair: ComparedRuns;
  chatPrice: Price | null;
}): ReactElement {
  const styles = useHybridStyles();
  const headingId = useId();
  const { decision, chat } = pair;
  return (
    <div className={styles.stack} role="group" aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.subhead}>
        Head to head
      </h3>
      <p className={styles.prose}>{CONFIDENCE_CAVEAT}</p>
      {hasAnswers(decision) && hasAnswers(chat) ? (
        <>
          {chatPrice === null && <p className={styles.note}>{NO_CHAT_PRICE}</p>}
          <RunComparison a={decision} b={chat} priceB={chatPrice} />
        </>
      ) : (
        <p className={styles.prose}>{describeMissing(pair)}</p>
      )}
    </div>
  );
}

interface SaveRunProps {
  chat: SavedRun | null;
  source: HybridSource;
  announce(message: string): void;
}

/** A chat-model run saved from a live session can be imported later, so it can be shown without a connection. */
function SaveRun({ chat, source, announce }: SaveRunProps): ReactElement {
  const styles = useHybridStyles();
  const headingId = useId();
  const failed = chat !== null && chat.rows.some((row) => row.error !== undefined);

  function save(run: SavedRun): void {
    const fileName = chatRunFileName(run);
    downloadText(fileName, exportRun(run.id)?.text ?? serializeSavedRun(run));
    announce(`Saved the chat-model run as ${fileName}.`);
  }

  return (
    <div className={styles.stack} role="group" aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.subhead}>
        Save or import a run
      </h3>
      <p className={styles.prose}>
        Run the chat model live once and save the run. Import the file later, also in Recorded mode,
        to show the same results without a connection. The file holds the orders, the replies and
        the token counts, and no key.
        {failed
          ? ' Orders that failed keep the error text the service returned, so read it before you share the file.'
          : ''}
      </p>
      {chat !== null && (
        <div className={styles.controls}>
          <Button
            icon={<ArrowDownloadRegular />}
            onClick={() => {
              save(chat);
            }}
          >
            Save the chat-model run
          </Button>
        </div>
      )}
      <ImportRun
        task={source.scenario?.evaluation ?? null}
        chosen={source.chosen?.records ?? []}
        announce={announce}
      />
    </div>
  );
}

export interface ResultsSectionProps {
  source: HybridSource;
  announce(message: string): void;
}

/** Both runs on the same orders: how the chat model's replies held up, then the head-to-head. */
export function ResultsSection({ source, announce }: ResultsSectionProps): ReactElement {
  const styles = useHybridStyles();
  const { info } = useSession();
  const { settings } = useHybridSettings();
  const pair = useHybridRun((state) => state.pair);
  const running = useHybridRun((state) => state.active !== null);
  const { chatPrice } = readInputs(settings);

  if (pair === null) {
    return (
      <Section title="Results">
        <div className={styles.stack}>
          <p className={styles.prose}>
            {info.mode === 'recorded'
              ? 'No results yet. Recorded mode replays Decision answers only, so the chat model side needs a saved run. Import one, then press the run button above.'
              : 'No results yet. Press the run button above, or import a saved run and then press it.'}
          </p>
          <ImportRun
            task={source.scenario?.evaluation ?? null}
            chosen={source.chosen?.records ?? []}
            announce={announce}
          />
        </div>
      </Section>
    );
  }

  const { chat } = pair;
  return (
    <Section title="Results">
      <div className={styles.stack}>
        {running && (
          <p className={styles.note}>A run is going. These results are from the one before it.</p>
        )}
        <Facts
          facts={[
            { term: 'Example', value: pair.scenarioTitle },
            { term: 'Orders compared', value: formatInteger(pair.orders), numeric: true },
            { term: 'Decision run', value: describeRun(pair.decision) },
            { term: 'Chat model run', value: describeRun(chat) },
          ]}
        />
        {chat !== null && (
          <HealthBlock
            health={summarizeHealth(chat.rows, chatPrice)}
            priced={chatPrice !== null}
            orders={pair.orders}
          />
        )}
        <SideBySide pair={pair} chatPrice={chatPrice} />
        {hasAnswers(chat) && (
          <Disclosure label="Open the chat-model run in Evaluate results">
            {chatPrice === null && <p className={styles.note}>{NO_CHAT_PRICE}</p>}
            <RunResults run={chat} price={chatPrice} />
          </Disclosure>
        )}
        <SaveRun chat={chat} source={source} announce={announce} />
      </div>
    </Section>
  );
}
