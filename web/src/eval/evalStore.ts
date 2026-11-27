import { useMemo, useSyncExternalStore } from 'react';
import {
  hasErrors,
  isReservedKey,
  labError,
  stateForRecord,
  type DatasetManifest,
  type DatasetRecord,
  type EvalTarget,
  type EvalTask,
  type LabError,
  type Price,
  type QuestionType,
  type SavedRun,
  type Scenario,
  type ValidationIssue,
} from '@shared/index';
import type { LabClient } from '../api/client';
import { plural } from '../format';
import type { PoolClock } from '../lib/pool';
import {
  addQuestion,
  blankDraft,
  checkDraft,
  draftToRequest,
  duplicateQuestion,
  removeQuestion,
  requestToDraft,
  setStateMode as setDraftStateMode,
  setStateText as setDraftStateText,
  stateIssues,
  type Draft,
  type DraftIssue,
} from '../questions/draft';
import { resolveOpenStates, type QuestionEditing } from '../questions/editing';
import {
  datasetFromUpload,
  fetchDataset,
  fetchDatasetCatalog,
  type ColumnMapping,
  type DatasetCatalog,
  type LoadedDataset,
  type ParsedUpload,
} from './ingest';
import {
  estimateRun,
  runEvaluation,
  type EvaluationOutcome,
  type RunEstimate,
  type RunProgress,
  type StopReason,
} from './runEvaluation';
import {
  defaultSettings,
  plannedRowCount,
  resolveSettings,
  type ResolvedSettings,
  type SettingsField,
  type SettingsText,
} from './runSettings';
import { addRun } from './runStore';
import {
  blankTarget,
  buildEvalTask,
  checkEvalTask,
  defaultStateFields,
  defaultTemplate,
  describeLabelColumns,
  inputColumns,
  retargetColumn,
  retargetQuestion,
  suggestTargets,
  type LabelColumn,
  type QuestionSet,
  type StateMode,
  type TargetKind,
} from './taskBuilder';

/**
 * What the Evaluate tab holds. Module-level like the Playground's store, so a run and its settings survive a
 * switch to another tab. Nothing is written to browser storage: uploaded rows stay in memory.
 *
 * The questions are edited in a `Draft`, but only its questions count. Its state text is the rendered state of
 * record 1, so the question checks run against a real situation; checks about the state are not shown there.
 */

export type CatalogState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; catalog: DatasetCatalog }
  | { status: 'failed'; error: LabError };

export interface UploadState {
  upload: ParsedUpload;
  mapping: ColumnMapping;
  /** Problems with the column choices. An error stops the run. */
  issues: ValidationIssue[];
}

export interface LoadingState {
  kind: 'dataset' | 'scenario';
  id: string;
}

export interface ActiveRun {
  label: string;
  counts: RunProgress;
  /** True once the person asked to cancel and the rows already sent are finishing. */
  cancelling: boolean;
}

/** How the latest run ended, kept until the next run or until another dataset replaces the form. */
export interface LastRun {
  label: string;
  /** The id of the saved run, or null when nothing was saved. */
  runId: string | null;
  stopReason: StopReason | null;
  /** The failures that stopped a run with `fatal_errors`. */
  stopCode: EvaluationOutcome['stopCode'];
  counts: RunProgress;
  firstError: EvaluationOutcome['firstError'];
  budgetUsd: number | null;
  notes: string | null;
}

export interface EvalState {
  catalog: CatalogState;
  loading: LoadingState | null;
  datasetError: LabError | null;
  dataset: LoadedDataset | null;
  /** Set while the dataset came from an upload. */
  upload: UploadState | null;
  stateMode: StateMode;
  stateTemplate: string;
  stateFields: string[];
  sliceColumns: string[];
  baselineColumn: string | null;
  draft: Draft;
  expanded: Record<string, boolean>;
  targets: EvalTarget[];
  /** The last usable name of each question by id, so a rename carries over to the targets that use it. */
  anchors: Record<string, string>;
  settings: SettingsText;
  runLabel: string;
  activeRun: ActiveRun | null;
  lastRun: LastRun | null;
  error: LabError | null;
  loadedScenario: { id: string; title: string } | null;
}

function initialState(): EvalState {
  return {
    catalog: { status: 'idle' },
    loading: null,
    datasetError: null,
    dataset: null,
    upload: null,
    stateMode: 'template',
    stateTemplate: '',
    stateFields: [],
    sliceColumns: [],
    baselineColumn: null,
    draft: blankDraft(),
    expanded: {},
    targets: [],
    anchors: {},
    settings: defaultSettings(0),
    runLabel: '',
    activeRun: null,
    lastRun: null,
    error: null,
    loadedScenario: null,
  };
}

