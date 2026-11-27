import { useCallback, useEffect, useMemo, type ReactElement } from 'react';
import {
  Link,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Skeleton,
  SkeletonItem,
  mergeClasses,
  useId,
} from '@fluentui/react-components';
import { LINKS } from '@shared/index';
import { tabById } from '../../nav';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { useAnnouncer } from '../../ui/Announcer';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { PageHeader } from '../../ui/PageHeader';
import { Segmented } from '../../ui/Segmented';
import { loadScenarioCatalog, usePlayground } from '../playground/playgroundStore';
import { ChainEditor } from './ChainEditor';
import { exampleOrderState } from './orders';
import { chainFor, usePipeline } from './pipelineStore';
import { priorityLevels, stageTasks } from './plan';
import { DEFAULT_PRIORITY_LEVELS, PIPELINE_PRESETS, findPreset, presetById } from './presets';
import { RunOnSample } from './RunOnSample';
import { usePipelineStyles } from './styles';
import { TryOneOrder } from './TryOneOrder';

/** How much of an unknown preset id is echoed back in the notice. */
const MAX_SHOWN_ID = 32;

/**
 * Decision answers fast and returns probabilities, so it can sit in front of an expensive step as a short chain of
 * gates. This tab builds that chain, runs it on one order, and replays it over a labelled sample.
 */
export default function PipelineTab(): ReactElement {
  const styles = usePipelineStyles();
  const { client } = useSession();
  const { route, navigate } = useShell();
  const { scenarios: catalog } = usePlayground();
  const { stored } = usePipeline();
  const { region, announce } = useAnnouncer();
  const chainHeading = useId('pipeline-chain');
  const orderHeading = useId('pipeline-order');
  const sampleHeading = useId('pipeline-sample');

  // The address is the source of truth for the preset, so the deep link and the picker agree.
  const requested = route.params.get('preset');
  const preset = presetById(requested);
  const unknownId =
    requested !== null && requested !== '' && findPreset(requested) === undefined
      ? requested
      : null;

  const reload = useCallback(() => {
    void loadScenarioCatalog(client);
  }, [client]);
  useEffect(() => {
    reload();
  }, [reload]);

  const scenarios = catalog.status === 'ready' ? catalog.scenarios : null;
  const plan = useMemo(
    () => (scenarios ? stageTasks(preset, scenarios) : null),
    [preset, scenarios],
  );
  const chain = useMemo(() => chainFor(stored, preset), [stored, preset]);
  const levelLabels = useMemo(
    () => (plan ? priorityLevels(plan) : DEFAULT_PRIORITY_LEVELS),
    [plan],
  );
  const exampleState = useMemo(
    () => (scenarios ? exampleOrderState(scenarios) : null),
    [scenarios],
  );

  const shownId =
    unknownId !== null && unknownId.length > MAX_SHOWN_ID
      ? `${unknownId.slice(0, MAX_SHOWN_ID)}...`
      : unknownId;

  return (
    <>
      <PageHeader
        title={tabById('pipeline').label}
        description="Chain short Decision calls as gates in front of an expensive step. See what the gates keep away from the investigators, what that costs in missed fraud on labelled orders, and what each stage adds in time."
      />
      <div className={styles.page}>
        {region}

        <div className={styles.intro}>
          <Segmented
            label="Preset"
            value={preset.id}
            options={PIPELINE_PRESETS.map((entry) => ({ value: entry.id, label: entry.title }))}
            onChange={(id) => navigate('pipeline', { preset: id })}
          />
          <p className={styles.prose}>{preset.summary}</p>
          {shownId !== null && (
            <MessageBar intent="warning" layout="multiline">
              <MessageBarBody>
                <MessageBarTitle>That preset does not exist</MessageBarTitle>
                There is no preset with the id{' '}
                <span className={mergeClasses(styles.strong, styles.wrap)}>{shownId}</span>, so{' '}
                {preset.title} is shown instead.
              </MessageBarBody>
            </MessageBar>
          )}
          <ul className={styles.list}>
            <li>
              Decision returns an answer and its probabilities, and no reason for them, so the page
              shows each reading and what the rule did with it.
            </li>
            <li>
              The thresholds are the business's choice. The page does not say which values are good:
              it shows what a value does on the orders that were run.
            </li>
            <li>
              Microsoft's architecture blog describes three gates adding roughly 370 ms in the worst
              case; the times here are measured from this laptop and include the network round trip.{' '}
              <Link href={LINKS.architectureBlog} target="_blank" rel="noreferrer noopener">
                Read the architecture blog
                <span className={styles.srOnly}> (opens in a new tab)</span>
              </Link>
            </li>
          </ul>
        </div>

        {catalog.status === 'failed' ? (
          <ErrorNotice
            error={catalog.error}
            title="The stage questions could not be loaded"
            onRetry={reload}
          />
        ) : plan === null ? (
          <Skeleton
            className={styles.stack}
            animation="pulse"
            aria-label="Loading the stage questions"
          >
            <SkeletonItem size={16} />
            <SkeletonItem size={40} />
            <SkeletonItem size={40} />
            <SkeletonItem size={40} />
          </Skeleton>
        ) : (
          <>
            {plan.problems.length > 0 && (
              <MessageBar intent="warning" layout="multiline">
                <MessageBarBody>
                  <MessageBarTitle>This preset cannot run until these are fixed</MessageBarTitle>
                  <ul className={styles.list}>
                    {plan.problems.map((problem) => (
                      <li key={problem}>{problem}</li>
                    ))}
                  </ul>
                </MessageBarBody>
              </MessageBar>
            )}
            <div className={styles.layout}>
              <section className={styles.section} aria-labelledby={chainHeading}>
                <h2 id={chainHeading} className={styles.h2}>
                  Chain
                </h2>
                <p className={styles.prose}>
                  Switch each stage on or off, move it up or down, and set the rule under which it
                  settles an order. An order that no stage settles goes to the investigator queue.
                </p>
                <ChainEditor
                  preset={preset}
                  chain={chain}
                  plan={plan}
                  levelLabels={levelLabels}
                  announce={announce}
                />
              </section>
              <div className={styles.column}>
                <section className={styles.section} aria-labelledby={orderHeading}>
                  <h2 id={orderHeading} className={styles.h2}>
                    Try one order
                  </h2>
                  <TryOneOrder
                    preset={preset}
                    chain={chain}
                    plan={plan}
                    levelLabels={levelLabels}
                    exampleState={exampleState}
                    announce={announce}
                  />
                </section>
                <section className={styles.section} aria-labelledby={sampleHeading}>
                  <h2 id={sampleHeading} className={styles.h2}>
                    Run on a sample
                  </h2>
                  <RunOnSample
                    preset={preset}
                    chain={chain}
                    plan={plan}
                    levelLabels={levelLabels}
                    announce={announce}
                  />
                </section>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
