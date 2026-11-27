import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, vi } from 'vitest';
import { DatasetManifestSchema, labError, type Scenario } from '@shared/index';
import manifestJson from '../../datasets/logistics-orders-at-booking.manifest.json';
import { fail, succeed, type LabClient } from '../../web/src/api/client';
import PipelineTab from '../../web/src/tabs/pipeline';
import { defaultChain } from '../../web/src/tabs/pipeline/chain';
import { exampleOrderState, type OrderChoice } from '../../web/src/tabs/pipeline/orders';
import { loadScenarioCatalog } from '../../web/src/tabs/playground/playgroundStore';
import type { BatchArgs } from '../../web/src/tabs/pipeline/batchRun';
import { loadPipelineDataset, resetPipeline } from '../../web/src/tabs/pipeline/pipelineStore';
import type { StorageLike } from '../../web/src/tabs/pipeline/persistence';
import { priorityLevels, stageTasks, type StagePlan } from '../../web/src/tabs/pipeline/plan';
import {
  EXAMPLE_ORDER_ID,
  PIPELINE_DATASET_ID,
  presetById,
} from '../../web/src/tabs/pipeline/presets';
import type { SingleRunArgs } from '../../web/src/tabs/pipeline/singleRun';
import { squash } from './pipeline-markup';
import { f10, f8, scenarios, syntheticRecords } from './pipeline-fixtures';

/*
 * What the render tests of the Pipeline tab share. The test files mock the session and the shell and hold the
 * state those mocks read; everything else here drives the real stores and renders the real tab.
 */

/** The tab as static markup. A React warning (a bad nesting, a missing key) fails the test. */
export function render(): string {
  const warnings = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const html = renderToStaticMarkup(createElement(PipelineTab));
    expect(warnings.mock.calls).toEqual([]);
    return html;
  } finally {
    warnings.mockRestore();
  }
}

/* ------------------------------------------------------------------ storage */

export function memoryStorage(initial: Record<string, string> = {}): StorageLike {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

/** Makes this storage the browser's, then starts the Pipeline store over, so its saved choices are read from it. */
export function useStorage(storage: StorageLike): void {
  vi.stubGlobal('window', { localStorage: storage });
  resetPipeline();
}

/* ------------------------------------------------------------------ the catalog and the dataset */

export const TEMPLATE = 'Order {{order_id}} in {{region}}';

/** The scenario with a short booking template, so the synthetic records are enough to fill it. */
export function withTemplate(scenario: Scenario, stateTemplate: string = TEMPLATE): Scenario {
  if (!scenario.evaluation) throw new Error(`The scenario ${scenario.id} has no evaluation setup.`);
  return { ...scenario, evaluation: { ...scenario.evaluation, stateTemplate } };
}

export const shortTemplates = (): Scenario[] => [withTemplate(f10), withTemplate(f8)];

export async function ready(list: readonly Scenario[] = scenarios()): Promise<void> {
  await loadScenarioCatalog({
    scenarios: async () => succeed({ scenarios: [...list], warnings: [] }),
  } as unknown as LabClient);
}

export async function failCatalog(): Promise<void> {
  await loadScenarioCatalog({
    scenarios: async () => fail(labError('network', 'The service did not answer.')),
  } as unknown as LabClient);
}

export async function dataset(): Promise<void> {
  await loadPipelineDataset(
    {
      dataset: async () =>
        succeed({
          manifest: DatasetManifestSchema.parse(manifestJson),
          records: syntheticRecords(240),
        }),
    } as unknown as Pick<LabClient, 'dataset'>,
    PIPELINE_DATASET_ID,
  );
}

/** The catalog with short templates and the dataset of 240 synthetic orders loaded. */
export async function readyWithDataset(): Promise<void> {
  await ready(shortTemplates());
  await dataset();
}

/** The wording of one scenario question, in one line, as the page shows it. */
export function wording(scenario: Scenario, question: string): string {
  const instructions = scenario.evaluation?.questions[question]?.instructions;
  if (!instructions)
    throw new Error(`The scenario ${scenario.id} has no wording for "${question}".`);
  return squash(instructions);
}

/* ------------------------------------------------------------------ runs */

export const exampleOrder = (): OrderChoice => ({
  id: EXAMPLE_ORDER_ID,
  state: exampleOrderState(scenarios()) ?? '',
  record: null,
  example: true,
});

export function singleArgs(
  client: SingleRunArgs['client'],
  presetId: string,
  overrides: Partial<SingleRunArgs> = {},
): SingleRunArgs {
  const preset = presetById(presetId);
  const plan = stageTasks(preset, scenarios());
  return {
    client,
    mode: 'live',
    chatModel: false,
    preset,
    plan,
    chain: defaultChain(preset),
    labels: priorityLevels(plan),
    order: exampleOrder(),
    ...overrides,
  };
}

export const batchConfig: BatchArgs['config'] = {
  concurrency: 4,
  requestsPerMinute: null,
  sampleSize: 40,
  seed: 1,
  wallMs: null,
};

/** The stage plan with the short templates, which the synthetic orders can fill. */
export const sampleTasks = (presetId: string): StagePlan =>
  stageTasks(presetById(presetId), shortTemplates());

export function batchArgs(
  client: BatchArgs['client'],
  presetId: string,
  overrides: Partial<BatchArgs> = {},
): BatchArgs {
  const preset = presetById(presetId);
  return {
    client,
    mode: 'live',
    preset,
    plan: sampleTasks(presetId),
    chain: defaultChain(preset),
    records: syntheticRecords(240),
    config: batchConfig,
    budgetUsd: null,
    price: null,
    ...overrides,
  };
}
