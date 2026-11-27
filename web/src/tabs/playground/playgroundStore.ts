import { useSyncExternalStore } from 'react';
import type {
  ContentWarning,
  DecisionRequest,
  LabError,
  QuestionType,
  Scenario,
} from '@shared/index';
import type { LabClient } from '../../api/client';
import { generateFixtureAssetsSync } from '../../images/generators';
import {
  addQuestion,
  blankDraft,
  duplicateQuestion,
  isBlankDraft,
  makeId,
  removeQuestion,
  requestToDraft,
  type Draft,
} from '../../questions/draft';
import { isQuestionOpen, resolveOpenStates } from '../../questions/editing';
import { recordRun, type RunRecord } from './history';
import { STARTER_INFO, STARTER_REQUEST, type ExampleInfo } from './starter';

export { isQuestionOpen };

/**
 * Playground state lives here rather than in React state so that it survives leaving the tab: a run that
 * finishes while another tab is open is waiting when the user comes back. Nothing is written to browser
 * storage, so nothing typed here outlives the page.
 */

export type ResultTab = 'answer' | 'request' | 'code';

export type ScenarioCatalog =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; scenarios: Scenario[]; warnings: ContentWarning[] }
  | { status: 'failed'; error: LabError };

export interface UndoSnapshot {
  draft: Draft;
  loaded: ExampleInfo | null;
  dirty: boolean;
  expanded: Readonly<Record<string, boolean>>;
  thresholds: Readonly<Record<string, number>>;
  shownRunId: string | null;
}

/** A change that can be taken back, with the words to offer it in. */
export interface UndoOffer {
  message: string;
  snapshot: UndoSnapshot;
}

export interface PlaygroundState {
  draft: Draft;
  /** The example the draft started from, if any. */
  loaded: ExampleInfo | null;
  /** True once the draft has been edited after loading. */
  dirty: boolean;
  /** Open or closed question sections, by question id. Questions without an entry use `isQuestionOpen`'s default. */
  expanded: Readonly<Record<string, boolean>>;
  /** Yes/no thresholds, by question name. */
  thresholds: Readonly<Record<string, number>>;
  history: readonly RunRecord[];
  /** The run shown in the Answer tab. Null shows the empty state. */
  shownRunId: string | null;
  running: boolean;
  /** The change the user can still take back: a replaced draft or a removed question. */
  undo: UndoOffer | null;
  resultTab: ResultTab;
  scenarios: ScenarioCatalog;
}

function createInitialState(): PlaygroundState {
  return {
    draft: requestToDraft(STARTER_REQUEST),
    loaded: STARTER_INFO,
    dirty: false,
    expanded: {},
    thresholds: {},
    history: [],
    shownRunId: null,
    running: false,
    undo: null,
    resultTab: 'answer',
    scenarios: { status: 'idle' },
  };
}

let state: PlaygroundState = createInitialState();
let controller: AbortController | null = null;
let catalogRequest: Promise<ScenarioCatalog> | null = null;
const listeners = new Set<() => void>();

