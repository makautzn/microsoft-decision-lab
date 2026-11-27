import { beforeEach, describe, expect, it } from 'vitest';
import {
  DatasetManifestSchema,
  labError,
  type DatasetRecord,
  type DatasetResponse,
  type EvalTask,
  type LabError,
  type Question,
  type Scenario,
  type ScenarioListResponse,
} from '../../shared/index';
import { fail, succeed, type LabClient, type Result } from '../../web/src/api/client';
import { applyEvalRoute, resetEvalRoute, type EvalRouteHost } from '../../web/src/eval/evalRoute';
import {
  getEvalState,
  openDataset,
  resetEvalStore,
  setRunLabel,
} from '../../web/src/eval/evalStore';
import { parseHash } from '../../web/src/nav';

const manifest = DatasetManifestSchema.parse({
  id: 'orders-lab',
  title: 'Orders lab',
  description: 'Six orders to try the route on.',
  track: 'fraud',
  kind: 'synthetic',
  recordCount: 6,
  generatedBy: 'tests',
  fields: [
    { name: 'order_id', role: 'id', type: 'string', description: 'The order.' },
    { name: 'city', role: 'state', type: 'string', description: 'Where the order goes.' },
    {
      name: 'is_fraud',
      role: 'label',
      type: 'boolean',
      description: 'Whether the order was fraudulent.',
    },
    { name: 'segment', role: 'slice', type: 'string', description: 'The customer segment.' },
  ],
  idColumn: 'order_id',
  labelColumns: ['is_fraud'],
  sliceColumns: ['segment'],
  card: {
    purpose: 'Tests.',
    composition: 'Six rows.',
    limitations: 'Not real.',
    intendedUse: 'Unit tests.',
    notIntendedFor: 'Anything else.',
    labelling: 'By formula.',
    privacy: 'No personal data.',
  },
});

const records: DatasetRecord[] = Array.from({ length: 6 }, (_, index) => ({
  order_id: `o${index + 1}`,
  city: index % 2 === 0 ? 'Rotterdam' : 'Antwerp',
  is_fraud: index % 3 === 0,
  segment: index < 3 ? 'new' : 'repeat',
}));

const isFraud: Question = { type: 'noul', instructions: 'Is this order fraudulent?' };

const task: EvalTask = {
  datasetId: 'orders-lab',
  stateMode: 'template',
  stateTemplate: 'Order to {{city}}',
  stateFields: [],
  questions: { is_fraud: isFraud },
  targets: [{ kind: 'binary', question: 'is_fraud', labelColumn: 'is_fraud', positive: true }],
  sliceColumns: ['segment'],
  idColumn: 'order_id',
};

function scenarioOf(id: string, title: string, evaluation?: EvalTask): Scenario {
  return {
    id,
    title,
    summary: 'A scenario for the route tests.',
    track: 'fraud',
    pattern: 'triage-at-scale',
    tags: [],
    whatToNotice: [],
    request: { state: 'Order to Rotterdam', questions: { is_fraud: isFraud } },
    fixtures: [],
    evaluation,
  };
}

const scenarios = [scenarioOf('f-test', 'Test scenario', task), scenarioOf('f-bare', 'Bare')];

