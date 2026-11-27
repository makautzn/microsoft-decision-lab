import { beforeEach, describe, expect, it } from 'vitest';
import {
  DatasetManifestSchema,
  RUN_ID_PATTERN,
  canonicalRequestJson,
  defaultRunConfig,
  labError,
  planRows,
  type DatasetListResponse,
  type DatasetRecord,
  type DatasetResponse,
  type DecideBody,
  type DecideSuccess,
  type EvalTask,
  type Price,
  type Question,
  type Scenario,
  type ScenarioListResponse,
} from '../../shared/index';
import { fail, succeed, type LabClient, type Result } from '../../web/src/api/client';
import {
  addQuestionOfType,
  addTarget,
  cancelRun,
  changeTargetColumn,
  changeTargetQuestion,
  duplicateQuestionById,
  editDraft,
  getEvalState,
  loadCatalog,
  loadUpload,
  matchAutomatically,
  openDataset,
  openScenario,
  removeQuestionById,
  removeTarget,
  resetEvalStore,
  selectEditorDraft,
  selectEstimate,
  selectExpanded,
  selectInputColumns,
  selectQuestionIssues,
  selectQuestions,
  selectReadiness,
  selectRunning,
  selectSettings,
  selectStateIssues,
  selectStatePreview,
  selectTask,
  selectTaskIssues,
  setAllQuestionsOpen,
  setMapping,
  setQuestionOpen,
  setRunLabel,
  setSetting,
  setStateModeTo,
  setStateTemplate,
  startRun,
  subscribeEvalStore,
  toggleStateField,
  updateTarget,
  type StartRunOptions,
} from '../../web/src/eval/evalStore';
import { parseUpload } from '../../web/src/eval/ingest';
import { getRunStore, resetRunStore } from '../../web/src/eval/runStore';
import { updateQuestion } from '../../web/src/questions/draft';

const BASE_TIME = Date.UTC(2026, 0, 15, 9, 15, 0);

const rawManifest = {
  id: 'orders-lab',
  title: 'Orders lab',
  description: 'Twelve orders to try the Evaluate store on.',
  track: 'fraud',
  kind: 'synthetic',
  recordCount: 12,
  generatedBy: 'tests',
  fields: [
    { name: 'order_id', role: 'id', type: 'string', description: 'The order.' },
    { name: 'city', role: 'state', type: 'string', description: 'Where the order goes.' },
    {
      name: 'declared_value_usd',
      role: 'state',
      type: 'number',
      description: 'What the shipper declared.',
    },
    {
      name: 'is_fraud',
      role: 'label',
      type: 'boolean',
      description: 'Whether the order was fraudulent.',
    },
    { name: 'fraud_type', role: 'label', type: 'string', description: 'The kind of fraud.' },
    { name: 'segment', role: 'slice', type: 'string', description: 'The customer segment.' },
    { name: 'legacy_score', role: 'baseline', type: 'number', description: 'The old rule score.' },
  ],
  idColumn: 'order_id',
  labelColumns: ['is_fraud', 'fraud_type'],
  sliceColumns: ['segment'],
  baselineColumn: 'legacy_score',
  card: {
    purpose: 'Tests.',
    composition: 'Twelve rows.',
    limitations: 'Not real.',
    intendedUse: 'Unit tests.',
    notIntendedFor: 'Anything else.',
    labelling: 'By formula.',
    privacy: 'No personal data.',
  },
};
const manifest = DatasetManifestSchema.parse(rawManifest);
const other = DatasetManifestSchema.parse({
  ...rawManifest,
  id: 'orders-two',
  title: 'Orders two',
});

/** Orders 1, 5 and 9 are fraud: two identity thefts and one double brokering. */
function makeRecords(): DatasetRecord[] {
  return Array.from({ length: 12 }, (_, index) => ({
    order_id: `o${index + 1}`,
    city: index % 2 === 0 ? 'Rotterdam' : 'Antwerp',
    declared_value_usd: 100 + index,
    is_fraud: index % 4 === 0,
    fraud_type: index === 4 ? 'double_brokering' : index % 4 === 0 ? 'identity_theft' : 'none',
    segment: index < 6 ? 'new' : 'repeat',
    legacy_score: index / 12,
  }));
}

const isFraudQuestion: Question = { type: 'noul', instructions: 'Is this order fraudulent?' };
const fraudTypeQuestion: Question = {
  type: 'choice',
  instructions: 'Which kind of fraud is it?',
  criteria: { identity_theft: null, double_brokering: null, none: null },
};

const task: EvalTask = {
  datasetId: 'orders-lab',
  stateMode: 'template',
  stateTemplate: 'Order to {{city}}, declared {{declared_value_usd}} USD',
  stateFields: [],
  questions: { is_fraud: isFraudQuestion },
  targets: [{ kind: 'binary', question: 'is_fraud', labelColumn: 'is_fraud', positive: true }],
  sliceColumns: ['segment'],
  baselineColumn: 'legacy_score',
  idColumn: 'order_id',
};

const twoQuestionTask: EvalTask = {
  ...task,
  questions: { is_fraud: isFraudQuestion, fraud_type: fraudTypeQuestion },
  targets: [
    { kind: 'binary', question: 'is_fraud', labelColumn: 'is_fraud', positive: true },
    { kind: 'multiclass', question: 'fraud_type', labelColumn: 'fraud_type' },
  ],
};

function scenarioOf(id: string, title: string, evaluation?: EvalTask): Scenario {
  return {
    id,
    title,
    summary: 'A scenario for the store tests.',
    track: 'fraud',
    pattern: 'triage-at-scale',
    tags: [],
    whatToNotice: [],
    request: { state: 'Order to Rotterdam', questions: { is_fraud: isFraudQuestion } },
    fixtures: [],
    evaluation,
  };
}

/** An example whose JSON state wrongly lists a label and a slice column. */
const leakyTask: EvalTask = {
  ...task,
  stateMode: 'json',
  stateTemplate: '',
  stateFields: ['city', 'is_fraud', 'segment'],
};

const scenarios = [
  scenarioOf('f-test', 'Test scenario', task),
  scenarioOf('f-two', 'Two questions', twoQuestionTask),
  scenarioOf('f-leaky', 'Leaky', leakyTask),
  scenarioOf('f-bare', 'Bare'),
];