let state: EvalState = initialState();
let controller: AbortController | null = null;
/** Changes when the store is reset, so a run that outlives a reset does not write into the new state. */
let epoch = 0;
/** Changes with every dataset or scenario request, so only the latest one applies. */
let loadToken = 0;
let catalogRequest: Promise<void> | null = null;
const listeners = new Set<() => void>();

function update(patch: Partial<EvalState>): void {
  state = { ...state, ...patch };
  for (const listener of [...listeners]) listener();
}

export function getEvalState(): EvalState {
  return state;
}

export function subscribeEvalStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The whole state. It changes on every progress update, so parts of the page that do not need it should use `useEvalSelector`. */
export function useEvalState(): EvalState {
  return useSyncExternalStore(subscribeEvalStore, getEvalState, getEvalState);
}

/** Re-renders only when the selected value changes. The selector must return the same value for the same state: pick a field or use one of the `select...` functions. */
export function useEvalSelector<T>(select: (current: EvalState) => T): T {
  return useSyncExternalStore(
    subscribeEvalStore,
    () => select(state),
    () => select(state),
  );
}

/** Aborts a run and puts everything back to the start. Used by tests. */
export function resetEvalStore(): void {
  controller?.abort();
  controller = null;
  epoch += 1;
  loadToken += 1;
  catalogRequest = null;
  state = initialState();
  for (const listener of [...listeners]) listener();
}

// ---------------------------------------------------------------------------------------------------
// Memoising

/** Remembers the last result. Arguments are compared one by one, so pass identities that stay the same while nothing changed. */
function memoizeLast<Args extends readonly unknown[], Result>(
  compute: (...args: Args) => Result,
): (...args: Args) => Result {
  let last: { args: Args; result: Result } | null = null;
  return (...args: Args): Result => {
    const known = last;
    if (
      known &&
      known.args.length === args.length &&
      known.args.every((value, index) => Object.is(value, args[index]))
    ) {
      return known.result;
    }
    const result = compute(...args);
    last = { args, result };
    return result;
  };
}

// ---------------------------------------------------------------------------------------------------
// Questions, the task and what can be derived from them

/** A scenario's own question objects, kept until the first edit so a run sends exactly what the recordings hold. */
const pristineQuestions = new WeakMap<object, QuestionSet>();
const derivedQuestions = new WeakMap<object, QuestionSet>();

/** The questions as the model receives them. Questions that cannot be sent (blank, reserved or repeated names) are left out. */
function questionsOf(draft: Draft): QuestionSet {
  const pristine = pristineQuestions.get(draft.questions);
  if (pristine) return pristine;
  const known = derivedQuestions.get(draft.questions);
  if (known) return known;
  const questions =
    draftToRequest({ ...draft, stateMode: 'text', stateText: 'x' }).request?.questions ?? {};
  derivedQuestions.set(draft.questions, questions);
  return questions;
}

export function selectQuestions(current: EvalState): QuestionSet {
  return questionsOf(current.draft);
}

const buildTask = memoizeLast(
  (
    manifest: DatasetManifest,
    stateMode: StateMode,
    stateTemplate: string,
    stateFields: string[],
    questions: QuestionSet,
    targets: EvalTarget[],
    sliceColumns: string[],
    baselineColumn: string | null,
  ): EvalTask =>
    buildEvalTask({
      manifest,
      stateMode,
      stateTemplate,
      stateFields,
      questions,
      targets,
      sliceColumns,
      baselineColumn,
    }),
);

/** The task the run would use right now, or null before a dataset is chosen. */
export function selectTask(current: EvalState): EvalTask | null {
  const { dataset } = current;
  if (!dataset) return null;
  return buildTask(
    dataset.manifest,
    current.stateMode,
    current.stateTemplate,
    current.stateFields,
    questionsOf(current.draft),
    current.targets,
    current.sliceColumns,
    current.baselineColumn,
  );
}

const NO_ISSUES: readonly ValidationIssue[] = [];

const checkTask = memoizeLast(
  (
    task: EvalTask,
    manifest: DatasetManifest,
    records: readonly DatasetRecord[],
    hasQuestions: boolean,
  ): readonly ValidationIssue[] =>
    // With questions in the draft, an empty set means they cannot be sent, and the question editors say why.
    checkEvalTask(task, manifest, records).filter(
      (issue) => !(hasQuestions && issue.code === 'eval.questions.empty'),
    ),
);

/** Everything wrong or doubtful about the task: state inputs, targets, columns. */
export function selectTaskIssues(current: EvalState): readonly ValidationIssue[] {
  const task = selectTask(current);
  const { dataset } = current;
  if (!task || !dataset) return NO_ISSUES;
  return checkTask(task, dataset.manifest, dataset.records, current.draft.questions.length > 0);
}

const NO_LABEL_COLUMNS: readonly LabelColumn[] = [];

