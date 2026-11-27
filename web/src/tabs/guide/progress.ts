import type { KeyValueStorage } from '../../prefs';

export const PROGRESS_KEY = 'decision-lab.guide.v1';

/**
 * The ids of the exercises marked done. The result follows the order of `validIds` and drops anything else, so
 * an unavailable store, corrupt JSON or an id from an older version of the lab cannot break the page.
 */
export function loadProgress(
  storage: KeyValueStorage | undefined,
  validIds: readonly string[],
): string[] {
  if (!storage) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(storage.getItem(PROGRESS_KEY) ?? 'null');
  } catch {
    return [];
  }
  if (typeof parsed !== 'object' || parsed === null) return [];
  const { done } = parsed as Record<string, unknown>;
  if (!Array.isArray(done)) return [];
  const known = new Set<unknown>(done);
  return validIds.filter((id) => known.has(id));
}

/** Returns whether the value was stored, so the page can say when progress will not outlast it. */
export function saveProgress(
  storage: KeyValueStorage | undefined,
  done: readonly string[],
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PROGRESS_KEY, JSON.stringify({ done }));
    return true;
  } catch {
    return false;
  }
}

export function resetProgress(storage: KeyValueStorage | undefined): boolean {
  return saveProgress(storage, []);
}

/** Marks an exercise done or not done. The result follows the order of `validIds`. */
export function toggleDone(
  done: readonly string[],
  id: string,
  checked: boolean,
  validIds: readonly string[],
): string[] {
  const next = new Set(done);
  if (checked) next.add(id);
  else next.delete(id);
  return validIds.filter((candidate) => next.has(candidate));
}

export function progressLabel(done: number, total: number): string {
  return `${done} of ${total} done`;
}
