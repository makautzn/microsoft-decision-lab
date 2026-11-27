import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  checkDecisionRequest,
  defaultRunConfig,
  planRows,
  type DatasetRecord,
  type DecisionRequest,
  type EvalTask,
  type ImageAsset,
  type Scenario,
} from '@shared/index';
import {
  PIPELINE_PROBLEM_ID,
  buildJobs,
  type BuildJobsInput,
  type RecordJob,
} from '../../scripts/recording/jobs';
import { createContentLoader } from '../../server/content';
import { requestKey } from '../../server/recordings';
import { generateFixtureAssets } from '../../web/src/images/generators';
import { exampleStageRequests, stageTasks } from '../../web/src/tabs/pipeline/plan';
import {
  EXAMPLE_ORDER_ID,
  EXAMPLE_SCENARIO_ID,
  PIPELINE_PRESETS,
} from '../../web/src/tabs/pipeline/presets';
import { defaultPlans } from '../../web/src/tabs/robustness/variants';
import { evaluation, fraudQuestion, manifestFor, orders, png, scenario } from './record-fixtures';

const manifest = manifestFor(0);
const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

const TEAMS = ['billing', 'delivery', 'account', 'not enough information'];

/** A scenario the Robustness tab can run three tests on: a choice question with four options, one of them "cannot tell". */
const triage = {
  datasetId: 'tickets',
  stateMode: 'template',
  stateTemplate: 'Ticket {{ticket_id}}: {{text}}',
  questions: {
    team: {
      type: 'choice',
      instructions: 'Which team should handle this ticket?',
      criteria: {
        billing: 'The ticket is about an invoice or a payment.',
        delivery: 'The ticket is about a parcel.',
        account: 'The ticket is about signing in.',
        'not enough information': 'The ticket does not say enough to choose.',
      },
    },
  },
  targets: [
    {
      kind: 'multiclass',
      question: 'team',
      labelColumn: 'team',
      abstain: 'not enough information',
    },
  ],
  idColumn: 'ticket_id',
};

function tickets(count: number): DatasetRecord[] {
  return Array.from({ length: count }, (_unused, index) => ({
    ticket_id: `t-${String(index + 1).padStart(3, '0')}`,
    text: `Ticket ${index + 1}: the customer wrote about something that has to reach one of the teams.`,
    team: TEAMS[index % TEAMS.length] ?? 'billing',
  }));
}

function evalOf(source: Scenario): EvalTask {
  if (!source.evaluation) throw new Error(`Scenario ${source.id} has no evaluation.`);
  return source.evaluation;
}

function datasets(byId: Record<string, DatasetRecord[]>): BuildJobsInput['loadDataset'] {
  return (id) => {
    const records = byId[id];
    return records
      ? Promise.resolve({ manifest, records })
      : Promise.reject(new Error(`There is no dataset named "${id}".`));
  };
}

