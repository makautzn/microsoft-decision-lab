import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import {
  Button,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  Tab,
  TabList,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components';
import { ArrowUndoRegular, DismissRegular } from '@fluentui/react-icons';
import { plural } from '../../format';
import { WORKBENCH_QUERY } from '../../nav';
import { checkDraft, countIssues } from '../../questions/draft';
import type { QuestionEditing } from '../../questions/editing';
import { flushFocus, requestFocus } from '../../questions/focus';
import { QuestionList } from '../../questions/QuestionList';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { useAnnouncer } from '../../ui/Announcer';
import { PageHeader } from '../../ui/PageHeader';
import { useMediaQuery } from '../../ui/useMediaQuery';
import { CodePane } from './CodePane';
import { ExampleMenu } from './ExampleMenu';
import { describeRun } from './history';
import { PasteDialog } from './PasteDialog';
import {
  addQuestionOfType,
  cancelRun,
  dismissUndo,
  duplicateQuestionById,
  editDraft,
  getPlayground,
  loadScenarioCatalog,
  removeQuestionById,
  runRequest,
  setAllQuestionsOpen,
  setQuestionOpen,
  setResultTab,
  undoReplace,
  usePlayground,
  type ResultTab,
} from './playgroundStore';
import { RequestPreview } from './RequestPreview';
import { ResultPane } from './ResultPane';
import { RUN_FOCUS_ID, RunBar } from './RunBar';
import { isRunShortcut, runLabel, runStatusText, scenarioIdForRun } from './runStatus';
import type { ExampleInfo } from './starter';
import { StateEditor } from './StateEditor';
import { useRouteScenario } from './useRouteScenario';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  // The workbench fills the height App gives it, and each pane scrolls by itself.
  rootWorkbench: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 0 },
  command: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXS,
    flexShrink: 0,
  },
  // Below the workbench width the page scrolls, so Run stays in reach. The negative margins and the equal
  // padding reach across the gutters of <main> so the bar covers the full width while it is stuck.
  commandSticky: {
    position: 'sticky',
    top: 0,
    zIndex: 2,
    backgroundColor: tokens.colorNeutralBackground2,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    marginLeft: `calc(-1 * ${tokens.spacingHorizontalXXL})`,
    marginRight: `calc(-1 * ${tokens.spacingHorizontalXXL})`,
    paddingLeft: tokens.spacingHorizontalXXL,
    paddingRight: tokens.spacingHorizontalXXL,
    '@media (max-width: 899.98px)': {
      marginLeft: `calc(-1 * ${tokens.spacingHorizontalL})`,
      marginRight: `calc(-1 * ${tokens.spacingHorizontalL})`,
      paddingLeft: tokens.spacingHorizontalL,
      paddingRight: tokens.spacingHorizontalL,
    },
  },
  panes: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXL,
    minWidth: 0,
    marginTop: tokens.spacingVerticalL,
  },
  panesWorkbench: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 1fr)',
    gridTemplateRows: 'minmax(0, 1fr)',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minHeight: 0,
    marginTop: tokens.spacingVerticalS,
  },
  pane: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalXL, minWidth: 0 },
  scrolls: { overflowY: 'auto', minHeight: 0 },
  left: { paddingRight: tokens.spacingHorizontalXL },
  right: {
    paddingLeft: tokens.spacingHorizontalXL,
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  // Keeps the result clear of the sticky command bar when a run scrolls it into view.
  resultNarrow: { scrollMarginTop: '112px' },
  tabs: { backgroundColor: tokens.colorNeutralBackground2 },
  tabsSticky: { position: 'sticky', top: 0, zIndex: 1 },
  panel: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalM, minWidth: 0 },
  note: {
    margin: 0,
    maxWidth: '68ch',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
  example: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXS,
    minWidth: 0,
  },
  exampleTitle: {
    margin: 0,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  exampleSummary: {
    margin: 0,
    maxWidth: '68ch',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
});

const RESULT_TABS: readonly { value: ResultTab; label: string }[] = [
  { value: 'answer', label: 'Answer' },
  { value: 'request', label: 'Request' },
  { value: 'code', label: 'Code' },
];

function isResultTab(value: unknown): value is ResultTab {
  return RESULT_TABS.some((tab) => tab.value === value);
}

function ExampleHeader({
  loaded,
  dirty,
}: {
  loaded: ExampleInfo | null;
  dirty: boolean;
}): ReactElement {
  const styles = useStyles();
  return (
    <div className={styles.example}>
      <p className={styles.exampleTitle}>
        {loaded?.title ?? 'Custom request'}
        {dirty ? ' (edited)' : ''}
      </p>
      <p className={styles.exampleSummary}>
        {loaded?.summary ?? 'Not from the example library: built from scratch, pasted or restored.'}
      </p>
    </div>
  );
}

