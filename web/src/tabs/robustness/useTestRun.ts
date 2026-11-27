import { useMemo } from 'react';
import { analyse, noiseFloorOf } from './analysis';
import type { NoiseFloor } from './analysis';
import { noiseReference } from './findings';
import { runKey, useRobustness } from './robustnessStore';
import type { RunEntry } from './robustnessStore';
import { runsOf } from './runPlan';
import type { RobustnessTestId } from './variants';

export interface TestRun {
  /** The latest run of this test on this scenario; undefined before the first one. */
  entry: RunEntry | undefined;
  running: boolean;
  /** The person asked to stop and the requests already on their way are finishing. */
  cancelling: boolean;
  /** Another test is running, which keeps this one from starting. */
  blockedByOther: boolean;
}

/** Where a test stands: its latest run and whether it may start. */
export function useTestRun(scenarioId: string, testId: RobustnessTestId): TestRun {
  const state = useRobustness();
  const key = runKey(scenarioId, testId);
  const entry = state.runs[key];
  const running = entry?.phase === 'running';
  return {
    entry,
    running,
    cancelling: running && entry?.cancelling === true,
    blockedByOther: state.active !== null && state.active !== key,
  };
}

export interface NoiseReading {
  noise: NoiseFloor | null;
  /** One sentence for the other tests to show next to their own result; null without a repeat result. */
  text: string | null;
}

/** The run-to-run variation of the Repeat test on this scenario, when it has been run. */
export function useNoiseReading(scenarioId: string): NoiseReading {
  const { runs } = useRobustness();
  const entry = runs[runKey(scenarioId, 'repeat')];
  const plan = entry?.plan;
  const outcome = entry?.outcome ?? null;
  return useMemo(() => {
    if (!plan || !outcome) return { noise: null, text: null };
    const result = analyse(plan, runsOf(outcome));
    const noise = result.status === 'ready' ? noiseFloorOf(result.analysis) : null;
    return { noise, text: noiseReference(noise) };
  }, [plan, outcome]);
}