const labelColumnsMemo = memoizeLast(
  (manifest: DatasetManifest, records: readonly DatasetRecord[]): readonly LabelColumn[] =>
    describeLabelColumns(manifest, records),
);

/** The label columns with what they hold, to choose targets from. */
export function selectLabelColumns(current: EvalState): readonly LabelColumn[] {
  const { dataset } = current;
  return dataset ? labelColumnsMemo(dataset.manifest, dataset.records) : NO_LABEL_COLUMNS;
}

const chipsMemo = memoizeLast((manifest: DatasetManifest, stateFields: string[]): string[] => {
  const columns = inputColumns(manifest);
  return [...columns, ...stateFields.filter((name) => !columns.includes(name))];
});

const NO_STRINGS: string[] = [];

/** The columns that can be an input: the state columns and the id column, plus anything the task already uses. */
export function selectInputColumns(current: EvalState): string[] {
  const { dataset } = current;
  return dataset ? chipsMemo(dataset.manifest, current.stateFields) : NO_STRINGS;
}

export interface StatePreview {
  /** The id of record 1. */
  recordId: string | null;
  text: string;
  isJson: boolean;
  /** Fields the state uses that record 1 does not have. */
  missing: string[];
}

function renderFirstRecord(
  dataset: LoadedDataset | null,
  stateMode: StateMode,
  stateTemplate: string,
  stateFields: string[],
): StatePreview | null {
  const record = dataset?.records[0];
  if (!dataset || !record) return null;
  const { state: rendered, missing } = stateForRecord(
    { stateMode, stateTemplate, stateFields },
    record,
  );
  const id = record[dataset.manifest.idColumn];
  return {
    recordId: id === undefined || id === null ? null : String(id),
    text: typeof rendered === 'string' ? rendered : JSON.stringify(rendered, null, 2),
    isJson: typeof rendered !== 'string',
    missing,
  };
}

const previewMemo = memoizeLast(renderFirstRecord);

/** What the model would be sent for record 1. */
export function selectStatePreview(current: EvalState): StatePreview | null {
  return previewMemo(
    current.dataset,
    current.stateMode,
    current.stateTemplate,
    current.stateFields,
  );
}

const NO_RECORD_STATE = 'No record yet.';

/** Writes the state of record 1 into the draft. The questions array is kept, so nothing about the questions changes. */
function withSampleState(draft: Draft, preview: StatePreview | null): Draft {
  const text = preview && preview.text.trim() !== '' ? preview.text : NO_RECORD_STATE;
  return setDraftStateText(setDraftStateMode(draft, preview?.isJson ? 'json' : 'text'), text);
}

let lastQuestionIssues: readonly DraftIssue[] = [];

function sameIssues(a: readonly DraftIssue[], b: readonly DraftIssue[]): boolean {
  return (
    a.length === b.length &&
    a.every((issue, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        issue.code === other.code &&
        issue.path === other.path &&
        issue.severity === other.severity &&
        issue.message === other.message &&
        issue.questionId === other.questionId
      );
    })
  );
}

const questionIssuesMemo = memoizeLast((draft: Draft): readonly DraftIssue[] => {
  const all = checkDraft(draft).issues;
  const aboutState = new Set(stateIssues(all));
  const next = all.filter((issue) => !aboutState.has(issue) && !issue.code.startsWith('state.'));
  // The state text changes with every edit of the template; the issues usually do not.
  if (sameIssues(lastQuestionIssues, next)) return lastQuestionIssues;
  lastQuestionIssues = next;
  return next;
});

/** What `QuestionEditing.issues` carries: the draft's issues without the ones about the state. */
export function selectQuestionIssues(current: EvalState): readonly DraftIssue[] {
  return questionIssuesMemo(current.draft);
}

const stateIssuesMemo = memoizeLast((draft: Draft): readonly DraftIssue[] =>
  stateIssues(checkDraft(draft).issues),
);

const NO_DRAFT_ISSUES: readonly DraftIssue[] = [];

/** Problems with the state of record 1 itself, such as being too long for the service. */
export function selectStateIssues(current: EvalState): readonly DraftIssue[] {
  return current.dataset ? stateIssuesMemo(current.draft) : NO_DRAFT_ISSUES;
}

let editorDraft: Draft = state.draft;

/**
 * The draft the question editors get. It stays the same object while the questions do, so typing in the state
 * template does not re-render every question editor.
 */
export function selectEditorDraft(current: EvalState): Draft {
  if (
    editorDraft.questions !== current.draft.questions ||
    editorDraft.assets !== current.draft.assets
  )
    editorDraft = current.draft;
  return editorDraft;
}

export function selectExpanded(current: EvalState): Record<string, boolean> {
  return current.expanded;
}

const settingsMemo = memoizeLast(
  (settings: SettingsText, rowCount: number, maxConcurrency: number): ResolvedSettings =>
    resolveSettings(settings, rowCount, maxConcurrency),
);