describe('buildJobs', () => {
  it('plans the example first and then the rows the Evaluate tab sends with its defaults', async () => {
    const source = scenario('orders-run', { evaluation });
    const records = orders(240);

    const { jobs, problems, duplicates } = await buildJobs({
      scenarios: [source],
      loadDataset: datasets({ orders: records }),
    });

    const planned = planRows(evalOf(source), records, defaultRunConfig(records.length));
    expect(planned).toHaveLength(100);
    expect(jobs[0]).toMatchObject({
      source: 'example',
      scenarioId: 'orders-run',
      label: 'Scenario orders-run · example',
    });
    expect(jobs.slice(1).map((job) => job.request)).toEqual(planned.map((row) => row.request));
    expect(jobs.slice(1).map((job) => job.rowId)).toEqual(planned.map((row) => row.id));
    expect(jobs.slice(1).every((job) => job.source === 'dataset')).toBe(true);
    expect(jobs.every((job) => job.key === requestKey(job.request))).toBe(true);
    expect(problems).toEqual([]);
    expect(duplicates).toBe(0);
  });

  it('plans a small dataset whole, in dataset order', async () => {
    const { jobs } = await buildJobs({
      scenarios: [scenario('small', { evaluation })],
      loadDataset: datasets({ orders: orders(12) }),
    });
    expect(jobs.slice(1).map((job) => job.rowId)).toEqual(
      orders(12).map((record) => record.order_id),
    );
  });

  it('keeps a request two scenarios share once, with the first scenario that asks for it', async () => {
    const shared = { state: 'Order o-001: Note 1', questions: { fraud: fraudQuestion } };
    const first = scenario('first', { request: shared, evaluation });
    const second = scenario('second', { request: shared });

    const { jobs, duplicates } = await buildJobs({
      scenarios: [first, second],
      loadDataset: datasets({ orders: orders(6) }),
    });

    // The example is the same request as row o-001, and the second scenario's example is the same again.
    expect(duplicates).toBe(2);
    expect(jobs).toHaveLength(6);
    expect(new Set(jobs.map((job) => job.key)).size).toBe(6);
    expect(jobs.every((job) => job.scenarioId === 'first')).toBe(true);
    expect(jobs.some((job) => job.rowId === 'o-001')).toBe(false);
  });

  it('limits the rows of each dataset run and keeps the examples', async () => {
    const other = { ...evaluation, stateTemplate: 'Booking {{order_id}}: {{notes}}' };
    const { jobs } = await buildJobs({
      scenarios: [scenario('a', { evaluation }), scenario('b', { evaluation: other })],
      loadDataset: datasets({ orders: orders(30) }),
      rowLimit: 3,
    });

    for (const id of ['a', 'b']) {
      const own = jobs.filter((job) => job.scenarioId === id);
      expect(own.map((job) => job.source)).toEqual(['example', 'dataset', 'dataset', 'dataset']);
    }
  });

  it('leaves out the dataset runs with examplesOnly, and does not load a dataset', async () => {
    const loadDataset = vi.fn(datasets({ orders: orders(10) }));
    const { jobs } = await buildJobs({
      scenarios: [scenario('a', { evaluation }), scenario('b')],
      loadDataset,
      examplesOnly: true,
    });
    expect(jobs.map((job) => [job.scenarioId, job.source])).toEqual([
      ['a', 'example'],
      ['b', 'example'],
    ]);
    expect(loadDataset).not.toHaveBeenCalled();
  });

  it('keeps only the scenarios asked for', async () => {
    const { jobs } = await buildJobs({
      scenarios: [scenario('a'), scenario('b'), scenario('c')],
      loadDataset: datasets({}),
      scenarioIds: ['c', 'a'],
    });
    expect(jobs.map((job) => job.scenarioId)).toEqual(['a', 'c']);
  });

  describe('fixture images', () => {
    const withImage = (): Scenario =>
      scenario('parcel', {
        request: {
          state: 'A parcel photo',
          questions: { fraud: fraudQuestion },
          assets: { kept: png },
        },
        fixtures: [{ name: 'parcel', generator: 'test-pattern' }],
      });

    it('adds the generated images to the example and leaves the scenario untouched', async () => {
      const source = withImage();
      const generated: ImageAsset = { ...png, data_base64: 'BBBB' };
      const { jobs, problems } = await buildJobs({
        scenarios: [source],
        loadDataset: datasets({}),
        fixtureAssets: () => ({ parcel: generated }),
      });

      expect(problems).toEqual([]);
      expect(jobs[0]?.request.assets).toEqual({ kept: png, parcel: generated });
      expect(source.request.assets).toEqual({ kept: png });
    });

    it('skips the example and says so when there is no image generator', async () => {
      const { jobs, problems } = await buildJobs({
        scenarios: [withImage()],
        loadDataset: datasets({}),
      });
      expect(jobs).toEqual([]);
      expect(problems).toEqual([
        { scenarioId: 'parcel', message: expect.stringContaining('no image generator') as string },
      ]);
    });

    it('skips the example and names the reason when an image cannot be made', async () => {
      const { jobs, problems } = await buildJobs({
        scenarios: [withImage()],
        loadDataset: datasets({}),
        fixtureAssets: () => Promise.reject(new Error('The generator "test-pattern" is unknown.')),
      });
      expect(jobs).toEqual([]);
      expect(problems[0]?.message).toContain('The generator "test-pattern" is unknown.');
    });
  });

  it('reports a dataset that cannot be loaded and still plans the example', async () => {
    const { jobs, problems } = await buildJobs({
      scenarios: [scenario('lost', { evaluation })],
      loadDataset: datasets({}),
    });
    expect(jobs.map((job) => job.source)).toEqual(['example']);
    expect(problems).toHaveLength(1);
    expect(problems[0]?.scenarioId).toBe('lost');
    expect(problems[0]?.message).toContain('"orders"');
    expect(problems[0]?.message).toContain('There is no dataset named "orders".');
  });

  it('skips rows that cannot become a request and counts them', async () => {
    const records: DatasetRecord[] = [
      { order_id: 'o-1', notes: 'fine', is_fraud: false },
      { order_id: 'o-2', is_fraud: true },
      { order_id: 'o-3', notes: 'fine too', is_fraud: false },
    ];
    const { jobs, problems } = await buildJobs({
      scenarios: [scenario('gaps', { evaluation })],
      loadDataset: datasets({ orders: records }),
    });
    expect(jobs.filter((job) => job.source === 'dataset').map((job) => job.rowId)).toEqual([
      'o-1',
      'o-3',
    ]);
    expect(problems).toEqual([
      { scenarioId: 'gaps', message: expect.stringContaining('1 dataset row(s)') as string },
    ]);
  });

  describe('robustness variants', () => {
    const tickets60 = tickets(60);
    const triageScenario = (): Scenario => scenario('triage', { evaluation: triage });
    const variantJobs = (jobs: readonly RecordJob[]): RecordJob[] =>
      jobs.filter((job) => job.source === 'robustness');

    it('adds what the Robustness tab sends with its starting settings, built by the planner the tab uses', async () => {
      const source = triageScenario();
      const { jobs, duplicates } = await buildJobs({
        scenarios: [source],
        loadDataset: datasets({ tickets: tickets60 }),
      });

      const plans = defaultPlans(source, tickets60).filter((plan) => plan.replayable);
      expect(plans.map((plan) => plan.testId)).toEqual(
        expect.arrayContaining(['option-order', 'abstain']),
      );
      const asked = plans.flatMap((plan) =>
        plan.arms.flatMap((arm) =>
          planRows(arm.task, arm.records, { sampleSize: null, seed: null }).map(
            (row) => row.request,
          ),
        ),
      );
      expect(asked.length).toBeGreaterThan(60);

      const keys = new Set(jobs.map((job) => job.key));
      expect(asked.every((request) => request !== null && keys.has(requestKey(request)))).toBe(
        true,
      );
      expect(jobs.every((job) => job.key === requestKey(job.request))).toBe(true);
      expect(keys.size).toBe(jobs.length);

      const robustness = variantJobs(jobs);
      expect(robustness.length).toBeGreaterThan(0);
      expect(robustness.every((job) => job.rowId?.startsWith('t-'))).toBe(true);
      expect(robustness[0]?.label).toMatch(/^Scenario triage · Robustness, .+, .+ · t-\d{3}$/);
      // The original arm sends what the Evaluate tab sends, so those requests are recorded once.
      expect(duplicates).toBeGreaterThan(0);
    });

    it('leaves out the repeat test, because a replay can only give back the first answer', async () => {
      const source = scenario('orders-run', { evaluation });
      const orders30 = orders(30);
      const plans = defaultPlans(source, orders30);
      expect(plans.map((plan) => [plan.testId, plan.replayable])).toContainEqual(['repeat', false]);

      const { jobs } = await buildJobs({
        scenarios: [source],
        loadDataset: datasets({ orders: orders30 }),
      });
      expect(variantJobs(jobs)).toEqual([]);
    });

    it('applies the row limit to every variant of a test', async () => {
      const { jobs } = await buildJobs({
        scenarios: [triageScenario()],
        loadDataset: datasets({ tickets: tickets60 }),
        rowLimit: 2,
      });

      const perVariant = new Map<string, number>();
      for (const job of variantJobs(jobs)) {
        const variant = job.label.slice(0, job.label.lastIndexOf(' · '));
        perVariant.set(variant, (perVariant.get(variant) ?? 0) + 1);
      }
      expect(perVariant.size).toBeGreaterThan(1);
      expect([...perVariant.values()].every((count) => count <= 2)).toBe(true);
    });

    it('leaves the variants out with examplesOnly', async () => {
      const { jobs } = await buildJobs({
        scenarios: [triageScenario()],
        loadDataset: datasets({ tickets: tickets60 }),
        examplesOnly: true,
      });
      expect(jobs.map((job) => job.source)).toEqual(['example']);
    });
  });
});

