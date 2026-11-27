import { Field, Link, Select, Spinner, Tab, TabList, useId } from '@fluentui/react-components';
import { useEffect, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { labError } from '@shared/index';
import type { Scenario } from '@shared/index';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { useAnnouncer } from '../../ui/Announcer';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { PageHeader } from '../../ui/PageHeader';
import { loadScenarioCatalog, usePlayground } from '../playground/playgroundStore';
import { AbstainPanel } from './AbstainPanel';
import { InjectionPanel } from './InjectionPanel';
import { OptionOrderPanel } from './OptionOrderPanel';
import type { PanelProps } from './PanelFrame';
import { RepeatPanel } from './RepeatPanel';
import {
  ensureDataset,
  getRobustness,
  selectScenario,
  selectTest,
  useRobustness,
} from './robustnessStore';
import type { Announcement } from './robustnessStore';
import { StateDetailPanel } from './StateDetailPanel';
import { useRobustnessStyles } from './styles';
import {
  ROBUSTNESS_TESTS,
  TEST_INFO,
  eligibleTests,
  entryTest,
  isRobustnessTest,
} from './variants';
import type { RobustnessTestId } from './variants';
import { WordingPanel } from './WordingPanel';

/** Shown first when nothing was chosen yet: the order-risk question the rest of the lab starts from. */
const DEFAULT_SCENARIO = 'f1-order-risk-at-booking';

function chooseScenario(scenarios: readonly Scenario[], id: string | null): Scenario | null {
  return (
    scenarios.find((scenario) => scenario.id === id) ??
    scenarios.find((scenario) => scenario.id === DEFAULT_SCENARIO) ??
    scenarios.find((scenario) => eligibleTests(scenario).length > 0) ??
    scenarios[0] ??
    null
  );
}

/**
 * Applies `#/robustness?scenario=<id>&test=<id>`. The link is only an entry point: picking a scenario or a
 * test on the page does not rewrite it. With only a scenario, the test it exists for is shown.
 *
 * There is deliberately no "cancelled" flag: StrictMode runs the effect, cleans up and runs it again, and a
 * flag set by the first cleanup would drop the only selection that was started.
 */
function useRouteTarget(): void {
  const { client, info } = useSession();
  const { route, setNotice } = useShell();
  const scenarioId = route.tab === 'robustness' ? route.params.get('scenario') : null;
  const testParam = route.tab === 'robustness' ? route.params.get('test') : null;
  // A change of mode must not select the test again, so the effect below reads it from here.
  const recorded = useRef(info.mode === 'recorded');
  useEffect(() => {
    recorded.current = info.mode === 'recorded';
  }, [info.mode]);

  useEffect(() => {
    if (!scenarioId && !testParam) return;
    const test = isRobustnessTest(testParam) ? testParam : null;
    if (!scenarioId) {
      if (test !== null) selectTest(test);
      return;
    }
    void loadScenarioCatalog(client).then((catalog) => {
      if (catalog.status === 'failed') {
        setNotice(catalog.error);
        return;
      }
      if (catalog.status !== 'ready') return;
      const found = catalog.scenarios.find((scenario) => scenario.id === scenarioId);
      if (!found) {
        setNotice(
          labError('not_found', `There is no example called "${scenarioId}".`, {
            hint: 'Pick one from the list on this page, or browse them in Scenarios.',
          }),
        );
        return;
      }
      selectScenario(found.id);
      const entry = test ?? entryTest(found, recorded.current);
      if (entry !== null) selectTest(entry);
    });
  }, [client, scenarioId, testParam, setNotice]);
}

/** Says what a run reports to a screen reader. Announcements made while this tab was closed stay unsaid. */
function useAnnouncements(announcement: Announcement, announce: (message: string) => void): void {
  const seen = useRef(announcement.seq);
  useEffect(() => {
    if (announcement.seq === seen.current) return;
    seen.current = announcement.seq;
    if (announcement.text !== '') announce(announcement.text);
  }, [announcement, announce]);
}

function labelsOf(tests: readonly RobustnessTestId[]): string {
  return tests.map((id) => TEST_INFO[id].label).join(', ');
}

interface ChooseProps {
  onChoose: (scenario: Scenario, testId: RobustnessTestId | null) => void;
}

function ScenarioLink({
  scenario,
  testId,
  onChoose,
  children,
}: ChooseProps & {
  scenario: Scenario;
  testId: RobustnessTestId | null;
  children: ReactNode;
}): ReactElement {
  return (
    <Link as="button" onClick={() => onChoose(scenario, testId)}>
      {children}
    </Link>
  );
}

interface TestableProps extends ChooseProps {
  scenarios: readonly Scenario[];
  /** Keeps only the scenarios that can run this test; without it, those that can run any. */
  testId: RobustnessTestId | null;
  except: string;
  recorded: boolean;
}

function TestableList({
  scenarios,
  testId,
  except,
  recorded,
  onChoose,
}: TestableProps): ReactElement | null {
  const styles = useRobustnessStyles();
  const entries = scenarios
    .filter((scenario) => scenario.id !== except)
    .map((scenario) => ({ scenario, tests: eligibleTests(scenario) }))
    .filter((entry) => (testId === null ? entry.tests.length > 0 : entry.tests.includes(testId)));
  if (entries.length === 0) return null;
  return (
    <ul className={styles.list}>
      {entries.map(({ scenario, tests }) => (
        <li key={scenario.id}>
          <ScenarioLink
            scenario={scenario}
            testId={testId ?? entryTest(scenario, recorded)}
            onChoose={onChoose}
          >
            {scenario.title}
          </ScenarioLink>
          {testId === null ? <> ({labelsOf(tests)})</> : null}
        </li>
      ))}
    </ul>
  );
}

interface UnavailableProps extends TestableProps {
  scenario: Scenario;
}

/** The scenario cannot run any test: it has no labelled data set to measure. */
function NothingToTest({
  scenario,
  scenarios,
  recorded,
  onChoose,
}: Omit<UnavailableProps, 'testId' | 'except'>): ReactElement {
  const styles = useRobustnessStyles();
  return (
    <div className={styles.group}>
      <h2 className={styles.h2}>Nothing to test here</h2>
      <p className={styles.prose}>
        “{scenario.title}” has no labelled data set, so none of the six tests has anything to
        measure. These scenarios do:
      </p>
      <TestableList
        scenarios={scenarios}
        testId={null}
        except={scenario.id}
        recorded={recorded}
        onChoose={onChoose}
      />
    </div>
  );
}

/** The scenario can run other tests, but not this one. Says what it needs and where it can run. */
function NotAvailable({
  scenario,
  scenarios,
  testId,
  recorded,
  onChoose,
}: Omit<UnavailableProps, 'except'> & { testId: RobustnessTestId }): ReactElement {
  const styles = useRobustnessStyles();
  const info = TEST_INFO[testId];
  const others = scenarios.some(
    (entry) => entry.id !== scenario.id && eligibleTests(entry).includes(testId),
  );
  return (
    <div className={styles.group}>
      <h2 className={styles.h2}>{info.title}</h2>
      <p className={styles.prose}>
        This test needs a scenario that {info.needs}. “{scenario.title}” does not, so it cannot be
        run here.
        {others ? ' These scenarios can run it:' : ' No scenario in the lab can run it yet.'}
      </p>
      <TestableList
        scenarios={scenarios}
        testId={testId}
        except={scenario.id}
        recorded={recorded}
        onChoose={onChoose}
      />
    </div>
  );
}

function Panel({
  testId,
  scenario,
  records,
}: PanelProps & { testId: RobustnessTestId }): ReactElement | null {
  switch (testId) {
    case 'repeat':
      return <RepeatPanel scenario={scenario} records={records} />;
    case 'option-order':
      return <OptionOrderPanel scenario={scenario} records={records} />;
    case 'wording':
      return <WordingPanel scenario={scenario} records={records} />;
    case 'abstain':
      return <AbstainPanel scenario={scenario} records={records} />;
    case 'injection':
      return <InjectionPanel scenario={scenario} records={records} />;
    case 'state-detail':
      return <StateDetailPanel scenario={scenario} records={records} />;
  }
}

/** One test of one scenario: reads the data set, then shows the panel, or says why it cannot. */
function TestPanel({
  scenario,
  scenarios,
  testId,
  recorded,
  onChoose,
}: Omit<UnavailableProps, 'except' | 'testId'> & { testId: RobustnessTestId }): ReactElement {
  const styles = useRobustnessStyles();
  const { client } = useSession();
  const { datasets } = useRobustness();
  const datasetId = scenario.evaluation?.datasetId ?? null;
  const available = eligibleTests(scenario).includes(testId);
  const needsData = available && datasetId !== null;

  useEffect(() => {
    if (!needsData || datasetId === null || getRobustness().datasets[datasetId] !== undefined)
      return;
    void ensureDataset(client, datasetId);
  }, [client, datasetId, needsData]);

  if (!available || datasetId === null) {
    return (
      <NotAvailable
        scenario={scenario}
        scenarios={scenarios}
        testId={testId}
        recorded={recorded}
        onChoose={onChoose}
      />
    );
  }
  const dataset = datasets[datasetId];
  if (dataset === undefined || dataset.status === 'loading') {
    return (
      <div className={styles.group}>
        <h2 className={styles.h2}>{TEST_INFO[testId].title}</h2>
        <Spinner size="small" labelPosition="after" label="Reading the data set…" />
      </div>
    );
  }
  if (dataset.status === 'failed') {
    return (
      <div className={styles.group}>
        <h2 className={styles.h2}>{TEST_INFO[testId].title}</h2>
        <ErrorNotice
          error={dataset.error}
          title="The data set could not be read"
          onRetry={() => {
            void ensureDataset(client, datasetId);
          }}
        />
      </div>
    );
  }
  return (
    <Panel
      key={`${scenario.id}:${testId}`}
      testId={testId}
      scenario={scenario}
      records={dataset.records}
    />
  );
}

function Workspace({ scenarios }: { scenarios: readonly Scenario[] }): ReactElement {
  const styles = useRobustnessStyles();
  const { info } = useSession();
  const { stored } = useRobustness();
  const baseId = useId('robustness');
  const panelRef = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);
  const recorded = info.mode === 'recorded';

  // A link inside the panel disappears when the panel it opens replaces it. Focus goes to the new panel.
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    panelRef.current?.focus();
  });

  const scenario = chooseScenario(scenarios, stored.scenarioId);
  if (scenario === null) {
    return (
      <p className={styles.empty}>
        The lab has no scenarios to test. Add one in the scenarios folder and reload.
      </p>
    );
  }
  const eligible = eligibleTests(scenario);
  const testId = stored.testId ?? entryTest(scenario, recorded) ?? ROBUSTNESS_TESTS[0];
  const listed = scenarios.filter(
    (entry) => entry.id === scenario.id || eligibleTests(entry).length > 0,
  );

  const choose = (next: Scenario, wanted: RobustnessTestId | null): void => {
    moveFocus.current = true;
    selectScenario(next.id);
    const test =
      wanted ?? (eligibleTests(next).includes(testId) ? testId : entryTest(next, recorded));
    if (test !== null) selectTest(test);
  };
  const pick = (id: string): void => {
    const next = scenarios.find((entry) => entry.id === id);
    if (!next) return;
    selectScenario(next.id);
    if (!eligibleTests(next).includes(testId)) {
      const entry = entryTest(next, recorded);
      if (entry !== null) selectTest(entry);
    }
  };

  const tabId = (id: RobustnessTestId): string => `${baseId}-tab-${id}`;
  const panelId = `${baseId}-panel`;

  return (
    <div className={styles.group}>
      <div className={styles.picker}>
        <div className={styles.scenarioField}>
          <Field
            label="Scenario"
            hint={
              eligible.length > 0
                ? `Tests this scenario can run: ${labelsOf(eligible)}.`
                : 'No test can run on this scenario.'
            }
          >
            <Select value={scenario.id} onChange={(_event, data) => pick(data.value)}>
              {listed.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {eligibleTests(entry).length > 0
                    ? entry.title
                    : `${entry.title} (no test available)`}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className={styles.tabs}>
          <TabList
            aria-label="Test"
            className={styles.tabList}
            selectedValue={testId}
            onTabSelect={(_event, data) => {
              if (isRobustnessTest(data.value)) selectTest(data.value);
            }}
          >
            {ROBUSTNESS_TESTS.map((id) => (
              <Tab
                key={id}
                id={tabId(id)}
                value={id}
                aria-controls={id === testId ? panelId : undefined}
              >
                {TEST_INFO[id].label}
              </Tab>
            ))}
          </TabList>
        </div>
      </div>
      <div
        ref={panelRef}
        role="tabpanel"
        id={panelId}
        aria-labelledby={tabId(testId)}
        tabIndex={-1}
        className={styles.panel}
      >
        {eligible.length === 0 ? (
          <NothingToTest
            scenario={scenario}
            scenarios={scenarios}
            recorded={recorded}
            onChoose={choose}
          />
        ) : (
          <TestPanel
            scenario={scenario}
            scenarios={scenarios}
            testId={testId}
            recorded={recorded}
            onChoose={choose}
          />
        )}
      </div>
    </div>
  );
}

export default function RobustnessTab(): ReactElement {
  const styles = useRobustnessStyles();
  const { client } = useSession();
  const catalog = usePlayground().scenarios;
  const { announce, region } = useAnnouncer();
  const { announcement } = useRobustness();

  useEffect(() => {
    void loadScenarioCatalog(client);
  }, [client]);
  useRouteTarget();
  useAnnouncements(announcement, announce);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Robustness"
        description="How stable are the answers? Each test changes one thing about a request, such as the order of the options, the wording or the text in a notes field, and counts how often the answer moves. The lab measures; you decide what is acceptable."
      />
      {catalog.status === 'ready' ? (
        <Workspace scenarios={catalog.scenarios} />
      ) : catalog.status === 'failed' ? (
        <ErrorNotice
          error={catalog.error}
          title="The scenarios could not be loaded"
          onRetry={() => {
            void loadScenarioCatalog(client);
          }}
        />
      ) : (
        <Spinner size="small" labelPosition="after" label="Loading the scenarios…" />
      )}
      {region}
    </div>
  );
}
