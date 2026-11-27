import { describe, expect, it } from 'vitest';
import {
  defaultRunConfig,
  planRows,
  requestForRecord,
  targetQuestions,
  validateEvalTask,
  type EvalTask,
  type Scenario,
} from '@shared/index';
import {
  DEFAULT_PRESET_ID,
  PIPELINE_PRESETS,
  STAGE_DEFINITIONS,
  findPreset,
  presetById,
} from '../../web/src/tabs/pipeline/presets';
import {
  exampleStageRequests,
  levelLabelsOf,
  priorityLevels,
  stageTasks,
} from '../../web/src/tabs/pipeline/plan';
import { f10, f8, fraudGate, scenarios, syntheticRecords } from './pipeline-fixtures';

/** The scenario with its dataset task changed. */
function withEvaluation(scenario: Scenario, change: (task: EvalTask) => EvalTask): Scenario {
  if (!scenario.evaluation) throw new Error(`${scenario.id} has no evaluation`);
  return { ...scenario, evaluation: change(scenario.evaluation) };
}

const withoutQuestion = (task: EvalTask, name: string): EvalTask => ({
  ...task,
  questions: Object.fromEntries(Object.entries(task.questions).filter(([key]) => key !== name)),
});

describe('presets', () => {
  it('offers the fraud gate with and without the investigator summary', () => {
    expect(PIPELINE_PRESETS.map((preset) => preset.id)).toEqual(['fraud-gate', 'fraud-gate-llm']);
    expect(PIPELINE_PRESETS.map((preset) => preset.llmSummary)).toEqual([false, true]);
    for (const preset of PIPELINE_PRESETS) {
      expect(preset.datasetId).toBe('logistics-orders-at-booking');
      expect(preset.stages).toEqual(['route', 'prioritize', 'guard']);
    }
  });

  it('looks a preset up by id and falls back to the default for a missing or unknown id', () => {
    expect(presetById('fraud-gate-llm').id).toBe('fraud-gate-llm');
    expect(presetById('nope').id).toBe(DEFAULT_PRESET_ID);
    expect(presetById(null).id).toBe(DEFAULT_PRESET_ID);
    expect(presetById(undefined).id).toBe(DEFAULT_PRESET_ID);
    expect(presetById('').id).toBe(DEFAULT_PRESET_ID);
  });

  it('tells an unknown id from the default', () => {
    expect(findPreset('fraud-gate')?.id).toBe('fraud-gate');
    expect(findPreset('nope')).toBeUndefined();
    expect(findPreset(null)).toBeUndefined();
  });
});