/** The typed settings read as a run configuration, with what is wrong with them. `maxConcurrency` is the server's limit. */
export function selectSettings(current: EvalState, maxConcurrency: number): ResolvedSettings {
  return settingsMemo(current.settings, current.dataset?.records.length ?? 0, maxConcurrency);
}

const estimateMemo = memoizeLast(
  (
    task: EvalTask,
    records: readonly DatasetRecord[],
    sampleSize: number | null,
    seed: number | null,
    inputPerMillionUsd: number | null,
    outputPerMillionUsd: number | null,
    budgetUsd: number | null,
  ): RunEstimate =>
    estimateRun({
      task,
      records,
      config: { sampleSize, seed },
      price:
        inputPerMillionUsd === null || outputPerMillionUsd === null
          ? null
          : { inputPerMillionUsd, outputPerMillionUsd },
      budgetUsd,
    }),
);

/** The rows, input tokens and cost the run would have, or null before a dataset is chosen. */
export function selectEstimate(
  current: EvalState,
  price: Price | null,
  maxConcurrency: number,
): RunEstimate | null {
  const task = selectTask(current);
  const { dataset } = current;
  if (!task || !dataset) return null;
  const { config, budgetUsd } = selectSettings(current, maxConcurrency);
  return estimateMemo(
    task,
    dataset.records,
    config.sampleSize,
    config.seed,
    price ? price.inputPerMillionUsd : null,
    price ? price.outputPerMillionUsd : null,
    budgetUsd,
  );
}

export interface Readiness {
  ready: boolean;
  /** Why the run cannot start, most important first. */
  reasons: string[];
}

const NOT_READY_NO_DATASET: Readiness = { ready: false, reasons: ['Choose a dataset first.'] };
const NOT_READY_LOADING: Readiness = {
  ready: false,
  reasons: ['Wait for the dataset to finish loading.'],
};

const readinessMemo = memoizeLast(
  (
    questionCount: number,
    questionIssues: readonly DraftIssue[],
    taskIssues: readonly ValidationIssue[],
    settingsIssues: ResolvedSettings['issues'],
    uploadIssues: readonly ValidationIssue[],
    estimate: RunEstimate | null,
  ): Readiness => {
    const reasons: string[] = [];
    const uploadError = uploadIssues.find((issue) => issue.severity === 'error');
    if (uploadError) reasons.push(uploadError.message);
    if (questionCount === 0) reasons.push('Add at least one question.');
    // With no questions the only problem is the empty set, which the line above already names.
    const questionErrors =
      questionCount === 0 ? 0 : questionIssues.filter((issue) => issue.severity === 'error').length;
    if (questionErrors > 0)
      reasons.push(`Fix ${plural(questionErrors, 'problem')} in the questions.`);
    // With no question, "Add at least one question." above already covers the task's own checks for questions and targets.
    const covered =
      questionCount === 0
        ? new Set(['eval.questions.empty', 'eval.targets.empty'])
        : new Set(['eval.questions.empty']);
    for (const issue of taskIssues)
      if (issue.severity === 'error' && !covered.has(issue.code)) reasons.push(issue.message);
    for (const message of Object.values(settingsIssues)) if (message) reasons.push(message);
    if (reasons.length === 0 && estimate && estimate.requests === 0) {
      reasons.push(
        estimate.warnings[0] ?? 'No record gives a request, so there is nothing to run.',
      );
    }
    return { ready: reasons.length === 0, reasons };
  },
);

/** Whether the run can start, and if not, why. */
export function selectReadiness(
  current: EvalState,
  price: Price | null,
  maxConcurrency: number,
): Readiness {
  // A dataset that is still loading is about to replace this form, so a run now would use the wrong one.
  if (current.loading) return NOT_READY_LOADING;
  if (!current.dataset) return NOT_READY_NO_DATASET;
  return readinessMemo(
    current.draft.questions.length,
    selectQuestionIssues(current),
    selectTaskIssues(current),
    selectSettings(current, maxConcurrency).issues,
    current.upload?.issues ?? NO_ISSUES,
    selectEstimate(current, price, maxConcurrency),
  );
}

// ---------------------------------------------------------------------------------------------------
// Dataset

