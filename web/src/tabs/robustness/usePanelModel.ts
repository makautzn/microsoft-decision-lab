import { useMemo } from 'react';
import type { DatasetRecord, Scenario } from '@shared/index';
import { useSession } from '../../shell/SessionContext';
import { resetOverrides, setOverrides, useRobustness } from './robustnessStore';
import { overridesFor } from './settings';
import type { SettingOverrides } from './settings';
import { useTestRun } from './useTestRun';
import { resolveSettings, tryPlan } from './variants';
import type {
  PlanByTest,
  PlanInput,
  PlanResult,
  RobustnessTestId,
  SettingsByTest,
} from './variants';

/** What a test's panel needs: the settings, what they would run, and how to change them. */
export interface PanelModel<T extends RobustnessTestId> {
  /** The stored changes on top of the defaults, kept within the limits. */
  settings: SettingsByTest[T];
  planResult: PlanResult<PlanByTest[T]>;
  /** Changes with the mode and with any setting; a run made under another signature is out of date. */
  signature: string;
  /** True when the person changed something from the defaults. */
  customised: boolean;
  /** This test is running, which locks its settings. */
  running: boolean;
  change: (patch: SettingOverrides<T>) => void;
  reset: () => void;
}

/** The settings of one test on one scenario. Null when the scenario has no evaluation task. */
export function usePanelModel<T extends RobustnessTestId>(
  testId: T,
  scenario: Scenario,
  records: readonly DatasetRecord[],
): PanelModel<T> | null {
  const { stored } = useRobustness();
  const { info } = useSession();
  const { running } = useTestRun(scenario.id, testId);
  const overrides = overridesFor(stored, scenario.id, testId);
  const mode = info.mode;

  return useMemo(() => {
    // The stored overrides carry no seed; the planner fills it in.
    const input = { scenario, records, settings: overrides } as PlanInput<T>;
    const settings = resolveSettings(testId, input);
    if (settings === null) return null;
    return {
      settings,
      planResult: tryPlan(testId, input),
      signature: JSON.stringify([mode, settings]),
      customised: overrides !== undefined && Object.keys(overrides).length > 0,
      running,
      change: (patch: SettingOverrides<T>) => setOverrides(scenario.id, testId, patch),
      reset: () => resetOverrides(scenario.id, testId),
    };
  }, [testId, scenario, records, overrides, mode, running]);
}
