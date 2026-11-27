import { SCENARIO_TRACKS, TRACK_LABELS, canonicalRequestJson } from '@shared/index';
import type { DecisionRequest, LabMode, Scenario, ScenarioTrack } from '@shared/index';
import { plural } from '../../format';
import { STARTER_ID, type ExampleInfo } from './starter';

export interface RunStatusInput {
  running: boolean;
  /** Errors in the draft. Warnings and suggestions do not stop a run. */
  errorCount: number;
  mode: LabMode;
  configured: boolean;
}

/** The sentence beside the Run button: why it cannot run yet, or what a run will do. */
export function runStatusText({ running, errorCount, mode, configured }: RunStatusInput): string {
  if (running) return 'Running…';
  if (errorCount > 0) return `Fix ${plural(errorCount, 'error')} to run.`;
  if (mode === 'recorded')
    return 'Recorded mode: answers replay from saved calls. A request you changed may not have one.';
  if (configured) return 'Ready to run against the live service.';
  return 'Not connected: add an endpoint to run live, or switch to Recorded.';
}

/** What a run is called in the history and in the server's recording log. */
export function runLabel(loaded: ExampleInfo | null, dirty: boolean): string {
  if (loaded === null) return 'Playground request';
  return dirty ? `${loaded.title} (edited)` : loaded.title;
}

/**
 * The library example a run belongs to. An edited example or the starter is not one, so its run is not
 * filed under a scenario id.
 */
export function scenarioIdForRun(loaded: ExampleInfo | null, dirty: boolean): string | undefined {
  if (loaded === null || dirty || loaded.id === STARTER_ID) return undefined;
  return loaded.id;
}

/**
 * True when the shown answer was given for a different request than the one in the editor. The identity
 * check is the cheap common case; equal requests that are different objects (a restored run) compare by content.
 */
export function isStaleAnswer(
  shown: DecisionRequest | null,
  current: DecisionRequest | null,
): boolean {
  if (shown === null) return false;
  if (current === null) return true;
  if (shown === current) return false;
  return canonicalRequestJson(shown) !== canonicalRequestJson(current);
}

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Ctrl+Enter, or Cmd+Enter on a Mac. */
export function isRunShortcut(event: KeyLike): boolean {
  return (
    event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
  );
}

export interface ExampleGroup {
  track: ScenarioTrack;
  label: string;
  examples: { id: string; title: string }[];
}

/** The library examples grouped by track in the library's own order, skipping tracks with nothing in them. */
export function groupExamples(scenarios: readonly Scenario[]): ExampleGroup[] {
  return SCENARIO_TRACKS.flatMap((track) => {
    const examples = scenarios
      .filter((scenario) => scenario.track === track)
      .map((scenario) => ({ id: scenario.id, title: scenario.title }));
    return examples.length === 0 ? [] : [{ track, label: TRACK_LABELS[track], examples }];
  });
}

const clock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** The time a run finished, such as 14:03:22. */
export function formatRunTime(iso: string): string {
  const time = new Date(iso);
  return Number.isNaN(time.getTime()) ? iso : clock.format(time);
}