/** Loads the list of built-in datasets once, and again after a failure. Concurrent callers share one request. */
export function loadCatalog(client: Pick<LabClient, 'datasets'>): Promise<void> {
  if (state.catalog.status === 'ready') return Promise.resolve();
  if (catalogRequest) return catalogRequest;
  update({ catalog: { status: 'loading' } });
  const request: Promise<void> = fetchDatasetCatalog(client).then((result) => {
    if (catalogRequest !== request) return;
    catalogRequest = null;
    update({
      catalog: result.ok
        ? { status: 'ready', catalog: result.value }
        : { status: 'failed', error: result.error },
    });
  });
  catalogRequest = request;
  return request;
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** Starts the form over for this dataset: its default state, slices and baseline, default settings and no targets. */
function applyDataset(
  dataset: LoadedDataset,
  upload: UploadState | null,
  keepQuestions: boolean,
): void {
  const { manifest } = dataset;
  const stateFields = defaultStateFields(manifest);
  const stateTemplate = defaultTemplate(stateFields);
  const draft = withSampleState(
    keepQuestions ? state.draft : blankDraft(),
    renderFirstRecord(dataset, 'template', stateTemplate, stateFields),
  );
  update({
    dataset,
    upload,
    loading: null,
    datasetError: null,
    stateMode: 'template',
    stateTemplate,
    stateFields,
    sliceColumns: [...manifest.sliceColumns],
    baselineColumn: manifest.baselineColumn ?? null,
    draft,
    expanded: keepQuestions ? state.expanded : {},
    anchors: keepQuestions ? state.anchors : {},
    targets: [],
    settings: defaultSettings(dataset.records.length),
    runLabel: '',
    loadedScenario: null,
    lastRun: null,
    error: null,
  });
}

export type OpenResult = { ok: true } | { ok: false; error: LabError };

const SUPERSEDED: OpenResult = {
  ok: false,
  error: labError('cancelled', 'Another dataset was chosen first.'),
};

function failLoad(error: LabError): OpenResult {
  update({ loading: null });
  return { ok: false, error };
}

/** The form describes the run that is going, so another dataset cannot replace it until the run ends. */
function refuseWhileRunning(what: 'dataset' | 'example'): OpenResult | null {
  if (!state.activeRun) return null;
  return {
    ok: false,
    error: labError('invalid_request', `The ${what} was not opened because a run is in progress.`, {
      hint: 'Cancel the run or wait for it to finish, then open it again.',
    }),
  };
}

/**
 * Loads a built-in dataset. The questions you wrote stay, because they are yours; with `fresh` they are cleared
 * too. An error with code `cancelled` means a later request replaced this one, and needs no message. It is
 * refused while a run is going.
 */
export async function openDataset(
  client: Pick<LabClient, 'dataset'>,
  id: string,
  options: { fresh?: boolean } = {},
): Promise<OpenResult> {
  const refused = refuseWhileRunning('dataset');
  if (refused) return refused;
  const token = ++loadToken;
  update({ loading: { kind: 'dataset', id }, datasetError: null });
  const result = await fetchDataset(client, id);
  if (token !== loadToken) return SUPERSEDED;
  if (!result.ok) return failLoad(result.error);
  applyDataset(result.value, null, !options.fresh);
  return { ok: true };
}

/** Uses an uploaded file with the column roles it suggests. */
export function loadUpload(upload: ParsedUpload): void {
  loadToken += 1;
  const result = datasetFromUpload(upload, upload.suggested);
  applyDataset(result.dataset, { upload, mapping: result.mapping, issues: result.issues }, true);
}

/** Changes which uploaded column is the id, a label, a slice or the baseline, and keeps the rest of the form where it still fits. */
export function setMapping(mapping: ColumnMapping): void {
  const { upload, dataset: previous } = state;
  if (!upload || !previous) return;
  const result = datasetFromUpload(upload.upload, mapping);
  const { manifest } = result.dataset;
  const before = defaultStateFields(previous.manifest);
  const after = defaultStateFields(manifest);
  const inputs = new Set(inputColumns(manifest));
  const stateTemplate =
    state.stateTemplate === defaultTemplate(before) ? defaultTemplate(after) : state.stateTemplate;
  const stateFields = sameList(state.stateFields, before)
    ? after
    : state.stateFields.filter((name) => inputs.has(name));
  const labels = new Set(manifest.labelColumns);
  update({
    dataset: result.dataset,
    upload: { upload: upload.upload, mapping: result.mapping, issues: result.issues },
    stateTemplate,
    stateFields,
    sliceColumns: [...manifest.sliceColumns],
    baselineColumn: manifest.baselineColumn ?? null,
    targets: state.targets.filter((target) => labels.has(target.labelColumn)),
    draft: withSampleState(
      state.draft,
      renderFirstRecord(result.dataset, state.stateMode, stateTemplate, stateFields),
    ),
    lastRun: null,
  });
}

/** Loads an example's whole evaluation: its dataset, state, questions and targets. */
function applyScenario(scenario: Scenario, task: EvalTask, dataset: LoadedDataset): void {
  const defaults = defaultStateFields(dataset.manifest);
  const stateFields = task.stateFields.length > 0 ? [...task.stateFields] : defaults;
  const stateTemplate =
    task.stateTemplate.trim() !== '' ? task.stateTemplate : defaultTemplate(defaults);
  const draft = withSampleState(
    requestToDraft({ state: '', questions: task.questions }),
    renderFirstRecord(dataset, task.stateMode, stateTemplate, stateFields),
  );
  pristineQuestions.set(draft.questions, task.questions);
  update({
    dataset,
    upload: null,
    loading: null,
    datasetError: null,
    stateMode: task.stateMode,
    stateTemplate,
    stateFields,
    sliceColumns: [...task.sliceColumns],
    baselineColumn: task.baselineColumn ?? null,
    draft,
    expanded: {},
    targets: [...task.targets],
    anchors: Object.fromEntries(
      draft.questions.map((question) => [question.id, question.name.trim()]),
    ),
    settings: defaultSettings(dataset.records.length),
    runLabel: '',
    loadedScenario: { id: scenario.id, title: scenario.title },
    lastRun: null,
    error: null,
  });
}

/** Loads the evaluation of a built-in example by id. An error with code `cancelled` means a later request replaced this one. It is refused while a run is going. */
export async function openScenario(
  client: Pick<LabClient, 'scenarios' | 'dataset'>,
  id: string,
): Promise<OpenResult> {
  const refused = refuseWhileRunning('example');
  if (refused) return refused;
  const token = ++loadToken;
  update({ loading: { kind: 'scenario', id }, datasetError: null });
  const list = await client.scenarios();
  if (token !== loadToken) return SUPERSEDED;
  if (!list.ok) return failLoad(list.error);
  const scenario = list.value.scenarios.find((candidate) => candidate.id === id);
  if (!scenario) {
    return failLoad(
      labError('not_found', `There is no example called "${id}".`, {
        hint: 'Pick one from the Examples menu, or browse them in Scenarios.',
      }),
    );
  }
  const task = scenario.evaluation;
  if (!task) {
    return failLoad(
      labError('not_found', `The example "${scenario.title}" has no evaluation set up.`, {
        hint: 'Choose a dataset below and write your own questions.',
      }),
    );
  }
  const loaded = await fetchDataset(client, task.datasetId);
  if (token !== loadToken) return SUPERSEDED;
  if (!loaded.ok) return failLoad(loaded.error);
  applyScenario(scenario, task, loaded.value);
  return { ok: true };
}

export function setDatasetError(error: LabError | null): void {
  update({ datasetError: error });
}

// ---------------------------------------------------------------------------------------------------
// What the model sees

function commitState(
  patch: Partial<Pick<EvalState, 'stateMode' | 'stateTemplate' | 'stateFields'>>,
): void {
  const next = { ...state, ...patch };
  update({
    ...patch,
    draft: withSampleState(
      state.draft,
      renderFirstRecord(next.dataset, next.stateMode, next.stateTemplate, next.stateFields),
    ),
  });
}

/** Switches between the text template and the JSON of selected fields. An empty side starts from the dataset's defaults. */
export function setStateModeTo(mode: StateMode): void {
  if (state.stateMode === mode) return;
  const { dataset } = state;
  const patch: Partial<Pick<EvalState, 'stateMode' | 'stateTemplate' | 'stateFields'>> = {
    stateMode: mode,
  };
  if (dataset) {
    const defaults = defaultStateFields(dataset.manifest);
    if (mode === 'template' && state.stateTemplate.trim() === '')
      patch.stateTemplate = defaultTemplate(defaults);
    if (mode === 'json' && state.stateFields.length === 0) patch.stateFields = defaults;
  }
  commitState(patch);
}

export function setStateTemplate(text: string): void {
  if (text !== state.stateTemplate) commitState({ stateTemplate: text });
}

/**
 * Adds or removes a field from the JSON state, keeping the dataset's column order. Only columns the form offers can
 * be added: a label, slice or baseline column is never an input. One a loaded example already lists can be removed.
 */
export function toggleStateField(name: string): void {
  const { dataset } = state;
  if (!dataset) return;
  const order = inputColumns(dataset.manifest);
  if (!order.includes(name) && !state.stateFields.includes(name)) return;
  const chosen = new Set(state.stateFields);
  if (chosen.has(name)) chosen.delete(name);
  else chosen.add(name);
  const stateFields = [
    ...order.filter((column) => chosen.has(column)),
    ...state.stateFields.filter((column) => chosen.has(column) && !order.includes(column)),
  ];
  commitState({ stateFields });
}

// ---------------------------------------------------------------------------------------------------
// Questions

function renameTargets(targets: EvalTarget[], renames: ReadonlyMap<string, string>): EvalTarget[] {
  if (renames.size === 0) return targets;
  return targets.map((target) => {
    if (target.kind === 'multilabel') {
      const labels = target.labels.map((pair) => {
        const renamed = renames.get(pair.question);
        return renamed === undefined ? pair : { ...pair, question: renamed };
      });
      return labels.some((pair, index) => pair !== target.labels[index])
        ? { ...target, labels }
        : target;
    }
    const renamed = renames.get(target.question);
    return renamed === undefined ? target : { ...target, question: renamed };
  });
}

/**
 * Keeps the targets pointing at the right questions when a question is renamed. Each question remembers its
 * last usable name (an anchor); a new usable name is a rename of that anchor. All renames of one edit apply
 * together, so two questions can swap names. A removed question leaves its targets to report the problem.
 */
function followRenames(
  draft: Draft,
  anchors: Readonly<Record<string, string>>,
  targets: EvalTarget[],
): { anchors: Record<string, string>; targets: EvalTarget[] } {
  const names = draft.questions.map((question) => question.name.trim());
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  const next: Record<string, string> = {};
  const renames = new Map<string, string>();
  draft.questions.forEach((question, index) => {
    const name = names[index] ?? '';
    const usable = name !== '' && !isReservedKey(name) && counts.get(name) === 1;
    const anchor = anchors[question.id];
    if (anchor === undefined) {
      if (usable) next[question.id] = name;
      return;
    }
    if (usable && name !== anchor) renames.set(anchor, name);
    next[question.id] = usable ? name : anchor;
  });
  return { anchors: next, targets: renameTargets(targets, renames) };
}

function commitDraft(draft: Draft, extra: Partial<EvalState> = {}): void {
  const followed = followRenames(draft, state.anchors, state.targets);
  update({ ...extra, draft, anchors: followed.anchors, targets: followed.targets });
}

/** Applies a pure change to the questions draft. */
export function editDraft(change: (draft: Draft) => Draft): void {
  const next = change(state.draft);
  if (next !== state.draft) commitDraft(next);
}

function openedWith(id: string): Record<string, boolean> {
  return { ...state.expanded, ...resolveOpenStates(state.draft, state.expanded), [id]: true };
}

export function addQuestionOfType(type: QuestionType): string {
  const { draft, id } = addQuestion(state.draft, type);
  commitDraft(draft, { expanded: openedWith(id) });
  return id;
}

export function duplicateQuestionById(questionId: string): string | null {
  const { draft, id } = duplicateQuestion(state.draft, questionId);
  if (id === null) return null;
  commitDraft(draft, { expanded: openedWith(id) });
  return id;
}

export function removeQuestionById(questionId: string): void {
  const next = removeQuestion(state.draft, questionId);
  if (next !== state.draft) commitDraft(next);
}

export function setQuestionOpen(questionId: string, open: boolean): void {
  update({ expanded: { ...state.expanded, [questionId]: open } });
}

export function setAllQuestionsOpen(open: boolean): void {
  update({
    expanded: Object.fromEntries(state.draft.questions.map((question) => [question.id, open])),
  });
}

/** What the shared question list needs from this tab. */
export function useEvalQuestionEditing(announce: (message: string) => void): QuestionEditing {
  const draft = useEvalSelector(selectEditorDraft);
  const issues = useEvalSelector(selectQuestionIssues);
  const expanded = useEvalSelector(selectExpanded);
  return useMemo(
    () => ({
      draft,
      issues,
      expanded,
      edit: editDraft,
      addQuestion: addQuestionOfType,
      duplicateQuestion: duplicateQuestionById,
      removeQuestion: removeQuestionById,
      setOpen: setQuestionOpen,
      setAllOpen: setAllQuestionsOpen,
      announce,
    }),
    [draft, issues, expanded, announce],
  );
}

// ---------------------------------------------------------------------------------------------------
// Targets

/** Adds a target of this kind for a question and label column that are not used yet. False when there is nothing to offer. */
export function addTarget(kind: TargetKind): boolean {
  if (!state.dataset) return false;
  const target = blankTarget(
    kind,
    questionsOf(state.draft),
    selectLabelColumns(state),
    state.targets,
  );
  if (!target) return false;
  update({ targets: [...state.targets, target] });
  return true;
}

export function updateTarget(index: number, target: EvalTarget): void {
  if (state.targets[index] === undefined || state.targets[index] === target) return;
  update({
    targets: state.targets.map((current, position) => (position === index ? target : current)),
  });
}

export function removeTarget(index: number): void {
  if (state.targets[index] === undefined) return;
  update({ targets: state.targets.filter((_, position) => position !== index) });
}

export function changeTargetQuestion(index: number, name: string): void {
  const target = state.targets[index];
  if (target) updateTarget(index, retargetQuestion(target, name, questionsOf(state.draft)));
}

export function changeTargetColumn(index: number, name: string): void {
  const target = state.targets[index];
  if (target) updateTarget(index, retargetColumn(target, name, selectLabelColumns(state)));
}

/** Replaces the targets with a guess from the question and column names. Returns how many it found; nothing changes when it finds none. */
export function matchAutomatically(): number {
  const { dataset } = state;
  if (!dataset) return 0;
  const targets = suggestTargets(dataset.manifest, questionsOf(state.draft), dataset.records);
  if (targets.length > 0) update({ targets });
  return targets.length;
}

// ---------------------------------------------------------------------------------------------------
// Settings and running

export function setSetting(field: SettingsField, value: string): void {
  if (state.settings[field] !== value) update({ settings: { ...state.settings, [field]: value } });
}

export function setRunLabel(value: string): void {
  if (value !== state.runLabel) update({ runLabel: value });
}

export function setEvalError(error: LabError | null): void {
  update({ error });
}

export interface StartRunOptions {
  client: Pick<LabClient, 'decide'>;
  mode: SavedRun['mode'];
  price: Price | null;
  /** The server's limit on requests at once. */
  maxConcurrency: number;
  /** Replaced in tests. */
  now?: () => number;
  clock?: PoolClock;
}

export type StartRunResult =
  | { started: true; outcome: EvaluationOutcome; saved: boolean }
  | { started: false; reason: string };

const PROGRESS_INTERVAL_MS = 100;
const MAX_LABEL_LENGTH = 200;

function emptyCounts(total: number): RunProgress {
  return {
    total,
    done: 0,
    answered: 0,
    failed: 0,
    recordingMisses: 0,
    notSent: 0,
    inputTokens: 0,
    outputTokens: 0,
    spentUsd: null,
  };
}

/**
 * Runs the evaluation and keeps the result. A run is not cancelled when the tab is left: it carries on and its
 * result is waiting on return. It is saved to the run history when at least one row was answered; otherwise the
 * first failure is kept in `error`.
 */
export async function startRun(options: StartRunOptions): Promise<StartRunResult> {
  const snapshot = state;
  if (snapshot.activeRun) return { started: false, reason: 'A run is already in progress.' };
  const readiness = selectReadiness(snapshot, options.price, options.maxConcurrency);
  const task = selectTask(snapshot);
  const { dataset } = snapshot;
  if (!readiness.ready || !task || !dataset) {
    return { started: false, reason: readiness.reasons[0] ?? 'The run is not ready to start.' };
  }

  const { config, budgetUsd } = selectSettings(snapshot, options.maxConcurrency);
  const label = (
    snapshot.runLabel.trim() ||
    snapshot.loadedScenario?.title ||
    dataset.manifest.title
  ).slice(0, MAX_LABEL_LENGTH);
  const own = new AbortController();
  controller = own;
  const runEpoch = epoch;
  const now = options.now ?? Date.now;
  let lastPush = Number.NEGATIVE_INFINITY;

  update({
    activeRun: {
      label,
      counts: emptyCounts(plannedRowCount(config, dataset.records.length)),
      cancelling: false,
    },
    error: null,
    lastRun: null,
  });

  const outcome = await runEvaluation({
    client: options.client,
    task,
    records: dataset.records,
    mode: options.mode,
    config,
    label,
    scenarioId: snapshot.loadedScenario?.id,
    price: options.price ?? undefined,
    budgetUsd,
    signal: own.signal,
    now: options.now,
    clock: options.clock,
    onProgress: (counts) => {
      const at = now();
      if (epoch !== runEpoch || !state.activeRun || at - lastPush < PROGRESS_INTERVAL_MS) return;
      lastPush = at;
      update({ activeRun: { ...state.activeRun, counts } });
    },
  });

  if (controller === own) controller = null;
  if (epoch !== runEpoch) return { started: true, outcome, saved: false };

  const saved = outcome.counts.answered > 0;
  if (saved) addRun(outcome.run);
  update({
    activeRun: null,
    lastRun: {
      label,
      runId: saved ? outcome.run.id : null,
      stopReason: outcome.stopReason,
      stopCode: outcome.stopCode,
      counts: outcome.counts,
      firstError: outcome.firstError,
      budgetUsd,
      notes: outcome.run.notes ?? null,
    },
    error:
      !saved && outcome.firstError
        ? labError(outcome.firstError.code, outcome.firstError.message)
        : null,
  });
  return { started: true, outcome, saved };
}

/** Stops starting rows. The ones already sent finish, and then the run ends with what it has. */
export function cancelRun(): void {
  if (!controller) return;
  controller.abort();
  if (state.activeRun && !state.activeRun.cancelling)
    update({ activeRun: { ...state.activeRun, cancelling: true } });
}

/** True while a run is going, including after the tab was left and came back. */
export function selectRunning(current: EvalState): boolean {
  return current.activeRun !== null;
}

/** Whether the task has any problem that is an error, to enable or disable parts of the page. */
export function selectHasTaskErrors(current: EvalState): boolean {
  return hasErrors([...selectTaskIssues(current)]);
}
