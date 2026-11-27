import { planRows, type DatasetRecord, type DecisionRequest, type Scenario } from '@shared/index';
import { defaultPlans } from '../../web/src/tabs/robustness/variants';

/**
 * The requests the Robustness tab sends with its starting settings, built by the tab's own planner so that
 * Recorded mode finds them again. A plan already holds its own sample of orders, and every arm of it sends
 * those orders with one thing changed (the option order, the wording, the notes), so nothing is sampled here.
 */

export interface VariantRequest {
  /** Saved with the recording, so a person reading the file can tell what it answers. */
  label: string;
  rowId: string;
  request: DecisionRequest;
}

export interface VariantRequests {
  requests: VariantRequest[];
  /** Rows a plan listed but could not turn into a request. */
  skipped: number;
}

/**
 * Every arm of every test the scenario can run. The repeat test is left out: it asks the same question again
 * to see whether the answer changes, and a replay can only give back the first answer.
 */
export function robustnessRequests(
  scenario: Scenario,
  records: readonly DatasetRecord[],
  rowLimit?: number,
): VariantRequests {
  const requests: VariantRequest[] = [];
  let skipped = 0;
  for (const plan of defaultPlans(scenario, records)) {
    if (!plan.replayable) continue;
    for (const arm of plan.arms) {
      let kept = 0;
      for (const row of planRows(arm.task, arm.records, { sampleSize: null, seed: null })) {
        if (!row.request) {
          skipped += 1;
          continue;
        }
        if (rowLimit !== undefined && kept >= rowLimit) break;
        kept += 1;
        requests.push({
          label: `${scenario.title} · Robustness, ${plan.title}, ${arm.label} · ${row.id}`,
          rowId: row.id,
          request: row.request,
        });
      }
    }
  }
  return { requests, skipped };
}