export default function PlaygroundTab(): ReactElement {
  const styles = useStyles();
  const { client, info } = useSession();
  const { navigate } = useShell();
  const state = usePlayground();
  const { announce, region } = useAnnouncer();
  const workbench = useMediaQuery(WORKBENCH_QUERY);
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const answerRef = useRef<HTMLElement>(null);
  const idBase = useId();

  const { draft, loaded, dirty, expanded, history, running, undo, resultTab } = state;
  const check = useMemo(() => checkDraft(draft), [draft]);
  const errorCount = countIssues(check.issues).errors;
  const canRun = check.valid && check.request !== null && !running;
  const { mode } = info;
  const { configured } = info.connection;

  useEffect(() => {
    void loadScenarioCatalog(client);
  }, [client]);
  useRouteScenario(announce);

  // Edits can add, remove or move a row. Focus follows once the screen has been redrawn.
  useEffect(() => {
    flushFocus();
  });

  const editing = useMemo<QuestionEditing>(
    () => ({
      draft,
      issues: check.issues,
      expanded,
      edit: editDraft,
      addQuestion: addQuestionOfType,
      duplicateQuestion: duplicateQuestionById,
      removeQuestion: removeQuestionById,
      setOpen: setQuestionOpen,
      setAllOpen: setAllQuestionsOpen,
      announce,
    }),
    [draft, check.issues, expanded, announce],
  );

  // Reads the store at call time so a run from a keyboard shortcut never uses an older draft.
  const run = useCallback(() => {
    const current = getPlayground();
    if (current.running) return;
    const next = checkDraft(current.draft);
    if (!next.valid || next.request === null) {
      announce(
        runStatusText({
          running: false,
          errorCount: countIssues(next.issues).errors,
          mode,
          configured,
        }),
      );
      return;
    }
    if (!workbench) {
      answerRef.current?.scrollIntoView({
        block: 'start',
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    }
    void runRequest(client, next.request, {
      label: runLabel(current.loaded, current.dirty),
      scenarioId: scenarioIdForRun(current.loaded, current.dirty),
    });
  }, [announce, client, mode, configured, workbench, reducedMotion]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // Keys from a dialog or menu are portaled out of this element, and are not ours.
    if (!isRunShortcut(event) || !event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    run();
  };

  const announcedRun = useRef<string | undefined>(history[0]?.id);
  useEffect(() => {
    const newest = history[0];
    if (!newest || newest.id === announcedRun.current) return;
    announcedRun.current = newest.id;
    announce(
      newest.outcome.ok
        ? `Answer ready. ${describeRun(newest)}`
        : `Run failed. ${describeRun(newest)}`,
    );
  }, [history, announce]);

  const wasRunning = useRef(running);
  useEffect(() => {
    if (running && !wasRunning.current) announce('Running…');
    wasRunning.current = running;
  }, [running, announce]);

  const tabId = (value: ResultTab): string => `${idBase}-tab-${value}`;
  const panelId = `${idBase}-panel`;
  const closeUndo = (action: () => void): void => {
    action();
    requestFocus(RUN_FOCUS_ID);
  };

  return (
    <div
      className={mergeClasses(styles.root, workbench && styles.rootWorkbench)}
      onKeyDown={onKeyDown}
    >
      <PageHeader
        title="Playground"
        description="Describe a situation, add the questions you want answered, and run it. Change anything and run again."
      />
      <div className={mergeClasses(styles.command, !workbench && styles.commandSticky)}>
        <RunBar
          running={running}
          canRun={canRun}
          status={runStatusText({ running, errorCount, mode, configured })}
          onRun={run}
          onCancel={cancelRun}
        >
          <ExampleMenu
            client={client}
            catalog={state.scenarios}
            announce={announce}
            onBrowse={() => navigate('scenarios')}
          />
          <PasteDialog announce={announce} />
        </RunBar>
        {undo && (
          <MessageBar intent="info" layout="multiline">
            <MessageBarBody>{undo.message}</MessageBarBody>
            <MessageBarActions
              containerAction={
                <Button
                  appearance="transparent"
                  size="small"
                  aria-label="Dismiss"
                  icon={<DismissRegular />}
                  onClick={() => closeUndo(dismissUndo)}
                />
              }
            >
              <Button
                size="small"
                icon={<ArrowUndoRegular />}
                onClick={() => closeUndo(undoReplace)}
              >
                Undo
              </Button>
            </MessageBarActions>
          </MessageBar>
        )}
      </div>

      <div className={mergeClasses(styles.panes, workbench && styles.panesWorkbench)}>
        <section
          aria-label="Situation and questions"
          className={mergeClasses(
            styles.pane,
            workbench && styles.scrolls,
            workbench && styles.left,
          )}
        >
          <ExampleHeader loaded={loaded} dirty={dirty} />
          <StateEditor draft={draft} issues={check.issues} announce={announce} />
          <QuestionList editing={editing} />
        </section>

        <section
          ref={answerRef}
          aria-label="Result"
          className={mergeClasses(
            styles.pane,
            workbench ? mergeClasses(styles.scrolls, styles.right) : styles.resultNarrow,
          )}
        >
          <div className={mergeClasses(styles.tabs, workbench && styles.tabsSticky)}>
            <TabList
              aria-label="Result view"
              selectedValue={resultTab}
              onTabSelect={(_event, data) => {
                if (isResultTab(data.value)) setResultTab(data.value);
              }}
            >
              {RESULT_TABS.map((tab) => (
                <Tab
                  key={tab.value}
                  id={tabId(tab.value)}
                  value={tab.value}
                  aria-controls={tab.value === resultTab ? panelId : undefined}
                >
                  {tab.label}
                </Tab>
              ))}
            </TabList>
          </div>
          <div
            role="tabpanel"
            id={panelId}
            aria-labelledby={tabId(resultTab)}
            className={styles.panel}
          >
            {resultTab !== 'answer' && !check.valid && check.request !== null && (
              <p className={styles.note}>
                The request still has {plural(errorCount, 'error')}, so the service would not accept
                it yet.
              </p>
            )}
            {resultTab === 'answer' && (
              <ResultPane state={state} check={check} onRun={canRun ? run : undefined} />
            )}
            {resultTab === 'request' && <RequestPreview request={check.request} />}
            {resultTab === 'code' && <CodePane request={check.request} />}
          </div>
        </section>
      </div>
      {region}
    </div>
  );
}
