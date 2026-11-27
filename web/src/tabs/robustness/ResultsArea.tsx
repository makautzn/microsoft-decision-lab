import {
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  mergeClasses,
} from '@fluentui/react-components';
import { useMemo } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Scenario } from '@shared/index';
import { CopyButton } from '../../ui/CopyButton';
import { usePricing } from '../../ui/usePricing';
import { MIN_USABLE_ROWS, analyse } from './analysis';
import type {
  AbstainAnalysis,
  Coverage,
  InjectionAnalysis,
  OptionOrderAnalysis,
  SpreadAnalysis,
  StateDetailAnalysis,
  TestAnalysis,
} from './analysis';
import { TEST_TEXT, coverageText, findingFor, summaryText, tooFewText } from './findings';
import type { Finding } from './findings';
import { Block, Disclosure, NoteList, SaveRuns } from './parts';
import type { RunEntry } from './robustnessStore';
import { describeOutcome, runsOf } from './runPlan';
import type { PlanOutcome } from './runPlan';
import { useRobustnessStyles } from './styles';
import { useNoiseReading, useTestRun } from './useTestRun';
import { TEST_INFO } from './variants';
import type { RobustnessTestId } from './variants';

/** The analysis each test produces. Repeat and Wording share one shape. */
export interface AnalysisByTest {
  repeat: SpreadAnalysis;
  wording: SpreadAnalysis;
  'option-order': OptionOrderAnalysis;
  abstain: AbstainAnalysis;
  injection: InjectionAnalysis;
  'state-detail': StateDetailAnalysis;
}

function isAnalysisOf<T extends RobustnessTestId>(
  testId: T,
  analysis: TestAnalysis,
): analysis is AnalysisByTest[T] {
  return analysis.testId === testId;
}

/** What a test's own part of the result can use besides its analysis. */
export interface ResultView {
  entry: RunEntry;
  outcome: PlanOutcome;
  coverage: Coverage;
  finding: Finding;
}

export interface ResultsAreaProps<T extends RobustnessTestId> {
  testId: T;
  scenario: Scenario;
  /** What the current settings give; a run made with other settings is marked as out of date. */
  signature: string;
  /** The chart or table of the test (`body`) and its raw numbers (`details`). */
  render: (
    analysis: AnalysisByTest[T],
    view: ResultView,
  ) => { body: ReactNode; details: ReactNode };
}

const STOP_TITLES = {
  cancelled: 'Run cancelled',
  budget: 'Run stopped at the budget',
  fatal_errors: 'Run stopped',
} as const;

/** One message for a run that ended early, however many requests failed. */
function StopNotice({ outcome }: { outcome: PlanOutcome }): ReactElement | null {
  if (outcome.stopReason === null) return null;
  const intent =
    outcome.stopReason === 'fatal_errors'
      ? 'error'
      : outcome.stopReason === 'budget'
        ? 'warning'
        : 'info';
  const failure = outcome.stopReason === 'fatal_errors' ? outcome.firstError?.message : undefined;
  return (
    <MessageBar intent={intent} layout="multiline">
      <MessageBarBody>
        <MessageBarTitle>{STOP_TITLES[outcome.stopReason]}</MessageBarTitle>
        {describeOutcome(outcome)}
        {failure ? ` The first failure was: ${failure}` : ''}
      </MessageBarBody>
    </MessageBar>
  );
}

/**
 * The result of the latest run of a test: the plain finding first, then the test's own table or chart, then the
 * raw numbers behind a disclosure, what the test does not show, and a summary to copy. A run that stopped, an
 * out-of-date run and a run with too few usable rows each get their own message.
 */
export function ResultsArea<T extends RobustnessTestId>({
  testId,
  scenario,
  signature,
  render,
}: ResultsAreaProps<T>): ReactElement {
  const styles = useRobustnessStyles();
  const { price } = usePricing();
  const { entry, running } = useTestRun(scenario.id, testId);
  const noise = useNoiseReading(scenario.id);
  const plan = entry?.plan;
  const outcome = entry?.outcome ?? null;
  const analysis = useMemo(
    () => (plan && outcome ? analyse(plan, runsOf(outcome), { price }) : null),
    [plan, outcome, price],
  );
  const notShown = TEST_TEXT[testId].notShown;
  const notShownNote = (
    <p className={styles.note}>
      <strong>What this does not show.</strong> {notShown}
    </p>
  );

  let content: ReactElement;
  let copy: ReactElement | null = null;
  if (!entry) {
    content = (
      <p className={styles.empty}>No result yet. Choose the settings above and run the test.</p>
    );
  } else if (running || !outcome || !analysis) {
    content = (
      <p className={styles.empty}>Running. The result appears here when the run has finished.</p>
    );
  } else {
    const stale = entry.signature !== signature;
    const staleNote = stale ? (
      <p className={styles.note}>
        The settings changed after this run. Run again to update the result.
      </p>
    ) : null;

    if (analysis.status === 'too-few') {
      content = (
        <div className={styles.group}>
          {staleNote}
          <StopNotice outcome={outcome} />
          <p className={styles.prose}>
            {tooFewText(analysis.coverage, MIN_USABLE_ROWS, entry.mode)}
          </p>
        </div>
      );
    } else if (!isAnalysisOf(testId, analysis.analysis)) {
      content = (
        <p className={styles.empty}>This result belongs to another test. Run this one again.</p>
      );
    } else {
      const finding = findingFor(analysis.analysis);
      const { body, details } = render(analysis.analysis, {
        entry,
        outcome,
        coverage: analysis.coverage,
        finding,
      });
      const noiseText = testId === 'repeat' ? null : noise.text;
      content = (
        <div className={styles.group}>
          {staleNote}
          <StopNotice outcome={outcome} />
          <div className={styles.stack}>
            <p className={mergeClasses(styles.prose, styles.headline)}>{finding.headline}</p>
            <NoteList items={finding.support} />
            <p className={styles.note}>{coverageText(analysis.coverage)}</p>
            {noiseText !== null && <p className={styles.note}>{noiseText}</p>}
          </div>
          {body}
          <Disclosure summary="Details">
            {details}
            <SaveRuns
              testLabel={TEST_INFO[testId].label}
              scenarioId={scenario.id}
              arms={outcome.arms}
            />
          </Disclosure>
        </div>
      );
      copy = (
        <div className={styles.controls}>
          <CopyButton
            label="Copy summary"
            appearance="secondary"
            text={() =>
              summaryText({
                testLabel: TEST_INFO[testId].label,
                scenarioTitle: scenario.title,
                finding,
                coverage: analysis.coverage,
                noise: noiseText,
                mode: entry.mode,
                stopped: outcome.stopMessage,
                notShown,
              })
            }
          />
        </div>
      );
    }
  }

  return (
    <Block title="Result">
      {content}
      {notShownNote}
      {copy}
    </Block>
  );
}