describe('the requests of the Pipeline tab', () => {
  const QUEUE = 'f8-investigation-queue-priority';
  const content = createContentLoader(root);
  const loadDataset: BuildJobsInput['loadDataset'] = (id) => content.getDataset(id);

  const catalog = async (...ids: string[]): Promise<Scenario[]> => {
    const { scenarios } = await content.listScenarios();
    return ids.length === 0 ? scenarios : scenarios.filter((item) => ids.includes(item.id));
  };
  const pipelineJobs = (jobs: readonly RecordJob[]): RecordJob[] =>
    jobs.filter((job) => job.source === 'pipeline');
  const stageOf = (job: RecordJob): string | undefined => /Pipeline, (\w+) · /.exec(job.label)?.[1];
  const stagesOf = (jobs: readonly RecordJob[]): string[] =>
    [...new Set(pipelineJobs(jobs).map(stageOf))] as string[];

  it('adds what the Pipeline tab sends with its starting settings, built by the planner the tab uses', async () => {
    const scenarios = await catalog(EXAMPLE_SCENARIO_ID, QUEUE);
    expect(scenarios).toHaveLength(2);
    const { jobs, problems } = await buildJobs({ scenarios, loadDataset });

    const { records } = await content.getDataset('logistics-orders-at-booking');
    const asked: DecisionRequest[] = [];
    for (const preset of PIPELINE_PRESETS) {
      const plan = stageTasks(preset, scenarios);
      expect(plan.problems).toEqual([]);
      expect(plan.tasks.map((entry) => entry.stage)).toEqual(preset.stages);
      for (const { task } of plan.tasks) {
        for (const row of planRows(task, records, defaultRunConfig(records.length))) {
          if (row.request) asked.push(row.request);
        }
      }
      asked.push(...exampleStageRequests(preset, scenarios).map((entry) => entry.request));
    }
    expect(asked.length).toBeGreaterThan(250);

    const keys = new Set(jobs.map((job) => job.key));
    expect(asked.every((request) => keys.has(requestKey(request)))).toBe(true);
    expect(problems).toEqual([]);
  });

  it('lists each request once, under the scenario its question comes from', async () => {
    const { jobs } = await buildJobs({
      scenarios: await catalog(EXAMPLE_SCENARIO_ID, QUEUE),
      loadDataset,
    });

    const own = pipelineJobs(jobs);
    expect(own.length).toBeGreaterThan(0);
    expect(new Set(jobs.map((job) => job.key)).size).toBe(jobs.length);
    expect(own.every((job) => job.key === requestKey(job.request))).toBe(true);
    expect(stagesOf(jobs)).toEqual(['Route', 'Prioritize', 'Guard']);
    expect([...new Set(own.map((job) => `${job.scenarioId} ${stageOf(job)}`))].sort()).toEqual([
      `${EXAMPLE_SCENARIO_ID} Guard`,
      `${EXAMPLE_SCENARIO_ID} Route`,
      `${QUEUE} Prioritize`,
    ]);
    const shape = new RegExp(
      `^.+ · Pipeline, (Route|Prioritize|Guard) · (ORD-\\d{6}|example order ${EXAMPLE_ORDER_ID})$`,
    );
    expect(own.filter((job) => !shape.test(job.label)).map((job) => job.label)).toEqual([]);
    expect(
      own.filter((job) => !checkDecisionRequest(job.request).valid).map((job) => job.label),
    ).toEqual([]);
  });

  it('plans only the stages whose scenario the run includes', async () => {
    const scenarios = await catalog();
    const gate = await buildJobs({
      scenarios,
      loadDataset,
      scenarioIds: [EXAMPLE_SCENARIO_ID],
      rowLimit: 3,
    });
    expect(stagesOf(gate.jobs)).toEqual(['Route', 'Guard']);
    expect(gate.problems).toEqual([]);

    const queue = await buildJobs({ scenarios, loadDataset, scenarioIds: [QUEUE], rowLimit: 3 });
    expect(stagesOf(queue.jobs)).toEqual(['Prioritize']);
    expect(queue.problems).toEqual([]);

    const unrelated = await buildJobs({
      scenarios,
      loadDataset,
      scenarioIds: ['w1-support-ticket-routing'],
    });
    expect(pipelineJobs(unrelated.jobs)).toEqual([]);
    expect(unrelated.problems).toEqual([]);
  });

  it('keeps only the example order of each stage with examplesOnly, and loads no dataset', async () => {
    const load = vi.fn(loadDataset);
    const { jobs, problems } = await buildJobs({
      scenarios: await catalog(EXAMPLE_SCENARIO_ID, QUEUE),
      loadDataset: load,
      examplesOnly: true,
    });

    const own = pipelineJobs(jobs);
    expect(own.map(stageOf)).toEqual(['Route', 'Prioritize', 'Guard']);
    expect(own.every((job) => job.rowId === EXAMPLE_ORDER_ID)).toBe(true);
    expect(own.every((job) => job.label.endsWith(`example order ${EXAMPLE_ORDER_ID}`))).toBe(true);
    expect(load).not.toHaveBeenCalled();
    expect(problems).toEqual([]);
  });

  it('limits the orders of each stage and keeps the example order', async () => {
    const { jobs } = await buildJobs({
      scenarios: await catalog(EXAMPLE_SCENARIO_ID, QUEUE),
      loadDataset,
      rowLimit: 2,
    });

    for (const stage of ['Route', 'Prioritize', 'Guard']) {
      const ofStage = pipelineJobs(jobs).filter((job) => stageOf(job) === stage);
      expect(ofStage.filter((job) => job.rowId === EXAMPLE_ORDER_ID)).toHaveLength(1);
      const sample = ofStage.filter((job) => job.rowId !== EXAMPLE_ORDER_ID);
      expect(sample.length, `${stage} has more than 2 sample orders`).toBeLessThanOrEqual(2);
      // The Prioritize stage asks what the investigation queue scenario asks, and that scenario keeps the requests it shares.
      if (stage !== 'Prioritize')
        expect(sample, `${stage} has fewer than 2 sample orders`).toHaveLength(2);
    }
  });

  it('reports a dataset that cannot be loaded and still plans the example order', async () => {
    const { jobs, problems } = await buildJobs({
      scenarios: await catalog(EXAMPLE_SCENARIO_ID, QUEUE),
      loadDataset: datasets({}),
    });

    expect(pipelineJobs(jobs).map(stageOf)).toEqual(['Route', 'Prioritize', 'Guard']);
    expect(problems.filter((problem) => problem.scenarioId === PIPELINE_PROBLEM_ID)).toEqual([
      {
        scenarioId: PIPELINE_PROBLEM_ID,
        message: expect.stringContaining(
          'The dataset "logistics-orders-at-booking" could not be loaded',
        ) as string,
      },
    ]);
  });

  it('names a scenario the stages need that is not in the catalog, and plans the other stages', async () => {
    const { jobs, problems } = await buildJobs({ scenarios: await catalog(QUEUE), loadDataset });

    expect(stagesOf(jobs)).toEqual(['Prioritize']);
    expect(pipelineJobs(jobs).some((job) => job.label.includes('example order'))).toBe(false);
    const reported = problems.filter((problem) => problem.scenarioId === PIPELINE_PROBLEM_ID);
    expect(reported.length).toBeGreaterThan(0);
    expect(reported.every((problem) => problem.message.includes(EXAMPLE_SCENARIO_ID))).toBe(true);
  });
});

describe('the scenarios and datasets that ship with the lab', () => {
  it('plan into valid requests with nothing left out', async () => {
    const content = createContentLoader(root);
    const { scenarios } = await content.listScenarios();
    expect(scenarios.length).toBeGreaterThan(0);

    const { jobs, problems } = await buildJobs({
      scenarios,
      loadDataset: (id) => content.getDataset(id),
      fixtureAssets: async (source) => {
        const made = await generateFixtureAssets(source.fixtures);
        if (made.problems.length > 0) throw new Error(made.problems.join(' '));
        return made.assets;
      },
    });

    expect(problems).toEqual([]);
    expect(new Set(jobs.map((job) => job.key)).size).toBe(jobs.length);
    expect(jobs.some((job) => job.source === 'pipeline')).toBe(true);
    for (const source of scenarios) {
      expect(
        jobs.some((job) => job.scenarioId === source.id),
        `${source.id} has no request to record`,
      ).toBe(true);
    }
    const invalid = jobs.filter((job) => !checkDecisionRequest(job.request).valid);
    expect(invalid.map((job) => job.label)).toEqual([]);
  });
});