function present<T>(value: T | null | undefined, what = 'the value'): T {
  if (value === null || value === undefined) throw new Error(`Expected ${what} to be there.`);
  return value;
}

function deferred(): { promise: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function answer(): DecideSuccess {
  return {
    ok: true,
    result: {
      model: 'test-model',
      answers: { is_fraud: { type: 'noul', probability: 0.7 } },
      usage: { inputTokens: 100, outputTokens: 4, totalTokens: 104 },
    },
    raw: {},
    timing: { upstreamMs: 80, totalMs: 95, attempts: 1 },
    model: { deployment: 'test', responseModel: null },
    warnings: [],
    source: 'live',
  };
}

function datasetResponse(id: string): Result<DatasetResponse> {
  if (id === manifest.id) return succeed({ manifest, records: makeRecords() });
  if (id === other.id) return succeed({ manifest: other, records: makeRecords() });
  return fail(labError('not_found', `There is no dataset called "${id}".`));
}

type Later<T> = Result<T> | Promise<Result<T>>;

interface LabOverrides {
  datasets?: () => Later<DatasetListResponse>;
  dataset?: (id: string) => Later<DatasetResponse>;
  scenarios?: () => Later<ScenarioListResponse>;
  /** `call` counts from 1 in the order the requests were made. */
  decide?: (call: number, body: DecideBody) => Later<DecideSuccess>;
}

type FakeClient = Pick<LabClient, 'datasets' | 'dataset' | 'scenarios' | 'decide'>;

function fakeLab(overrides: LabOverrides = {}): {
  client: FakeClient;
  calls: { datasets: number; dataset: string[]; scenarios: number; decide: DecideBody[] };
} {
  const calls = { datasets: 0, dataset: [] as string[], scenarios: 0, decide: [] as DecideBody[] };
  const client = {
    datasets: async () => {
      calls.datasets += 1;
      return (
        overrides.datasets ??
        (() => succeed<DatasetListResponse>({ datasets: [manifest, other], warnings: [] }))
      )();
    },
    dataset: async (id: string) => {
      calls.dataset.push(id);
      return (overrides.dataset ?? datasetResponse)(id);
    },
    scenarios: async () => {
      calls.scenarios += 1;
      return (
        overrides.scenarios ?? (() => succeed<ScenarioListResponse>({ scenarios, warnings: [] }))
      )();
    },
    decide: async (body: DecideBody) => {
      calls.decide.push(body);
      return (overrides.decide ?? (() => succeed(answer())))(calls.decide.length, body);
    },
  } as unknown as FakeClient;
  return { client, calls };
}

type Lab = ReturnType<typeof fakeLab>;

const codesOf = (issues: readonly { code: string }[]): string[] =>
  issues.map((issue) => issue.code);

const idOfQuestion = (name: string): string =>
  present(
    getEvalState().draft.questions.find((question) => question.name === name)?.id,
    `question ${name}`,
  );

const readiness = (price: Price | null = null): { ready: boolean; reasons: string[] } =>
  selectReadiness(getEvalState(), price, 4);

const runOptions = (lab: Lab, extra: Partial<StartRunOptions> = {}): StartRunOptions => ({
  client: lab.client,
  mode: 'live',
  price: null,
  maxConcurrency: 4,
  now: () => BASE_TIME,
  ...extra,
});

beforeEach(() => {
  resetEvalStore();
  resetRunStore();
});

describe('the dataset list', () => {
  it('is fetched once, and callers at the same time share one request', async () => {
    const lab = fakeLab();
    const first = loadCatalog(lab.client);
    expect(getEvalState().catalog.status).toBe('loading');
    await Promise.all([first, loadCatalog(lab.client)]);
    await loadCatalog(lab.client);

    expect(lab.calls.datasets).toBe(1);
    const { catalog } = getEvalState();
    expect(catalog.status).toBe('ready');
    if (catalog.status === 'ready')
      expect(catalog.catalog.datasets.map((entry) => entry.id)).toEqual([
        'orders-lab',
        'orders-two',
      ]);
  });

  it('keeps a failure to show, and asks again on the next try', async () => {
    let attempt = 0;
    const lab = fakeLab({
      datasets: () => {
        attempt += 1;
        return attempt === 1
          ? fail(labError('network', 'The lab server did not answer.'))
          : succeed({ datasets: [manifest], warnings: [] });
      },
    });
    await loadCatalog(lab.client);
    expect(getEvalState().catalog).toMatchObject({ status: 'failed', error: { code: 'network' } });

    await loadCatalog(lab.client);
    expect(lab.calls.datasets).toBe(2);
    expect(getEvalState().catalog.status).toBe('ready');
  });
});

describe('opening a dataset', () => {
  it('starts the form from the dataset: its state columns, slices, baseline and default settings', async () => {
    const lab = fakeLab();
    const opening = openDataset(lab.client, 'orders-lab');
    expect(getEvalState().loading).toEqual({ kind: 'dataset', id: 'orders-lab' });
    expect(await opening).toEqual({ ok: true });

    const state = getEvalState();
    expect(state.loading).toBeNull();
    expect(state.dataset).toMatchObject({ source: 'builtin' });
    expect(state.dataset?.records).toHaveLength(12);
    expect(state.stateMode).toBe('template');
    expect(state.stateFields).toEqual(['city', 'declared_value_usd']);
    expect(state.stateTemplate).toBe('City: {{city}}\nDeclared value usd: {{declared_value_usd}}');
    expect(state.sliceColumns).toEqual(['segment']);
    expect(state.baselineColumn).toBe('legacy_score');
    expect(state.targets).toEqual([]);
    expect(state.settings).toEqual({
      sampleSize: '',
      seed: '1',
      concurrency: '4',
      requestsPerMinute: '',
      budgetUsd: '',
    });
    expect(selectStatePreview(state)).toEqual({
      recordId: 'o1',
      text: 'City: Rotterdam\nDeclared value usd: 100',
      isJson: false,
      missing: [],
    });
    // The question editors check the questions against this state.
    expect(state.draft.stateText).toBe('City: Rotterdam\nDeclared value usd: 100');
  });

  it('keeps the questions you wrote when another dataset is chosen, and starts the rest over', async () => {
    const lab = fakeLab();
    await openDataset(lab.client, 'orders-lab');
    const id = addQuestionOfType('noul');
    expect(addTarget('binary')).toBe(true);
    setSetting('seed', '7');
    setRunLabel('Mine');
    const before = getEvalState();

    expect(await openDataset(lab.client, 'orders-two')).toEqual({ ok: true });
    const after = getEvalState();
    expect(after.dataset?.manifest.id).toBe('orders-two');
    expect(after.draft.questions).toBe(before.draft.questions);
    expect(after.expanded).toBe(before.expanded);
    expect(after.anchors).toBe(before.anchors);
    expect(after.expanded[id]).toBe(true);
    expect(after.targets).toEqual([]);
    expect(after.settings.seed).toBe('1');
    expect(after.runLabel).toBe('');
  });

  it('clears the questions too when asked for a fresh start', async () => {
    const lab = fakeLab();
    await openDataset(lab.client, 'orders-lab');
    addQuestionOfType('noul');

    await openDataset(lab.client, 'orders-two', { fresh: true });
    expect(getEvalState().draft.questions).toEqual([]);
    expect(getEvalState().expanded).toEqual({});
    expect(selectQuestions(getEvalState())).toEqual({});
  });

  it('reports a dataset that cannot be loaded and leaves the form as it was', async () => {
    const lab = fakeLab();
    await openDataset(lab.client, 'orders-lab');

    const missing = await openDataset(lab.client, 'no-such-dataset');
    expect(missing).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(getEvalState().loading).toBeNull();
    expect(getEvalState().dataset?.manifest.id).toBe('orders-lab');
  });

  it('refuses a dataset with no records, because there is nothing to evaluate', async () => {
    const lab = fakeLab({ dataset: () => succeed({ manifest, records: [] }) });
    const result = await openDataset(lab.client, 'orders-lab');
    expect(result).toMatchObject({ ok: false, error: { code: 'not_found' } });
    if (!result.ok) expect(result.error.message).toMatch(/has no records to evaluate/);
    expect(getEvalState().dataset).toBeNull();
  });

  it('applies only the latest of two requests', async () => {
    const gate = deferred();
    const lab = fakeLab({
      dataset: async (id) => {
        if (id === 'orders-lab') await gate.promise;
        return datasetResponse(id);
      },
    });
    const slow = openDataset(lab.client, 'orders-lab');
    const quick = await openDataset(lab.client, 'orders-two');
    gate.release();
    const late = await slow;

    expect(quick).toEqual({ ok: true });
    expect(late).toMatchObject({ ok: false, error: { code: 'cancelled' } });
    expect(getEvalState().dataset?.manifest.id).toBe('orders-two');
    expect(getEvalState().loading).toBeNull();
  });
});

describe('opening an example', () => {
  it('fills the whole form from its evaluation, and keeps its questions exactly as written', async () => {
    const lab = fakeLab();
    expect(await openScenario(lab.client, 'f-test')).toEqual({ ok: true });

    const state = getEvalState();
    expect(lab.calls.dataset).toEqual(['orders-lab']);
    expect(state.loadedScenario).toEqual({ id: 'f-test', title: 'Test scenario' });
    expect(state.dataset?.manifest.id).toBe('orders-lab');
    expect(state.stateTemplate).toBe(task.stateTemplate);
    expect(state.targets).toEqual(task.targets);
    expect(state.sliceColumns).toEqual(['segment']);
    expect(state.baselineColumn).toBe('legacy_score');
    expect(state.draft.questions.map((question) => question.name)).toEqual(['is_fraud']);
    expect(state.draft.stateText).toBe('Order to Rotterdam, declared 100 USD');
    expect(selectTask(state)).toEqual(task);
    expect(selectQuestions(state)).toBe(task.questions);
    expect(readiness()).toEqual({ ready: true, reasons: [] });
  });

  it('sends what the questions say once you edit them', async () => {
    await openScenario(fakeLab().client, 'f-test');
    const id = idOfQuestion('is_fraud');
    editDraft((draft) =>
      updateQuestion(draft, id, { instructions: 'Is this order a fraud attempt?' }),
    );

    expect(selectQuestions(getEvalState())).toEqual({
      is_fraud: { type: 'noul', instructions: 'Is this order a fraud attempt?' },
    });
    expect(selectTask(getEvalState())?.questions).toEqual(selectQuestions(getEvalState()));
  });

  it('says so when there is no such example', async () => {
    const lab = fakeLab();
    const result = await openScenario(lab.client, 'f99');
    expect(result).toMatchObject({ ok: false, error: { code: 'not_found' } });
    if (!result.ok) {
      expect(result.error.message).toContain('f99');
      expect(result.error.hint).toMatch(/Examples/);
    }
    expect(getEvalState().loading).toBeNull();
    expect(getEvalState().dataset).toBeNull();
  });

  it('says so when the example has no evaluation', async () => {
    const result = await openScenario(fakeLab().client, 'f-bare');
    expect(result).toMatchObject({ ok: false, error: { code: 'not_found' } });
    if (!result.ok) expect(result.error.message).toContain('Bare');
    expect(getEvalState().loadedScenario).toBeNull();
  });

  it('leaves the form alone when its dataset cannot be loaded', async () => {
    const lab = fakeLab({
      dataset: () => fail(labError('network', 'The lab server did not answer.')),
    });
    expect(await openScenario(lab.client, 'f-test')).toMatchObject({
      ok: false,
      error: { code: 'network' },
    });
    expect(getEvalState().loading).toBeNull();
    expect(getEvalState().loadedScenario).toBeNull();
    expect(getEvalState().dataset).toBeNull();
  });

  it('reports a failure to list the examples', async () => {
    const lab = fakeLab({
      scenarios: () => fail(labError('lab_session_invalid', 'The session ended.')),
    });
    expect(await openScenario(lab.client, 'f-test')).toMatchObject({
      ok: false,
      error: { code: 'lab_session_invalid' },
    });
    expect(lab.calls.dataset).toEqual([]);
  });
});

describe('the questions', () => {
  it('moves a target along with its question when the question is renamed', async () => {
    await openScenario(fakeLab().client, 'f-test');
    const id = idOfQuestion('is_fraud');

    editDraft((draft) => updateQuestion(draft, id, { name: 'fraud' }));
    expect(getEvalState().targets[0]).toMatchObject({
      kind: 'binary',
      question: 'fraud',
      labelColumn: 'is_fraud',
    });
    expect(getEvalState().anchors[id]).toBe('fraud');
    expect(codesOf(selectTaskIssues(getEvalState()))).not.toContain('eval.target.question_missing');
    expect(Object.keys(selectQuestions(getEvalState()))).toEqual(['fraud']);
  });

  it('keeps the target while the name is blank, and reports the question as missing until it is back', async () => {
    await openScenario(fakeLab().client, 'f-test');
    const id = idOfQuestion('is_fraud');

    editDraft((draft) => updateQuestion(draft, id, { name: '' }));
    expect(getEvalState().targets[0]).toMatchObject({ question: 'is_fraud' });
    expect(selectQuestions(getEvalState())).toEqual({});
    expect(codesOf(selectTaskIssues(getEvalState()))).toContain('eval.target.question_missing');
    expect(readiness().ready).toBe(false);

    editDraft((draft) => updateQuestion(draft, id, { name: 'is_fraud' }));
    expect(codesOf(selectTaskIssues(getEvalState()))).not.toContain('eval.target.question_missing');
    expect(readiness().ready).toBe(true);
  });

  it('lets two questions swap names in one edit, and the targets follow their questions', async () => {
    await openScenario(fakeLab().client, 'f-two');
    const first = idOfQuestion('is_fraud');
    const second = idOfQuestion('fraud_type');

    editDraft((draft) => ({
      ...draft,
      questions: draft.questions.map((question) => {
        if (question.id === first) return { ...question, name: 'fraud_type' };
        if (question.id === second) return { ...question, name: 'is_fraud' };
        return question;
      }),
    }));

    expect(getEvalState().targets[0]).toMatchObject({ kind: 'binary', question: 'fraud_type' });
    expect(getEvalState().targets[1]).toMatchObject({ kind: 'multiclass', question: 'is_fraud' });
    expect(codesOf(selectTaskIssues(getEvalState()))).not.toContain('eval.target.question_missing');
    expect(codesOf(selectTaskIssues(getEvalState()))).not.toContain('eval.target.question_type');
  });

  it('opens a new question, copies one under a new name, and removes one', async () => {
    await openScenario(fakeLab().client, 'f-test');

    const added = addQuestionOfType('score');
    expect(selectExpanded(getEvalState())[added]).toBe(true);
    expect(getEvalState().draft.questions).toHaveLength(2);

    const copy = present(duplicateQuestionById(idOfQuestion('is_fraud')), 'the copy');
    expect(getEvalState().draft.questions.map((question) => question.name)).toContain(
      'is_fraud_copy',
    );
    expect(getEvalState().expanded[copy]).toBe(true);

    removeQuestionById(added);
    expect(getEvalState().draft.questions.map((question) => question.id)).not.toContain(added);
    expect(getEvalState().draft.questions).toHaveLength(2);
  });

  it('changes nothing for a question that does not exist', async () => {
    await openScenario(fakeLab().client, 'f-test');
    const before = getEvalState();
    expect(duplicateQuestionById('no-such-id')).toBeNull();
    removeQuestionById('no-such-id');
    expect(getEvalState()).toBe(before);
  });

  it('opens and closes questions one at a time or all together', async () => {
    await openScenario(fakeLab().client, 'f-two');
    const first = idOfQuestion('is_fraud');
    const second = idOfQuestion('fraud_type');

    setAllQuestionsOpen(true);
    expect(selectExpanded(getEvalState())).toEqual({ [first]: true, [second]: true });
    setQuestionOpen(first, false);
    expect(selectExpanded(getEvalState())).toEqual({ [first]: false, [second]: true });
    setAllQuestionsOpen(false);
    expect(selectExpanded(getEvalState())).toEqual({ [first]: false, [second]: false });
  });

  it('keeps the editors and their issues steady while only the state changes', async () => {
    await openScenario(fakeLab().client, 'f-test');
    const id = addQuestionOfType('noul');
    editDraft((draft) => updateQuestion(draft, id, { instructions: '' }));
    const issues = selectQuestionIssues(getEvalState());
    expect(issues.length).toBeGreaterThan(0);
    const editors = selectEditorDraft(getEvalState());
    const before = getEvalState().draft;

    setStateTemplate('Order to {{city}}');
    expect(getEvalState().draft).not.toBe(before);
    expect(getEvalState().draft.questions).toBe(before.questions);
    expect(selectEditorDraft(getEvalState())).toBe(editors);
    expect(selectQuestionIssues(getEvalState())).toBe(issues);
  });
});

describe('what the model sees', () => {
  it('previews record 1 as the template renders it, and writes it into the question checks', async () => {
    await openDataset(fakeLab().client, 'orders-lab');
    setStateTemplate('Order to {{city}} for {{declared_value_usd}} USD');

    expect(selectStatePreview(getEvalState())).toMatchObject({
      recordId: 'o1',
      text: 'Order to Rotterdam for 100 USD',
      isJson: false,
      missing: [],
    });
    expect(getEvalState().draft.stateText).toBe('Order to Rotterdam for 100 USD');
    expect(getEvalState().draft.stateMode).toBe('text');
  });

  it('reports a placeholder that names no column, in the preview and as a problem with the task', async () => {
    await openScenario(fakeLab().client, 'f-test');
    setStateTemplate('Order to {{city}} by {{carrier}}');

    expect(selectStatePreview(getEvalState())?.missing).toEqual(['carrier']);
    const problem = selectTaskIssues(getEvalState()).find(
      (issue) => issue.code === 'eval.column.missing',
    );
    expect(problem).toMatchObject({ severity: 'error', path: 'stateTemplate' });
    expect(readiness().ready).toBe(false);
  });

  it('ignores a template that did not change', async () => {
    await openDataset(fakeLab().client, 'orders-lab');
    let changes = 0;
    const stop = subscribeEvalStore(() => {
      changes += 1;
    });
    setStateTemplate(getEvalState().stateTemplate);
    stop();
    expect(changes).toBe(0);
  });

  it('switches to the JSON of the chosen fields and back to the template', async () => {
    await openDataset(fakeLab().client, 'orders-lab');
    const template = getEvalState().stateTemplate;

    setStateModeTo('json');
    const json = getEvalState();
    expect(json.stateMode).toBe('json');
    expect(selectStatePreview(json)).toMatchObject({ isJson: true });
    expect(JSON.parse(present(selectStatePreview(json)).text)).toEqual({
      city: 'Rotterdam',
      declared_value_usd: 100,
    });
    expect(json.draft.stateMode).toBe('json');
    expect(JSON.parse(json.draft.stateJson)).toEqual({
      city: 'Rotterdam',
      declared_value_usd: 100,
    });

    setStateModeTo('template');
    const text = getEvalState();
    expect(text.stateTemplate).toBe(template);
    expect(text.draft.stateMode).toBe('text');
    expect(text.draft.stateText).toBe(present(selectStatePreview(text)).text);
  });

  it('adds and removes fields in the order of the dataset', async () => {
    await openDataset(fakeLab().client, 'orders-lab');
    setStateModeTo('json');

    toggleStateField('order_id');
    expect(getEvalState().stateFields).toEqual(['city', 'declared_value_usd', 'order_id']);
    toggleStateField('city');
    expect(getEvalState().stateFields).toEqual(['declared_value_usd', 'order_id']);
    toggleStateField('city');
    expect(getEvalState().stateFields).toEqual(['city', 'declared_value_usd', 'order_id']);
    expect(Object.keys(JSON.parse(present(selectStatePreview(getEvalState())).text))).toEqual([
      'city',
      'declared_value_usd',
      'order_id',
    ]);
  });

  it('blocks a label or a slice column used as an input, and lets you take it out', async () => {
    await openScenario(fakeLab().client, 'f-leaky');
    expect(getEvalState().stateFields).toEqual(['city', 'is_fraud', 'segment']);
    expect(selectInputColumns(getEvalState())).toEqual(
      expect.arrayContaining(['is_fraud', 'segment']),
    );
    expect(codesOf(selectTaskIssues(getEvalState()))).toEqual(
      expect.arrayContaining(['eval.state.label_leak', 'eval.state.slice_input']),
    );
    expect(readiness().ready).toBe(false);

    toggleStateField('is_fraud');
    toggleStateField('segment');
    expect(getEvalState().stateFields).toEqual(['city']);
    expect(readiness()).toEqual({ ready: true, reasons: [] });
    expect(selectInputColumns(getEvalState())).not.toContain('is_fraud');
  });

  it('does not offer a label, slice or baseline column as an input to add', async () => {
    await openDataset(fakeLab().client, 'orders-lab');
    setStateModeTo('json');
    const before = getEvalState();

    for (const name of ['is_fraud', 'fraud_type', 'segment', 'legacy_score'])
      toggleStateField(name);
    expect(getEvalState()).toBe(before);
    expect(selectInputColumns(before)).toEqual(['city', 'declared_value_usd', 'order_id']);
  });

  it('shows a state with nothing in it as a state problem, not as a problem with a question', async () => {
    await openScenario(fakeLab().client, 'f-test');
    setStateModeTo('json');
    toggleStateField('city');
    toggleStateField('declared_value_usd');

    expect(codesOf(selectStateIssues(getEvalState()))).toContain('state.empty');
    expect(codesOf(selectQuestionIssues(getEvalState()))).not.toContain('state.empty');
    expect(codesOf(selectTaskIssues(getEvalState()))).toContain('eval.state.fields_empty');
    expect(readiness().ready).toBe(false);
  });

  it('has no state to check before a dataset is chosen', () => {
    expect(selectStatePreview(getEvalState())).toBeNull();
    expect(selectStateIssues(getEvalState())).toEqual([]);
    expect(selectTask(getEvalState())).toBeNull();
  });
});

describe('the targets', () => {
  it('matches questions to label columns by name', async () => {
    await openDataset(fakeLab().client, 'orders-lab');
    const yesNo = addQuestionOfType('noul');
    const category = addQuestionOfType('choice');
    editDraft((draft) =>
      updateQuestion(
        updateQuestion(updateQuestion(draft, yesNo, { name: 'is_fraud' }), yesNo, {
          instructions: 'Is this order fraudulent?',
        }),
        category,
        {
          name: 'fraud_type',
        },
      ),
    );

    expect(matchAutomatically()).toBe(2);
    expect(getEvalState().targets[0]).toMatchObject({
      kind: 'binary',
      question: 'is_fraud',
      labelColumn: 'is_fraud',
      positive: true,
    });
    expect(getEvalState().targets[1]).toMatchObject({
      kind: 'multiclass',
      question: 'fraud_type',
      labelColumn: 'fraud_type',
    });
  });

  it('finds nothing without questions, and then leaves the targets as they are', async () => {
    await openScenario(fakeLab().client, 'f-test');
    removeQuestionById(idOfQuestion('is_fraud'));
    const targets = getEvalState().targets;

    expect(matchAutomatically()).toBe(0);
    expect(getEvalState().targets).toBe(targets);
    // The target now points at a question that is gone, and the task says so.
    expect(codesOf(selectTaskIssues(getEvalState()))).toContain('eval.target.question_missing');
  });

  it('adds a target for a question and a label column, and says no when no question can serve the kind', async () => {
    expect(addTarget('binary')).toBe(false);

    await openDataset(fakeLab().client, 'orders-lab');
    addQuestionOfType('noul');
    expect(addTarget('multiclass')).toBe(false);
    expect(addTarget('binary')).toBe(true);
    expect(getEvalState().targets).toHaveLength(1);
    expect(getEvalState().targets[0]).toMatchObject({
      kind: 'binary',
      question: 'check',
      labelColumn: 'is_fraud',
      positive: true,
    });
  });

  it('points a target at another question or label column, and replaces or removes it', async () => {
    await openScenario(fakeLab().client, 'f-two');

    changeTargetColumn(0, 'fraud_type');
    expect(getEvalState().targets[0]).toMatchObject({
      kind: 'binary',
      question: 'is_fraud',
      labelColumn: 'fraud_type',
    });
    // A column of words has no `true`; the target takes one of its values as the positive.
    expect(getEvalState().targets[0]).not.toMatchObject({ positive: true });

    changeTargetQuestion(1, 'fraud_type');
    expect(getEvalState().targets[1]).toMatchObject({ kind: 'multiclass', question: 'fraud_type' });

    const replacement = {
      kind: 'ordinal',
      question: 'fraud_type',
      labelColumn: 'fraud_type',
    } as const;
    updateTarget(1, replacement);
    expect(getEvalState().targets[1]).toBe(replacement);

    removeTarget(0);
    expect(getEvalState().targets).toEqual([replacement]);
    removeTarget(5);
    expect(getEvalState().targets).toEqual([replacement]);
  });
});

describe('what is needed before a run', () => {
  it('says what to do first, one step at a time', async () => {
    expect(readiness()).toEqual({ ready: false, reasons: ['Choose a dataset first.'] });

    await openDataset(fakeLab().client, 'orders-lab');
    const reasons = readiness().reasons;
    expect(reasons).toEqual(['Add at least one question.']);

    const id = addQuestionOfType('noul');
    expect(readiness().reasons[0]).toMatch(/problem/);
    editDraft((draft) =>
      updateQuestion(updateQuestion(draft, id, { name: 'is_fraud' }), id, {
        instructions: 'Is this order fraudulent?',
      }),
    );
    expect(readiness().reasons).toHaveLength(1);
    expect(readiness().reasons[0]).toMatch(/target/);

    expect(matchAutomatically()).toBe(1);
    expect(readiness()).toEqual({ ready: true, reasons: [] });
  });

  it('waits while another dataset is loading, because it is about to replace the form', async () => {
    const gate = deferred();
    const lab = fakeLab({
      dataset: async (id) => {
        if (id === 'orders-two') await gate.promise;
        return datasetResponse(id);
      },
    });
    await openScenario(lab.client, 'f-test');
    expect(readiness().ready).toBe(true);

    const opening = openDataset(lab.client, 'orders-two');
    expect(readiness()).toEqual({
      ready: false,
      reasons: ['Wait for the dataset to finish loading.'],
    });

    gate.release();
    await opening;
    expect(readiness().reasons).not.toContain('Wait for the dataset to finish loading.');
  });

  it('puts a problem with the uploaded file first', async () => {
    const lab = fakeLab();
    await openDataset(lab.client, 'orders-lab');
    loadUpload(uploaded());
    setMapping({ ...present(getEvalState().upload).mapping, idColumn: 'city' });

    const problem = present(
      getEvalState().upload?.issues.find((issue) => issue.severity === 'error'),
    );
    expect(problem.code).toBe('upload.id.duplicate');
    expect(readiness().reasons[0]).toBe(problem.message);
  });

  it('reads the settings the way the run will, and refuses the ones that make no sense', async () => {
    await openScenario(fakeLab().client, 'f-test');
    setSetting('concurrency', '16');

    const capped = selectSettings(getEvalState(), 8);
    expect(capped.config.concurrency).toBe(8);
    expect(capped.notes.concurrency).toMatch(/8/);
    expect(selectSettings(getEvalState(), 8)).toBe(capped);

    setSetting('seed', 'abc');
    expect(selectSettings(getEvalState(), 8).issues.seed).toBeTruthy();
    expect(selectReadiness(getEvalState(), null, 8).ready).toBe(false);

    setSetting('seed', '3');
    setSetting('budgetUsd', '0');
    expect(selectSettings(getEvalState(), 8).issues.budgetUsd).toBeTruthy();
  });

  it('estimates the rows, the tokens and the cost', async () => {
    expect(selectEstimate(getEvalState(), null, 4)).toBeNull();

    await openScenario(fakeLab().client, 'f-test');
    const free = present(selectEstimate(getEvalState(), null, 4));
    expect(free).toMatchObject({ rows: 12, requests: 12, estimatedUsd: null });
    expect(free.estimatedInputTokens).toBeGreaterThan(0);

    const price: Price = { inputPerMillionUsd: 3, outputPerMillionUsd: 15 };
    const priced = present(selectEstimate(getEvalState(), price, 4));
    expect(priced.estimatedUsd).toBeGreaterThan(0);
    expect(selectEstimate(getEvalState(), { ...price }, 4)).toBe(priced);

    setSetting('sampleSize', '5');
    expect(present(selectEstimate(getEvalState(), null, 4)).rows).toBe(5);
  });
});

describe('running', () => {
  it('will not start before the form is ready, and says why', async () => {
    const lab = fakeLab();
    expect(await startRun(runOptions(lab))).toEqual({
      started: false,
      reason: 'Choose a dataset first.',
    });

    await openDataset(lab.client, 'orders-lab');
    expect(await startRun(runOptions(lab))).toEqual({
      started: false,
      reason: 'Add at least one question.',
    });
    expect(lab.calls.decide).toEqual([]);
  });

  it('sends the requests its plan makes with the default settings, and saves a run', async () => {
    const lab = fakeLab();
    await openScenario(lab.client, 'f-test');

    const result = await startRun(runOptions(lab));
    expect(result).toMatchObject({ started: true, saved: true });

    const planned = planRows(task, makeRecords(), defaultRunConfig(12)).map((row) =>
      canonicalRequestJson(present(row.request, 'a request')),
    );
    expect(lab.calls.decide.map((body) => canonicalRequestJson(body)).sort()).toEqual(
      [...planned].sort(),
    );
    expect(
      lab.calls.decide.every(
        (body) => body.meta?.label === 'Test scenario' && body.meta.scenarioId === 'f-test',
      ),
    ).toBe(true);

    const [run] = getRunStore().runs;
    expect(getRunStore().runs).toHaveLength(1);
    expect(getRunStore().selectedId).toBe(run?.id);
    expect(run?.id).toMatch(RUN_ID_PATTERN);
    expect(run?.rows).toHaveLength(12);
    expect(run?.task).toEqual(task);
    // Every record ran, so there is no sample size or seed to save.
    expect(run?.config).toEqual({
      concurrency: 4,
      requestsPerMinute: null,
      sampleSize: null,
      seed: null,
      wallMs: 0,
    });
    expect(getEvalState()).toMatchObject({
      activeRun: null,
      error: null,
      lastRun: {
        runId: run?.id,
        stopReason: null,
        label: 'Test scenario',
        counts: { total: 12, done: 12, answered: 12, failed: 0 },
      },
    });
  });

  it('runs a sample of the records, and saves the sample size and the seed that picked it', async () => {
    const lab = fakeLab();
    await openScenario(lab.client, 'f-test');
    setSetting('sampleSize', '5');
    setSetting('seed', '9');

    expect(await startRun(runOptions(lab))).toMatchObject({ started: true, saved: true });
    const planned = planRows(task, makeRecords(), { sampleSize: 5, seed: 9 });
    expect(planned).toHaveLength(5);
    expect(lab.calls.decide.map((body) => canonicalRequestJson(body)).sort()).toEqual(
      planned.map((row) => canonicalRequestJson(present(row.request, 'a request'))).sort(),
    );
    const run = present(getRunStore().runs[0]);
    expect(run.rows.map((row) => row.id)).toEqual(planned.map((row) => row.id));
    expect(run.config).toMatchObject({ sampleSize: 5, seed: 9 });
    expect(getEvalState().lastRun?.counts.total).toBe(5);
  });

  it('names the run after what you typed, else the example, else the dataset', async () => {
    const lab = fakeLab();
    await openScenario(lab.client, 'f-test');
    setRunLabel('  Before the new rules  ');
    await startRun(runOptions(lab));
    expect(getRunStore().runs[0]?.label).toBe('Before the new rules');

    setRunLabel('');
    await startRun(runOptions(lab));
    expect(getRunStore().runs[0]?.label).toBe('Test scenario');

    // Choosing the dataset again drops the example, but the question stays.
    await openDataset(lab.client, 'orders-lab');
    expect(matchAutomatically()).toBe(1);
    lab.calls.decide.length = 0;
    await startRun(runOptions(lab));
    expect(getRunStore().runs[0]?.label).toBe('Orders lab');
    expect(
      lab.calls.decide.every(
        (body) => body.meta?.label === 'Orders lab' && body.meta.scenarioId === undefined,
      ),
    ).toBe(true);
  });

  it('shows the plan while it runs and refuses a second run', async () => {
    const gate = deferred();
    const lab = fakeLab({
      decide: async () => {
        await gate.promise;
        return succeed(answer());
      },
    });
    await openScenario(lab.client, 'f-test');

    const running = startRun(runOptions(lab));
    expect(selectRunning(getEvalState())).toBe(true);
    expect(getEvalState().activeRun).toMatchObject({
      label: 'Test scenario',
      counts: { total: 12, done: 0 },
    });
    expect(await startRun(runOptions(lab))).toEqual({
      started: false,
      reason: 'A run is already in progress.',
    });

    gate.release();
    await running;
    expect(selectRunning(getEvalState())).toBe(false);
    expect(getRunStore().runs).toHaveLength(1);
  });

  it('does not let another dataset or example replace the form while it runs', async () => {
    const gate = deferred();
    const lab = fakeLab({
      decide: async () => {
        await gate.promise;
        return succeed(answer());
      },
    });
    await openScenario(lab.client, 'f-test');
    const running = startRun(runOptions(lab));
    const requests = { dataset: lab.calls.dataset.length, scenarios: lab.calls.scenarios };

    const dataset = await openDataset(lab.client, 'orders-two');
    const example = await openScenario(lab.client, 'f-test');
    expect(dataset).toMatchObject({ ok: false, error: { code: 'invalid_request' } });
    expect(example).toMatchObject({ ok: false, error: { code: 'invalid_request' } });
    expect(!dataset.ok && dataset.error.message).toBe(
      'The dataset was not opened because a run is in progress.',
    );
    expect(!example.ok && example.error.message).toBe(
      'The example was not opened because a run is in progress.',
    );
    expect({ dataset: lab.calls.dataset.length, scenarios: lab.calls.scenarios }).toEqual(requests);
    expect(getEvalState()).toMatchObject({ loading: null, loadedScenario: { id: 'f-test' } });

    gate.release();
    await running;
    expect(await openDataset(lab.client, 'orders-two')).toEqual({ ok: true });
  });

  it('passes progress to the page at a gentle pace', async () => {
    const lab = fakeLab();
    await openScenario(lab.client, 'f-test');

    const seen: number[] = [];
    const stop = subscribeEvalStore(() => {
      const active = getEvalState().activeRun;
      if (active) seen.push(active.counts.done);
    });
    let time = BASE_TIME;
    await startRun(runOptions(lab, { now: () => (time += 250) }));
    stop();
    expect(seen.length).toBeGreaterThan(2);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen[seen.length - 1]).toBe(12);

    resetRunStore();
    const sparse: number[] = [];
    const stopSparse = subscribeEvalStore(() => {
      const active = getEvalState().activeRun;
      if (active) sparse.push(active.counts.done);
    });
    await startRun(runOptions(lab, { now: () => BASE_TIME }));
    stopSparse();
    expect(sparse.length).toBeLessThanOrEqual(2);
    expect(getRunStore().runs).toHaveLength(1);
  });

  it('keeps a run in which some rows failed', async () => {
    const lab = fakeLab({
      decide: (call) =>
        call % 3 === 0 ? fail(labError('internal', 'Something broke.')) : succeed(answer()),
    });
    await openScenario(lab.client, 'f-test');

    expect(await startRun(runOptions(lab))).toMatchObject({ started: true, saved: true });
    expect(getEvalState().lastRun?.counts).toMatchObject({ answered: 8, failed: 4 });
    expect(
      getRunStore().runs[0]?.rows.filter((row) => row.error?.code === 'internal'),
    ).toHaveLength(4);
    expect(getEvalState().error).toBeNull();
  });

  it('does not keep a run in which nothing was answered, and shows the first error instead', async () => {
    const lab = fakeLab({
      decide: () => fail(labError('upstream_error', 'The model service is unavailable.')),
    });
    await openScenario(lab.client, 'f-test');

    expect(await startRun(runOptions(lab))).toMatchObject({ started: true, saved: false });
    expect(getRunStore().runs).toEqual([]);
    expect(getEvalState().error).toMatchObject({
      code: 'upstream_error',
      message: 'The model service is unavailable.',
    });
    expect(getEvalState().lastRun).toMatchObject({
      runId: null,
      counts: { answered: 0, failed: 12 },
    });
  });

  it('stops after five failures of a kind that means the connection is wrong', async () => {
    const lab = fakeLab({ decide: () => fail(labError('unauthorized', 'The key was refused.')) });
    await openScenario(lab.client, 'f-test');
    setSetting('concurrency', '1');

    const result = await startRun(runOptions(lab));
    expect(result).toMatchObject({ started: true, saved: false });
    expect(lab.calls.decide).toHaveLength(5);
    expect(getEvalState().lastRun).toMatchObject({ stopReason: 'fatal_errors', runId: null });
    expect(getEvalState().error).toMatchObject({ code: 'unauthorized' });
    expect(getRunStore().runs).toEqual([]);
  });

  it('stops starting rows once the spend reaches the budget, and keeps what it has', async () => {
    const lab = fakeLab();
    await openScenario(lab.client, 'f-test');
    setSetting('concurrency', '1');
    setSetting('budgetUsd', '150');
    // One answer uses 100 input tokens, which is $100 at this price.
    const price: Price = { inputPerMillionUsd: 1_000_000, outputPerMillionUsd: 0 };

    const result = await startRun(runOptions(lab, { price }));
    expect(result).toMatchObject({ started: true, saved: true });
    expect(lab.calls.decide).toHaveLength(2);
    const { lastRun } = getEvalState();
    expect(lastRun).toMatchObject({ stopReason: 'budget', budgetUsd: 150 });
    expect(lastRun?.counts.spentUsd).toBeCloseTo(200, 6);
    expect(lastRun?.notes).toMatch(/Stopped after 2 of 12 planned rows/);
    expect(getRunStore().runs[0]?.rows).toHaveLength(2);
  });

  it('keeps the rows that finished when the run is cancelled', async () => {
    const lab = fakeLab({
      decide: (call) => {
        if (call < 3) return succeed(answer());
        expect(getEvalState().activeRun?.cancelling).toBe(false);
        cancelRun();
        expect(getEvalState().activeRun?.cancelling).toBe(true);
        return fail(labError('cancelled', 'The request was cancelled.'));
      },
    });
    await openScenario(lab.client, 'f-test');
    setSetting('concurrency', '1');

    expect(await startRun(runOptions(lab))).toMatchObject({ started: true, saved: true });
    expect(getEvalState().lastRun).toMatchObject({
      stopReason: 'cancelled',
      counts: { answered: 2, failed: 0 },
    });
    expect(getRunStore().runs[0]?.rows.map((row) => row.id)).toEqual(['o1', 'o2']);
    expect(selectRunning(getEvalState())).toBe(false);
  });

  it('counts rows without a recording apart in the recorded mode, and keeps going', async () => {
    const lab = fakeLab({
      decide: (call) =>
        call % 2 === 0
          ? fail(labError('recording_miss', 'There is no recording for this request.'))
          : succeed(answer()),
    });
    await openScenario(lab.client, 'f-test');

    expect(await startRun(runOptions(lab, { mode: 'recorded' }))).toMatchObject({
      started: true,
      saved: true,
    });
    expect(getEvalState().lastRun?.counts).toMatchObject({
      answered: 6,
      failed: 6,
      recordingMisses: 6,
    });
    expect(getRunStore().runs[0]?.mode).toBe('recorded');
  });

  it('writes nothing when the store was reset during the run', async () => {
    const gate = deferred();
    const lab = fakeLab({
      decide: async () => {
        await gate.promise;
        return succeed(answer());
      },
    });
    await openScenario(lab.client, 'f-test');

    const running = startRun(runOptions(lab));
    await tick();
    resetEvalStore();
    gate.release();

    expect(await running).toMatchObject({ started: true, saved: false });
    expect(getRunStore().runs).toEqual([]);
    expect(getEvalState().activeRun).toBeNull();
    expect(getEvalState().lastRun).toBeNull();
    expect(getEvalState().dataset).toBeNull();
  });
});

