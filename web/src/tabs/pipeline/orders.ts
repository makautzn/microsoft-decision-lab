import {
  DEFAULT_EVAL_SEED,
  defaultRunConfig,
  planRows,
  type DatasetRecord,
  type DecisionRequest,
  type EvalTask,
  type LabMode,
  type Scenario,
} from '@shared/index';
import { EXAMPLE_ORDER_ID, EXAMPLE_SCENARIO_ID } from './presets';

/** Which bookings the single-order run can pick from. No React or DOM code. */

export type OrderState = DecisionRequest['state'];

export interface OrderChoice {
  id: string;
  state: OrderState;
  /** The dataset record, when the order comes from the dataset. Null for the example before the dataset has loaded. */
  record: DatasetRecord | null;
  /** The booking of scenario f10, which the Pipeline starts with. */
  example: boolean;
}

/** The state of the example order in scenario f10, or null when the scenario is not in the catalog. */
export function exampleOrderState(scenarios: readonly Scenario[]): OrderState | null {
  return scenarios.find((scenario) => scenario.id === EXAMPLE_SCENARIO_ID)?.request.state ?? null;
}

export interface OrderChoiceOptions {
  /** Any stage task: they share the state template and the id column. */
  task: EvalTask;
  records: readonly DatasetRecord[];
  mode: LabMode;
  exampleState: OrderState | null;
}

/**
 * The orders a person can run. The example comes first. Live mode offers every order of the dataset. Recorded
 * mode offers only the orders of the default sample, because only their requests were recorded.
 */
export function orderChoices({
  task,
  records,
  mode,
  exampleState,
}: OrderChoiceOptions): OrderChoice[] {
  const planned =
    records.length > 0
      ? planRows(task, records, { sampleSize: null, seed: DEFAULT_EVAL_SEED })
      : [];
  const recorded =
    mode === 'recorded' && records.length > 0
      ? new Set(planRows(task, records, defaultRunConfig(records.length)).map((row) => row.id))
      : null;

  const rest: OrderChoice[] = [];
  for (const row of planned) {
    if (
      !row.request ||
      (recorded && !recorded.has(row.id)) ||
      (exampleState && row.id === EXAMPLE_ORDER_ID)
    )
      continue;
    rest.push({ id: row.id, state: row.request.state, record: row.record, example: false });
  }

  if (!exampleState) return rest;
  // The example's booking text comes from the scenario, because that is the request that was recorded.
  const record = planned.find((row) => row.id === EXAMPLE_ORDER_ID)?.record ?? null;
  return [{ id: EXAMPLE_ORDER_ID, state: exampleState, record, example: true }, ...rest];
}

/** The order after `currentId`, starting again at the first one. The first order when `currentId` is not listed. */
export function nextOrderId(
  choices: readonly OrderChoice[],
  currentId: string | null,
): string | null {
  if (choices.length === 0) return null;
  const index = choices.findIndex((choice) => choice.id === currentId);
  return choices[(index + 1) % choices.length]?.id ?? null;
}

/** The chosen order, or the first one when the choice is not listed any more (for example after switching mode). */
export function pickOrder(choices: readonly OrderChoice[], id: string | null): OrderChoice | null {
  return choices.find((choice) => choice.id === id) ?? choices[0] ?? null;
}