describe('stageTasks', () => {
  const plan = stageTasks(fraudGate, scenarios());

  it('builds one task per stage, in the preset order, without problems', () => {
    expect(plan.problems).toEqual([]);
    expect(plan.tasks.map((entry) => entry.stage)).toEqual(['route', 'prioritize', 'guard']);
  });

  it('keeps one question per task, and only the targets that refer to it', () => {
    for (const { stage, task } of plan.tasks) {
      const question = STAGE_DEFINITIONS[stage].question;
      expect(Object.keys(task.questions)).toEqual([question]);
      for (const target of task.targets) expect(targetQuestions(target)).toEqual([question]);
      expect(validateEvalTask(task).filter((issue) => issue.severity === 'error')).toEqual([]);
    }
  });

  it('takes the question wording from the scenario that owns it', () => {
    const questionOf = (stage: 'route' | 'prioritize' | 'guard') => {
      const entry = plan.tasks.find((task) => task.stage === stage);
      return entry?.task.questions[STAGE_DEFINITIONS[stage].question];
    };
    expect(questionOf('route')).toEqual(f10.request.questions.route);
    expect(questionOf('guard')).toEqual(f10.request.questions.needs_investigator);
    expect(questionOf('prioritize')).toEqual(f8.request.questions.investigation_priority);
  });

  it('puts a binary target on the fraud label first, so every stage samples the same orders', () => {
    for (const { task } of plan.tasks) {
      expect(task.targets[0]).toMatchObject({ kind: 'binary', labelColumn: 'is_fraud' });
    }
    const route = plan.tasks.find((entry) => entry.stage === 'route');
    expect(route?.task.targets.map((target) => target.kind)).toEqual(['binary', 'multiclass']);
    expect(route?.task.targets[0]).toMatchObject({ question: 'route', positiveOption: 'approve' });
    const prioritize = plan.tasks.find((entry) => entry.stage === 'prioritize');
    expect(prioritize?.task.targets.map((target) => target.kind)).toEqual(['binary', 'ordinal']);

    const records = syntheticRecords(240);
    const config = defaultRunConfig(records.length);
    const ids = plan.tasks.map(({ task }) => planRows(task, records, config).map((row) => row.id));
    expect(ids[0]).toHaveLength(100);
    expect(ids[1]).toEqual(ids[0]);
    expect(ids[2]).toEqual(ids[0]);
  });

  it('shares the booking state across the stages and does not change the scenarios', () => {
    const states = plan.tasks.map(({ task }) => [
      task.stateMode,
      task.stateTemplate,
      task.idColumn,
      task.datasetId,
    ]);
    expect(new Set(states.map((state) => JSON.stringify(state))).size).toBe(1);
    expect(Object.keys(f10.evaluation?.questions ?? {})).toEqual(['needs_investigator', 'route']);
    expect(f10.evaluation?.targets).toHaveLength(2);
  });

  it('leaves out a stage whose scenario is missing and says which', () => {
    const result = stageTasks(fraudGate, [f10]);
    expect(result.tasks.map((entry) => entry.stage)).toEqual(['route', 'guard']);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain('f8-investigation-queue-priority');
    expect(result.problems[0]).toContain('Prioritize');
  });

  it('reports a scenario without a dataset setup', () => {
    const result = stageTasks(fraudGate, [f10, { ...f8, evaluation: undefined }]);
    expect(result.tasks.map((entry) => entry.stage)).toEqual(['route', 'guard']);
    expect(result.problems.join(' ')).toMatch(/no dataset setup/);
  });

  it('reports a missing question and a question of the wrong type', () => {
    const missing = stageTasks(fraudGate, [
      withEvaluation(f10, (task) => withoutQuestion(task, 'route')),
      f8,
    ]);
    expect(missing.tasks.map((entry) => entry.stage)).toEqual(['prioritize', 'guard']);
    expect(missing.problems.join(' ')).toMatch(/no question named "route"/);

    const wrongType = stageTasks(fraudGate, [
      withEvaluation(f10, (task) => ({
        ...task,
        questions: { ...task.questions, route: { type: 'noul' } },
      })),
      f8,
    ]);
    expect(wrongType.tasks.map((entry) => entry.stage)).toEqual(['prioritize', 'guard']);
    expect(wrongType.problems.join(' ')).toMatch(
      /noul question, but the Route stage reads a choice answer/,
    );
  });

  it('reports a dataset that differs from the preset, and a stage that describes the booking differently', () => {
    const otherDataset = stageTasks({ ...fraudGate, datasetId: 'damage-claims' }, scenarios());
    expect(otherDataset.tasks).toEqual([]);
    expect(otherDataset.problems).toHaveLength(3);

    const otherTemplate = stageTasks(fraudGate, [
      f10,
      withEvaluation(f8, (task) => ({ ...task, stateTemplate: 'Order {{order_id}}' })),
    ]);
    expect(otherTemplate.tasks.map((entry) => entry.stage)).toEqual(['route', 'guard']);
    expect(otherTemplate.problems.join(' ')).toMatch(
      /Prioritize stage describes the booking differently from the Route stage/,
    );
  });

  it('reports nothing to run for an empty catalog', () => {
    const result = stageTasks(fraudGate, []);
    expect(result.tasks).toEqual([]);
    expect(result.problems).toHaveLength(3);
  });
});

describe('exampleStageRequests', () => {
  it('sends each stage its single question with the example order of scenario f10', () => {
    const requests = exampleStageRequests(fraudGate, scenarios());
    const plan = stageTasks(fraudGate, scenarios());
    expect(requests.map((entry) => entry.stage)).toEqual(['route', 'prioritize', 'guard']);
    requests.forEach((entry, index) => {
      const task = plan.tasks[index]?.task;
      if (!task) throw new Error('missing task');
      expect(entry.request).toEqual(requestForRecord(task, f10.request.state));
      expect(Object.keys(entry.request.questions)).toHaveLength(1);
      expect(entry.request.state).toBe(f10.request.state);
    });
  });

  it('is deterministic and does not depend on the order of the catalog', () => {
    const first = JSON.stringify(exampleStageRequests(fraudGate, scenarios()));
    expect(JSON.stringify(exampleStageRequests(fraudGate, scenarios()))).toBe(first);
    expect(JSON.stringify(exampleStageRequests(fraudGate, [f8, f10]))).toBe(first);
  });

  it('is the same for both presets, and empty without the example scenario', () => {
    expect(exampleStageRequests(presetById('fraud-gate-llm'), scenarios())).toEqual(
      exampleStageRequests(fraudGate, scenarios()),
    );
    expect(exampleStageRequests(fraudGate, [f8])).toEqual([]);
  });
});

describe('level names', () => {
  it('reads the short label before the colon of each criterion', () => {
    expect(levelLabelsOf(f8.request.questions.investigation_priority)).toEqual([
      'Routine',
      'Soon',
      'High',
      'Urgent',
    ]);
    expect(priorityLevels(stageTasks(fraudGate, scenarios()))).toEqual([
      'Routine',
      'Soon',
      'High',
      'Urgent',
    ]);
  });

  it('falls back to numbered levels and to the default names', () => {
    expect(levelLabelsOf({ type: 'score', criteria: ['nothing to see', 'Some: yes'] })).toEqual([
      'Level 0',
      'Some',
    ]);
    expect(levelLabelsOf(f10.request.questions.route)).toEqual([]);
    expect(levelLabelsOf(undefined)).toEqual([]);
    expect(priorityLevels(stageTasks(fraudGate, []))).toEqual([
      'Routine',
      'Soon',
      'High',
      'Urgent',
    ]);
  });
});
