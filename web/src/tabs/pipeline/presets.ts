import type { BinaryTarget } from '@shared/index';

/**
 * The presets of the Pipeline tab and the three stages they chain. No React, no DOM and nothing from `web/`,
 * so a Node script can import this file. Stage questions are not written here: each stage names a scenario and
 * a question, and `plan.ts` resolves them from the scenario catalog, so the wording lives in one place.
 *
 * `@shared/index` also exports a `presetById` and a `DEFAULT_PRESET_ID` for the price presets. Do not import both
 * into one file without renaming one of them.
 */

export type StageKind = 'route' | 'prioritize' | 'guard';

export const STAGE_KINDS: readonly StageKind[] = ['route', 'prioritize', 'guard'];

export const isStageKind = (value: unknown): value is StageKind =>
  typeof value === 'string' && STAGE_KINDS.some((kind) => kind === value);

/** The dataset the presets run on, and the label column the funnel counts fraud against. */
export const PIPELINE_DATASET_ID = 'logistics-orders-at-booking';
export const FRAUD_LABEL_COLUMN = 'is_fraud';

/** The scenario whose example order (ORD-000164) is the default single order. */
export const EXAMPLE_SCENARIO_ID = 'f10-gate-then-llm-summary';
export const EXAMPLE_ORDER_ID = 'ORD-000164';

export const DEFAULT_ROUTE_OPTION = 'approve';

/** The levels of the Prioritize question, for when the question text cannot be read. */
export const DEFAULT_PRIORITY_LEVELS: readonly string[] = ['Routine', 'Soon', 'High', 'Urgent'];

export type StageAnswerType = 'choice' | 'score' | 'noul';

export interface StageDefinition {
  kind: StageKind;
  name: string;
  /** What the stage decides, in one line. The scenario holds the question wording. */
  gist: string;
  scenarioId: string;
  question: string;
  answerType: StageAnswerType;
  /**
   * A binary target on the fraud label for this stage's question. `stageTasks` puts one first in every stage
   * task, because the run sample keeps the shares of the first target's label column and the three stages
   * must sample the same orders.
   */
  fraudTarget: BinaryTarget;
}

export const STAGE_DEFINITIONS: Readonly<Record<StageKind, StageDefinition>> = {
  route: {
    kind: 'route',
    name: 'Route',
    gist: 'Where should this order go: approve, step up verification, manual review or hold?',
    scenarioId: EXAMPLE_SCENARIO_ID,
    question: 'route',
    answerType: 'choice',
    fraudTarget: {
      kind: 'binary',
      question: 'route',
      positiveOption: DEFAULT_ROUTE_OPTION,
      labelColumn: FRAUD_LABEL_COLUMN,
      positive: false,
    },
  },
  prioritize: {
    kind: 'prioritize',
    name: 'Prioritize',
    gist: 'How urgently would an investigator need to look at this order?',
    scenarioId: 'f8-investigation-queue-priority',
    question: 'investigation_priority',
    answerType: 'score',
    fraudTarget: {
      kind: 'binary',
      question: 'investigation_priority',
      labelColumn: FRAUD_LABEL_COLUMN,
      positive: true,
    },
  },
  guard: {
    kind: 'guard',
    name: 'Guard',
    gist: 'Does this order need an investigator before it goes ahead?',
    scenarioId: EXAMPLE_SCENARIO_ID,
    question: 'needs_investigator',
    answerType: 'noul',
    fraudTarget: {
      kind: 'binary',
      question: 'needs_investigator',
      labelColumn: FRAUD_LABEL_COLUMN,
      positive: true,
    },
  },
};

export interface PipelinePreset {
  id: string;
  title: string;
  summary: string;
  datasetId: string;
  /** The stages in their default order. The investigator queue always comes last and is not listed. */
  stages: readonly StageKind[];
  /** Whether a chat model writes a case summary for the orders that reach the investigator queue. */
  llmSummary: boolean;
}

export const PIPELINE_PRESETS: readonly PipelinePreset[] = [
  {
    id: 'fraud-gate',
    title: 'Fraud gate',
    summary:
      'Route, Prioritize and Guard each ask Decision one question about the same booking. A stage either settles the order or passes it on, and an order that no stage settles reaches the investigator queue.',
    datasetId: PIPELINE_DATASET_ID,
    stages: ['route', 'prioritize', 'guard'],
    llmSummary: false,
  },
  {
    id: 'fraud-gate-llm',
    title: 'Fraud gate with summary',
    summary:
      'The same three stages, and then a chat model writes a short case summary for each order that reaches the investigator queue. The model only sees the orders the gates passed on.',
    datasetId: PIPELINE_DATASET_ID,
    stages: ['route', 'prioritize', 'guard'],
    llmSummary: true,
  },
];

export const DEFAULT_PRESET_ID = 'fraud-gate';

/** The preset with this id, or undefined. */
export function findPreset(id: string | null | undefined): PipelinePreset | undefined {
  return id ? PIPELINE_PRESETS.find((preset) => preset.id === id) : undefined;
}

/** The preset with this id; a missing or unknown id gives the default preset. */
export function presetById(id: string | null | undefined): PipelinePreset {
  return findPreset(id) ?? findPreset(DEFAULT_PRESET_ID) ?? (PIPELINE_PRESETS[0] as PipelinePreset);
}
