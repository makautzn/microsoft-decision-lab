import {
  defaultRunConfig,
  planRows,
  type DatasetRecord,
  type DecisionRequest,
  type Scenario,
} from '@shared/index';
import { requestKey } from '../../server/recordings';
import { exampleStageRequests, stageTasks } from '../../web/src/tabs/pipeline/plan';
import {
  EXAMPLE_ORDER_ID,
  EXAMPLE_SCENARIO_ID,
  PIPELINE_PRESETS,
  STAGE_DEFINITIONS,
  type StageKind,
} from '../../web/src/tabs/pipeline/presets';

/**
 * The requests the Pipeline tab sends with its starting settings, built by the tab's own planner so that
 * Recorded mode finds them again: each stage for the example order, and each stage over the default sample of
 * the dataset. A stage asks one question, so these are not the requests of the scenario the question comes
 * from, which sends all its questions at once. The presets differ only in whether a chat model writes a
 * summary afterwards, so they send the same Decision requests and each request is listed once.
 */

export interface PipelineRequest {
  stage: StageKind;
  /** The scenario the stage's question comes from. Its recording file holds the answer. */
  scenarioId: string;
  /** Saved with the recording, so a person reading the file can tell what it answers. */
  label: string;
  /** The order the request is about. */
  rowId: string;
  request: DecisionRequest;
}

export interface PipelineRequests {
  requests: PipelineRequest[];
  /** What kept a stage or some orders out of the plan, in words for the person recording. */
  problems: string[];
}

export interface PipelineInput {
  scenarios: readonly Scenario[];
  loadDataset: (id: string) => Promise<{ records: DatasetRecord[] }>;
  /** Whether the run includes this scenario. A stage is planned only when the scenario it comes from is included. */
  includes: (scenarioId: string) => boolean;
  /** Keeps only the first orders of each stage's sample. */
  rowLimit?: number | undefined;
  /** Leaves out the sample and keeps the example order. */
  examplesOnly?: boolean | undefined;
}

const message = (error: unknown): string =>
  error instanceof Error ? error.message : 'unknown error';

export async function pipelineRequests(input: PipelineInput): Promise<PipelineRequests> {
  const requests: PipelineRequest[] = [];
  const problems: string[] = [];
  // A catalog that has none of the scenarios the stages come from has nothing for the Pipeline tab to record.
  const known = new Set(input.scenarios.map((scenario) => scenario.id));
  if (!Object.values(STAGE_DEFINITIONS).some((definition) => known.has(definition.scenarioId))) {
    return { requests, problems };
  }

  const seen = new Set<string>();
  const datasets = new Map<string, Promise<DatasetRecord[]>>();

  const note = (text: string): void => {
    if (!problems.includes(text)) problems.push(text);
  };
  const recordsOf = (id: string): Promise<DatasetRecord[]> => {
    let pending = datasets.get(id);
    if (!pending) {
      pending = input.loadDataset(id).then((dataset) => dataset.records);
      datasets.set(id, pending);
    }
    return pending;
  };
  const add = (stage: StageKind, rowId: string, request: DecisionRequest, what: string): void => {
    const key = requestKey(request);
    if (seen.has(key)) return;
    seen.add(key);
    const { scenarioId, name } = STAGE_DEFINITIONS[stage];
    const title =
      input.scenarios.find((scenario) => scenario.id === scenarioId)?.title ?? scenarioId;
    requests.push({
      stage,
      scenarioId,
      label: `${title} · Pipeline, ${name} · ${what}`,
      rowId,
      request,
    });
  };

  for (const preset of PIPELINE_PRESETS) {
    // A run narrowed to some scenarios plans only the stages whose questions come from them.
    const stages = preset.stages.filter((kind) =>
      input.includes(STAGE_DEFINITIONS[kind].scenarioId),
    );
    if (stages.length === 0) continue;
    const narrowed = { ...preset, stages };

    const plan = stageTasks(narrowed, input.scenarios);
    for (const problem of plan.problems) note(problem);

    const examples = exampleStageRequests(narrowed, input.scenarios);
    for (const { stage, request } of examples)
      add(stage, EXAMPLE_ORDER_ID, request, `example order ${EXAMPLE_ORDER_ID}`);
    if (examples.length === 0 && plan.tasks.length > 0) {
      note(
        `The example order ${EXAMPLE_ORDER_ID} comes from the scenario "${EXAMPLE_SCENARIO_ID}", which is not in the catalog, so the example requests of the stages were skipped.`,
      );
    }
    if (input.examplesOnly || plan.tasks.length === 0) continue;

    let records: DatasetRecord[];
    try {
      records = await recordsOf(preset.datasetId);
    } catch (error) {
      note(`The dataset "${preset.datasetId}" could not be loaded: ${message(error)}`);
      continue;
    }

    for (const { stage, task } of plan.tasks) {
      const rows = planRows(task, records, defaultRunConfig(records.length));
      const unbuildable = rows.filter((row) => row.request === null).length;
      if (unbuildable > 0) {
        note(
          `The ${STAGE_DEFINITIONS[stage].name} stage: ${unbuildable} dataset row(s) could not be turned into a request and were skipped.`,
        );
      }
      let kept = 0;
      for (const row of rows) {
        if (!row.request) continue;
        if (input.rowLimit !== undefined && kept >= input.rowLimit) break;
        kept += 1;
        add(stage, row.id, row.request, row.id);
      }
    }
  }

  return { requests, problems };
}