const CSV = [
  'order_id,city,amount,is_fraud',
  'a1,Rotterdam,100,true',
  'a2,Antwerp,250,false',
  'a3,Ghent,80,false',
  'a4,Rotterdam,120,false',
  'a5,Antwerp,95,true',
  'a6,Ghent,60,false',
].join('\n');

function uploaded() {
  const result = parseUpload(CSV, 'orders.csv');
  if (!result.ok) throw new Error(`Expected the file to be read: ${result.message}`);
  return result.upload;
}

describe('an uploaded file', () => {
  it('becomes the dataset with the roles it suggests, and keeps the questions you wrote', async () => {
    const lab = fakeLab();
    await openDataset(lab.client, 'orders-lab');
    addQuestionOfType('noul');
    const questions = getEvalState().draft.questions;

    loadUpload(uploaded());
    const state = getEvalState();
    expect(state.dataset).toMatchObject({ source: 'upload' });
    expect(state.dataset?.manifest.id).toMatch(/^upload-/);
    expect(state.dataset?.records).toHaveLength(6);
    expect(state.upload?.mapping).toMatchObject({
      idColumn: 'order_id',
      labelColumns: ['is_fraud'],
    });
    expect(state.stateFields).toEqual(['city', 'amount']);
    expect(state.stateTemplate).toBe('City: {{city}}\nAmount: {{amount}}');
    expect(state.draft.questions).toBe(questions);
    expect(state.targets).toEqual([]);
    expect(selectStatePreview(state)).toMatchObject({
      recordId: 'a1',
      text: 'City: Rotterdam\nAmount: 100',
    });
  });

  it('moves a column out of the inputs when it is made a slice', async () => {
    loadUpload(uploaded());
    const mapping = present(getEvalState().upload).mapping;

    setMapping({ ...mapping, sliceColumns: ['city'] });
    const state = getEvalState();
    expect(state.sliceColumns).toEqual(['city']);
    expect(state.stateFields).toEqual(['amount']);
    expect(state.stateTemplate).toBe('Amount: {{amount}}');
    expect(selectStatePreview(state)?.text).toBe('Amount: 100');
  });

  it('is left alone by a column choice when the dataset is a built-in one', async () => {
    await openDataset(fakeLab().client, 'orders-lab');
    const before = getEvalState();
    setMapping({
      idColumn: 'order_id',
      labelColumns: ['is_fraud'],
      sliceColumns: [],
      baselineColumn: null,
    });
    expect(getEvalState()).toBe(before);
  });
});
