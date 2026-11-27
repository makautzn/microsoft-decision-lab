import { formatDateTime, plural } from '../../format';
import type { SavedRun } from '@shared/index';

/** How the answers of a run were obtained, in the words of the mode switch. */
export function modeName(mode: SavedRun['mode']): string {
  return mode === 'live' ? 'Live' : 'Recorded';
}

/** What tells two runs with the same name apart: how they were answered, how many rows they hold and when they ran. */
export function runSummary(run: Pick<SavedRun, 'mode' | 'rows' | 'createdAt'>): string {
  return `${modeName(run.mode)}, ${plural(run.rows.length, 'row')}, ${formatDateTime(run.createdAt)}`;
}
