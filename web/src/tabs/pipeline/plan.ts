import {
  requestForRecord,
  targetQuestions,
  validateEvalTask,
  type BinaryTarget,
  type DecisionRequest,
  type EvalTarget,
  type EvalTask,
  type Question,
  type Scenario,
} from '@shared/index';
import {
  DEFAULT_PRIORITY_LEVELS,
  EXAMPLE_SCENARIO_ID,
  FRAUD_LABEL_COLUMN,
  STAGE_DEFINITIONS,
  type PipelinePreset,
  type StageDefinition,
  type StageKind,
} from './presets';

/**
 * Turns a preset and the scenario catalog into one batch task and one request per stage. Pure and
 * deterministic, with no React, DOM or `web/` imports, because `scripts/recording/jobs.ts` imports it to learn
 * which requests the tab sends, so answers saved by `npm run record` are found again in Recorded mode.
 */

export interface StageTask {
  stage: StageKind;
  task: EvalTask;
}

export interface StagePlan {
  tasks: StageTask[];
  /** What is wrong with the preset or the catalog, in words for the person using the tab. Empty when all is well. */
  problems: string[];
}

export interface StageRequest {
  stage: StageKind;
  request: DecisionRequest;
}

const isFraudBinary = (target: EvalTarget): target is BinaryTarget =>
  target.kind === 'binary' && target.labelColumn === FRAUD_LABEL_COLUMN;

/**
 * The targets of a stage task: the scenario's targets that refer only to this stage's question, with a binary
 * target on the fraud label first. A run keeps the shares of the first target's label column in its sample,
 * so with the same first label column all three stages sample the same orders and their runs can be joined.
 */
function reduceTargets(evaluation: EvalTask, definition: StageDefinition): EvalTarget[] {
  const own = evaluation.targets.filter((target) =>
    targetQuestions(target).every((name) => name === definition.question),
  );
  const lead = own.find(isFraudBinary) ?? { ...definition.fraudTarget };
  return [lead, ...own.filter((target) => target !== lead)];
}

const sameState = (a: EvalTask, b: EvalTask): boolean =>
  a.stateMode === b.stateMode &&
  a.stateTemplate === b.stateTemplate &&
  a.idColumn === b.idColumn &&
  JSON.stringify(a.stateFields) === JSON.stringify(b.stateFields);

function buildStageTask(
  definition: StageDefinition,
  preset: PipelinePreset,
  scenarios: readonly Scenario[],
): { task: EvalTask | null; problems: string[] } {
  const { name, scenarioId, question } = definition;
  const scenario = scenarios.find((item) => item.id === scenarioId);
  if (!scenario) {
    return {
      task: null,
      problems: [
        `The ${name} stage needs the scenario "${scenarioId}", which is not in the catalog.`,
      ],
    };
  }
  const evaluation = scenario.evaluation;
  if (!evaluation) {
    return {
      task: null,
      problems: [
        `The scenario "${scenarioId}" has no dataset setup, so the ${name} stage cannot run on a sample.`,
      ],
    };
  }
  const asked = evaluation.questions[question];
  if (!asked) {
    return {
      task: null,
      problems: [
        `The scenario "${scenarioId}" has no question named "${question}", which the ${name} stage needs.`,
      ],
    };
  }
  if (asked.type !== definition.answerType) {
    return {
      task: null,
      problems: [
        `The question "${question}" in "${scenarioId}" is a ${asked.type} question, but the ${name} stage reads a ${definition.answerType} answer.`,
      ],
    };
  }
  if (evaluation.datasetId !== preset.datasetId) {
    return {
      task: null,
      problems: [
        `The scenario "${scenarioId}" runs on "${evaluation.datasetId}", but the preset "${preset.title}" uses "${preset.datasetId}".`,
      ],
    };
  }

  const task: EvalTask = {
    ...evaluation,
    stateFields: [...evaluation.stateFields],
    sliceColumns: [...evaluation.sliceColumns],
    questions: { [question]: asked },
    targets: reduceTargets(evaluation, definition),
  };
  const errors = validateEvalTask(task)
    .filter((issue) => issue.severity === 'error')
    .map((issue) => `The ${name} stage: ${issue.message}`);
  return errors.length > 0 ? { task: null, problems: errors } : { task, problems: [] };
}

/**
 * One batch task per stage of the preset, in the preset's stage order. Each task is the scenario's own
 * dataset task reduced to the stage's single question, so a stage request holds exactly one question and the
 * state comes from the scenario's template. A stage that cannot be built is left out and named in `problems`.
 */
export function stageTasks(preset: PipelinePreset, scenarios: readonly Scenario[]): StagePlan {
  const tasks: StageTask[] = [];
  const problems: string[] = [];
  for (const kind of preset.stages) {
    const definition = STAGE_DEFINITIONS[kind];
    const built = buildStageTask(definition, preset, scenarios);
    problems.push(...built.problems);
    if (!built.task) continue;
    const first = tasks[0];
    if (first && !sameState(first.task, built.task)) {
      problems.push(
        `The ${definition.name} stage describes the booking differently from the ${STAGE_DEFINITIONS[first.stage].name} stage, so the chain would not ask about one booking.`,
      );
      continue;
    }
    tasks.push({ stage: kind, task: built.task });
  }
  return { tasks, problems };
}

/**
 * The request each stage sends for the example order (ORD-000164 in scenario f10): the stage's single question
 * with the scenario's own state. Empty when the scenario is missing.
 */
export function exampleStageRequests(
  preset: PipelinePreset,
  scenarios: readonly Scenario[],
): StageRequest[] {
  const example = scenarios.find((scenario) => scenario.id === EXAMPLE_SCENARIO_ID);
  if (!example) return [];
  return stageTasks(preset, scenarios).tasks.map(({ stage, task }) => ({
    stage,
    request: requestForRecord(task, example.request.state),
  }));
}

/** The short name of each level of a score question: the text before the colon in its criteria. Empty for other question types. */
export function levelLabelsOf(question: Question | undefined): string[] {
  if (!question || question.type !== 'score') return [];
  return question.criteria.map((criterion, index) => {
    const colon = criterion.indexOf(':');
    const head = colon > 0 ? criterion.slice(0, colon).trim() : '';
    return head !== '' && head.length <= 24 ? head : `Level ${index}`;
  });
}

/** The level names of the Prioritize stage in this plan, or the default names when the question is not there. */
export function priorityLevels(plan: StagePlan): string[] {
  const prioritize = plan.tasks.find((entry) => entry.stage === 'prioritize');
  const question = prioritize?.task.questions[STAGE_DEFINITIONS.prioritize.question];
  const labels = levelLabelsOf(question);
  return labels.length > 0 ? labels : [...DEFAULT_PRIORITY_LEVELS];
}
