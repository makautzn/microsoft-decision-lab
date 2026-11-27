import { useState } from 'react';
import type { KeyValueStorage } from '../../prefs';
import { loadProgress, resetProgress, saveProgress, toggleDone } from './progress';

/** The browser's storage, or undefined when the browser does not allow access to it. */
function browserStorage(): KeyValueStorage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export interface GuideProgress {
  /** The ids of the exercises marked done. */
  done: readonly string[];
  /** False when the browser would not store the progress, so it is lost when the page closes. */
  saved: boolean;
  mark(id: string, checked: boolean): void;
  reset(): void;
}

/** The exercises marked done, remembered in this browser. */
export function useProgress(validIds: readonly string[]): GuideProgress {
  const [storage] = useState(browserStorage);
  const [done, setDone] = useState<readonly string[]>(() => loadProgress(storage, validIds));
  const [saved, setSaved] = useState(storage !== undefined);

  const mark = (id: string, checked: boolean): void => {
    const next = toggleDone(done, id, checked, validIds);
    setDone(next);
    setSaved(saveProgress(storage, next));
  };
  const reset = (): void => {
    setDone([]);
    setSaved(resetProgress(storage));
  };
  return { done, saved, mark, reset };
}
