import {
  defaultRunConfig,
  planRows,
  type DatasetManifest,
  type DatasetRecord,
  type DecisionRequest,
  type ImageAsset,
  type Scenario,
} from '@shared/index';
import { requestKey } from '../../server/recordings';
import { pipelineRequests } from './pipeline';
import { robustnessRequests } from './robustness';

/**
 * What `npm run record` captures: for every scenario, the example request the Playground loads, the requests
 * the Evaluate tab sends over the scenario's dataset with its default settings, and the requests the
 * Robustness tab sends with its starting settings. On top of those come the requests of the Pipeline tab,
 * which asks one question at a time. All are built with the same code the tabs use, so Recorded mode finds
 * the answers again.
 */

export interface RecordJob {
  /** Hash of the request, as the server computes it. */
  key: string;
  /** The scenario whose recording file holds the answer. A `pipeline` job belongs to the scenario its question comes from. */
  scenarioId: string;
  /** Saved with the recording, so a person reading the file can tell what it answers. */
  label: string;
  source: 'example' | 'dataset' | 'robustness' | 'pipeline';
  /** The dataset row a `dataset`, `robustness` or `pipeline` job answers. */
  rowId?: string;
  request: DecisionRequest;
}

export interface JobProblem {
  /** The scenario the problem is about, or `pipeline` for a problem with the Pipeline tab's requests, which span scenarios. */
  scenarioId: string;
  message: string;
}

/** What `JobProblem.scenarioId` says for a problem with the Pipeline tab's requests. */
export const PIPELINE_PROBLEM_ID = 'pipeline';

export interface BuildJobsInput {
  scenarios: readonly Scenario[];
  loadDataset: (id: string) => Promise<{ manifest: DatasetManifest; records: DatasetRecord[] }>;
  /** Makes the fixture images of a scenario, by asset name. Without it, scenarios with images skip their example. */
  fixtureAssets?: (
    scenario: Scenario,
  ) => Record<string, ImageAsset> | Promise<Record<string, ImageAsset>>;
  /** Keeps only these scenarios. */
  scenarioIds?: readonly string[] | undefined;
  /** Keeps only the first rows of each dataset run, of each variant of a robustness test and of each pipeline stage. */
  rowLimit?: number | undefined;
  /** Leaves out the dataset runs, the robustness variants and the pipeline samples, and keeps the pipeline's example order. */
  examplesOnly?: boolean | undefined;
}

export interface BuildJobsResult {
  jobs: RecordJob[];
  problems: JobProblem[];
  /** Requests that two scenarios share; each is captured once. */
  duplicates: number;
}

const message = (error: unknown): string =>
  error instanceof Error ? error.message : 'unknown error';

export async function buildJobs(input: BuildJobsInput): Promise<BuildJobsResult> {
  const jobs: RecordJob[] = [];
  const problems: JobProblem[] = [];
  const seen = new Set<string>();
  let duplicates = 0;

  const add = (job: Omit<RecordJob, 'key'>): void => {
    const key = requestKey(job.request);
    if (seen.has(key)) {
      duplicates += 1;
      return;
    }
    seen.add(key);
    jobs.push({ ...job, key });
  };

  for (const scenario of input.scenarios) {
    if (input.scenarioIds && !input.scenarioIds.includes(scenario.id)) continue;
    const base = { scenarioId: scenario.id };
    const labelFor = (what: string): string => `${scenario.title} · ${what}`;

    let exampleAssets: Record<string, ImageAsset> | undefined;
    let exampleReady = true;
    if (scenario.fixtures.length > 0) {
      if (input.fixtureAssets) {
        try {
          exampleAssets = await input.fixtureAssets(scenario);
        } catch (error) {
          exampleReady = false;
          problems.push({
            scenarioId: scenario.id,
            message: `Its fixture images could not be made: ${message(error)}`,
          });
        }
      } else {
        exampleReady = false;
        problems.push({
          scenarioId: scenario.id,
          message:
            'It uses fixture images and no image generator was given, so its example was skipped.',
        });
      }
    }
    if (exampleReady) {
      const attach = exampleAssets && Object.keys(exampleAssets).length > 0;
      const request: DecisionRequest = attach
        ? { ...scenario.request, assets: { ...scenario.request.assets, ...exampleAssets } }
        : scenario.request;
      add({ ...base, label: labelFor('example'), source: 'example', request });
    }

    if (!scenario.evaluation || input.examplesOnly) continue;
    let records: DatasetRecord[];
    try {
      ({ records } = await input.loadDataset(scenario.evaluation.datasetId));
    } catch (error) {
      problems.push({
        scenarioId: scenario.id,
        message: `Its dataset "${scenario.evaluation.datasetId}" could not be loaded: ${message(error)}`,
      });
      continue;
    }
    const rows = planRows(scenario.evaluation, records, defaultRunConfig(records.length));
    const unbuildable = rows.filter((row) => row.request === null).length;
    if (unbuildable > 0) {
      problems.push({
        scenarioId: scenario.id,
        message: `${unbuildable} dataset row(s) could not be turned into a request and were skipped.`,
      });
    }
    let kept = 0;
    for (const row of rows) {
      if (!row.request) continue;
      if (input.rowLimit !== undefined && kept >= input.rowLimit) break;
      kept += 1;
      add({
        ...base,
        label: labelFor(row.id),
        source: 'dataset',
        rowId: row.id,
        request: row.request,
      });
    }

    try {
      const variants = robustnessRequests(scenario, records, input.rowLimit);
      for (const variant of variants.requests) {
        add({
          ...base,
          label: variant.label,
          source: 'robustness',
          rowId: variant.rowId,
          request: variant.request,
        });
      }
      if (variants.skipped > 0) {
        problems.push({
          scenarioId: scenario.id,
          message: `${variants.skipped} robustness row(s) could not be turned into a request and were skipped.`,
        });
      }
    } catch (error) {
      problems.push({
        scenarioId: scenario.id,
        message: `Its robustness requests could not be planned: ${message(error)}`,
      });
    }
  }

  // After the scenarios, so a request that a scenario also sends stays that scenario's.
  try {
    const pipeline = await pipelineRequests({
      scenarios: input.scenarios,
      loadDataset: input.loadDataset,
      includes: (scenarioId) => !input.scenarioIds || input.scenarioIds.includes(scenarioId),
      rowLimit: input.rowLimit,
      examplesOnly: input.examplesOnly,
    });
    for (const item of pipeline.requests) {
      add({
        scenarioId: item.scenarioId,
        label: item.label,
        source: 'pipeline',
        rowId: item.rowId,
        request: item.request,
      });
    }
    for (const text of pipeline.problems)
      problems.push({ scenarioId: PIPELINE_PROBLEM_ID, message: text });
  } catch (error) {
    problems.push({
      scenarioId: PIPELINE_PROBLEM_ID,
      message: `The requests of the Pipeline tab could not be planned: ${message(error)}`,
    });
  }

  return { jobs, problems, duplicates };
}