function update(patch: Partial<PlaygroundState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function getPlayground(): PlaygroundState {
  return state;
}

export function subscribePlayground(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePlayground(): PlaygroundState {
  return useSyncExternalStore(subscribePlayground, getPlayground, getPlayground);
}

/** Back to the starter example with no history. Used by tests. */
export function resetPlayground(): void {
  controller?.abort();
  controller = null;
  catalogRequest = null;
  state = createInitialState();
  for (const listener of listeners) listener();
}

// ---------------------------------------------------------------------------------------------------
// Editing

/** Applies an edit to the draft. Any edit also withdraws the offer to undo the last replacement. */
export function editDraft(change: (draft: Draft) => Draft): void {
  const next = change(state.draft);
  if (next === state.draft) return;
  update({ draft: next, dirty: true, undo: null });
}

export function addQuestionOfType(type: QuestionType): string {
  const { draft, id } = addQuestion(state.draft, type);
  update({
    draft,
    dirty: true,
    undo: null,
    expanded: { ...state.expanded, ...resolveOpenStates(state.draft, state.expanded), [id]: true },
  });
  return id;
}

export function duplicateQuestionById(questionId: string): string | null {
  const { draft, id } = duplicateQuestion(state.draft, questionId);
  if (id === null) return null;
  update({
    draft,
    dirty: true,
    undo: null,
    expanded: { ...state.expanded, ...resolveOpenStates(state.draft, state.expanded), [id]: true },
  });
  return id;
}

export function setQuestionOpen(questionId: string, open: boolean): void {
  update({ expanded: { ...state.expanded, [questionId]: open } });
}

export function setAllQuestionsOpen(open: boolean): void {
  update({
    expanded: Object.fromEntries(state.draft.questions.map((question) => [question.id, open])),
  });
}

export function setThreshold(questionName: string, threshold: number): void {
  update({ thresholds: { ...state.thresholds, [questionName]: threshold } });
}

export function setResultTab(resultTab: ResultTab): void {
  if (state.resultTab !== resultTab) update({ resultTab });
}

function snapshotOf(current: PlaygroundState): UndoSnapshot {
  return {
    draft: current.draft,
    loaded: current.loaded,
    dirty: current.dirty,
    expanded: current.expanded,
    thresholds: current.thresholds,
    shownRunId: current.shownRunId,
  };
}

/** Removes a question, and offers to bring it back until the next edit. */
export function removeQuestionById(questionId: string): void {
  const question = state.draft.questions.find((candidate) => candidate.id === questionId);
  if (!question) return;
  const name = question.name.trim();
  update({
    draft: removeQuestion(state.draft, questionId),
    dirty: true,
    undo: {
      message: name === '' ? 'Removed a question.' : `Removed the question "${name}".`,
      snapshot: snapshotOf(state),
    },
  });
}

// ---------------------------------------------------------------------------------------------------
// Replacing the draft

/**
 * Swaps the whole draft. What it replaces is kept for one undo, unless there was nothing worth keeping:
 * a blank draft, or an example that nobody edited and that the Examples menu can bring back.
 * The Answer tab goes back to its empty state unless the new draft is the request of a run that is still shown.
 */
export function replaceDraft(
  draft: Draft,
  loaded: ExampleInfo | null,
  shownRunId: string | null = null,
): void {
  const nothingToKeep = isBlankDraft(state.draft) || (state.loaded !== null && !state.dirty);
  const undo: UndoOffer | null = nothingToKeep
    ? null
    : { message: 'Replaced your previous draft.', snapshot: snapshotOf(state) };
  update({ draft, loaded, dirty: false, expanded: {}, thresholds: {}, shownRunId, undo });
}

export function loadStarter(): void {
  replaceDraft(requestToDraft(STARTER_REQUEST), STARTER_INFO);
}

export function loadBlank(): void {
  replaceDraft(blankDraft(), null);
}

export function loadRequest(request: DecisionRequest, example: ExampleInfo | null): void {
  replaceDraft(requestToDraft(request), example);
}

/**
 * Loads an example into the editor. Its pictures are drawn first and travel with the request, so the text and
 * the images it refers to arrive together. Returns what to announce, which also says so when a picture
 * could not be drawn.
 */
export function loadScenario(scenario: Scenario): string {
  const { assets, problems } = generateFixtureAssetsSync(scenario.fixtures);
  const request: DecisionRequest =
    Object.keys(assets).length === 0
      ? scenario.request
      : { ...scenario.request, assets: { ...scenario.request.assets, ...assets } };
  loadRequest(request, {
    id: scenario.id,
    title: scenario.title,
    summary: scenario.summary,
    whatToNotice: scenario.whatToNotice,
  });
  const lead = `Loaded example: ${scenario.title}`;
  return problems.length === 0 ? lead : `${lead}. ${problems.join(' ')}`;
}

/** Takes back the change in `state.undo`: a replaced draft or a removed question. */
export function undoReplace(): void {
  const offer = state.undo;
  if (!offer) return;
  update({ ...offer.snapshot, undo: null });
}

export function dismissUndo(): void {
  if (state.undo) update({ undo: null });
}

// ---------------------------------------------------------------------------------------------------
// Examples from the scenario library

/** Loads the scenario list once, and again after a failure. Concurrent callers share one request. */
export function loadScenarioCatalog(client: LabClient): Promise<ScenarioCatalog> {
  if (state.scenarios.status === 'ready') return Promise.resolve(state.scenarios);
  if (catalogRequest) return catalogRequest;
  update({ scenarios: { status: 'loading' } });
  const request = client.scenarios().then((result): ScenarioCatalog => {
    const next: ScenarioCatalog = result.ok
      ? { status: 'ready', scenarios: result.value.scenarios, warnings: result.value.warnings }
      : { status: 'failed', error: result.error };
    if (catalogRequest === request) {
      catalogRequest = null;
      update({ scenarios: next });
    }
    return next;
  });
  catalogRequest = request;
  return request;
}

// ---------------------------------------------------------------------------------------------------
// Running

export interface RunMeta {
  /** Names the run in the history and in the server's recording log. */
  label: string;
  scenarioId?: string;
}

/**
 * Sends the request and records the outcome. A run is not cancelled when the tab is left: it finishes in
 * the background and its result is waiting when the user returns. Cancelled runs are not recorded.
 */
export async function runRequest(
  client: LabClient,
  request: DecisionRequest,
  meta: RunMeta,
): Promise<RunRecord | null> {
  if (state.running) return null;
  const own = new AbortController();
  controller = own;
  update({ running: true });
  const label = meta.label.slice(0, 200);
  const result = await client.decide(
    {
      ...request,
      meta: meta.scenarioId ? { label, scenarioId: meta.scenarioId.slice(0, 100) } : { label },
    },
    { signal: own.signal },
  );
  if (controller === own) controller = null;
  if (!result.ok && result.error.code === 'cancelled') {
    update({ running: false });
    return null;
  }
  const record: RunRecord = {
    id: makeId('r'),
    at: new Date().toISOString(),
    label,
    request,
    outcome: result.ok ? { ok: true, response: result.value } : { ok: false, error: result.error },
  };
  update({ running: false, history: recordRun(state.history, record), shownRunId: record.id });
  return record;
}

export function cancelRun(): void {
  controller?.abort();
}

export function showRun(runId: string): void {
  update({ shownRunId: runId, resultTab: 'answer' });
}

/** Puts the request of a past run back in the editor, with that run's answer beside it. */
export function restoreRun(record: RunRecord): void {
  replaceDraft(requestToDraft(record.request), null, record.id);
}

export function clearHistory(): void {
  update({ history: [], shownRunId: null });
}