function deferred(): { promise: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

type RouteClient = Pick<LabClient, 'scenarios' | 'dataset'>;

/** `gate` holds back the list of examples; `datasetError` makes every dataset request fail. */
function fakeLab(options: { gate?: Promise<void>; datasetError?: LabError } = {}): {
  client: RouteClient;
  calls: { scenarios: number; dataset: string[] };
} {
  const calls = { scenarios: 0, dataset: [] as string[] };
  const client = {
    scenarios: async (): Promise<Result<ScenarioListResponse>> => {
      calls.scenarios += 1;
      await options.gate;
      return succeed({ scenarios, warnings: [] });
    },
    dataset: async (id: string): Promise<Result<DatasetResponse>> => {
      calls.dataset.push(id);
      if (options.datasetError) return fail(options.datasetError);
      return id === manifest.id
        ? succeed({ manifest, records })
        : fail(labError('not_found', `There is no dataset called "${id}".`));
    },
  } as unknown as RouteClient;
  return { client, calls };
}

function fakeHost(client: RouteClient): {
  host: EvalRouteHost;
  announced: string[];
  notices: LabError[];
} {
  const announced: string[] = [];
  const notices: LabError[] = [];
  const host: EvalRouteHost = {
    client,
    announce: (message) => {
      announced.push(message);
    },
    setNotice: (error) => {
      notices.push(error);
    },
  };
  return { host, announced, notices };
}

beforeEach(() => {
  resetEvalStore();
  resetEvalRoute();
});

describe('a link to the Evaluate tab', () => {
  it('fills the whole form from the evaluation of the example it names', async () => {
    const lab = fakeLab();
    const page = fakeHost(lab.client);
    await applyEvalRoute(parseHash('#/evaluate?scenario=f-test'), page.host);

    const state = getEvalState();
    expect(state.loadedScenario).toEqual({ id: 'f-test', title: 'Test scenario' });
    expect(state.dataset?.manifest.id).toBe('orders-lab');
    expect(state.draft.questions.map((question) => question.name)).toEqual(['is_fraud']);
    expect(state.stateTemplate).toBe('Order to {{city}}');
    expect(state.targets).toEqual(task.targets);
    expect(page.announced).toEqual(['Loaded the example “Test scenario”.']);
    expect(page.notices).toEqual([]);
  });

  it('opens a dataset with no questions, even when an example that uses it is open', async () => {
    const lab = fakeLab();
    const page = fakeHost(lab.client);
    await applyEvalRoute(parseHash('#/evaluate?scenario=f-test'), page.host);
    await applyEvalRoute(parseHash('#/evaluate?dataset=orders-lab'), page.host);

    const state = getEvalState();
    expect(state.loadedScenario).toBeNull();
    expect(state.dataset?.manifest.id).toBe('orders-lab');
    expect(state.draft.questions).toEqual([]);
    expect(state.targets).toEqual([]);
    expect(page.announced.at(-1)).toBe('Loaded the dataset “Orders lab”.');
  });

  it('shows a notice for an id that does not exist, and changes nothing', async () => {
    const lab = fakeLab();
    const page = fakeHost(lab.client);
    await applyEvalRoute(parseHash('#/evaluate?scenario=nope'), page.host);
    await applyEvalRoute(parseHash('#/evaluate?dataset=nope'), page.host);

    expect(page.notices.map((notice) => notice.code)).toEqual(['not_found', 'not_found']);
    expect(page.notices[0]?.message).toContain('nope');
    expect(page.announced).toEqual([]);
    expect(getEvalState().dataset).toBeNull();
  });

  it('says so when the example has no evaluation to open', async () => {
    const lab = fakeLab();
    const page = fakeHost(lab.client);
    await applyEvalRoute(parseHash('#/evaluate?scenario=f-bare'), page.host);

    expect(page.notices).toHaveLength(1);
    expect(page.notices[0]?.code).toBe('not_found');
    expect(page.notices[0]?.message).toMatch(/no evaluation/);
    expect(lab.calls.dataset).toEqual([]);
  });

  it('shows why the dataset behind an example would not load', async () => {
    const lab = fakeLab({
      datasetError: labError('network', 'The lab server could not be reached.'),
    });
    const page = fakeHost(lab.client);
    await applyEvalRoute(parseHash('#/evaluate?scenario=f-test'), page.host);

    expect(page.notices.map((notice) => notice.code)).toEqual(['network']);
    expect(getEvalState().loadedScenario).toBeNull();
    expect(getEvalState().loading).toBeNull();
  });

  it('is acted on once per route, so the second effect pass of StrictMode loads nothing twice', async () => {
    const lab = fakeLab();
    const page = fakeHost(lab.client);
    const route = parseHash('#/evaluate?scenario=f-test');
    await Promise.all([applyEvalRoute(route, page.host), applyEvalRoute(route, page.host)]);

    expect(lab.calls.scenarios).toBe(1);
    expect(lab.calls.dataset).toEqual(['orders-lab']);
    expect(page.announced).toHaveLength(1);
  });

  it('leaves an example that is already open alone, so coming back keeps the edits', async () => {
    const lab = fakeLab();
    const page = fakeHost(lab.client);
    await applyEvalRoute(parseHash('#/evaluate?scenario=f-test'), page.host);
    setRunLabel('Wording B');
    await applyEvalRoute(parseHash('#/evaluate?scenario=f-test'), page.host);

    expect(lab.calls.scenarios).toBe(1);
    expect(getEvalState().runLabel).toBe('Wording B');
    expect(page.announced).toHaveLength(1);
  });

  it('does nothing when it names nothing, or belongs to another tab', async () => {
    const lab = fakeLab();
    const page = fakeHost(lab.client);
    for (const hash of [
      '#/evaluate',
      '#/evaluate?other=1',
      '#/playground?scenario=f-test',
      '#/scenarios?dataset=orders-lab',
    ]) {
      await applyEvalRoute(parseHash(hash), page.host);
    }

    expect(lab.calls).toEqual({ scenarios: 0, dataset: [] });
    expect(getEvalState().dataset).toBeNull();
    expect(page.announced).toEqual([]);
    expect(page.notices).toEqual([]);
  });

  it('stays quiet when a later choice replaced the load, because that choice speaks for itself', async () => {
    const gate = deferred();
    const lab = fakeLab({ gate: gate.promise });
    const page = fakeHost(lab.client);
    const pending = applyEvalRoute(parseHash('#/evaluate?scenario=f-test'), page.host);
    await openDataset(lab.client, 'orders-lab');
    gate.release();
    await pending;

    expect(page.notices).toEqual([]);
    expect(page.announced).toEqual([]);
    expect(getEvalState().loadedScenario).toBeNull();
    expect(getEvalState().dataset?.manifest.id).toBe('orders-lab');
  });
});
