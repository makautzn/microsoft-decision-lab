import { useEffect, useRef } from 'react';

const QUIET_MS = 600;

/**
 * Has a screen reader say `text` once it has stopped changing for a moment, so dragging a slider is not read
 * out step by step. The first text for a `scope` (a different run, say) is the starting point and is not
 * announced, and neither is a text that goes back to where it was.
 */
export function useSettledAnnouncement(
  scope: string,
  text: string | null,
  announce: (message: string) => void,
): void {
  const spoken = useRef<{ scope: string; text: string | null } | null>(null);

  useEffect(() => {
    const previous = spoken.current;
    if (previous === null || previous.scope !== scope) {
      spoken.current = { scope, text };
      return undefined;
    }
    if (text === null || text === previous.text) return undefined;
    const timer = window.setTimeout(() => {
      spoken.current = { scope, text };
      announce(text);
    }, QUIET_MS);
    return () => window.clearTimeout(timer);
  }, [scope, text, announce]);
}
