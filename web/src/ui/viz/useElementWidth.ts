import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

interface Watch<T extends HTMLElement> {
  element: T;
  observer: ResizeObserver;
}

/**
 * The width of an element in whole pixels, kept up to date with a ResizeObserver.
 * `fallback` is returned until the element has been measured, and for good where there is no
 * ResizeObserver (server rendering, tests). Changes below one pixel are ignored so that a layout
 * which depends on the width cannot feed back into it.
 */
export function useElementWidth<T extends HTMLElement>(
  fallback = 640,
): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const watch = useRef<Watch<T> | null>(null);
  const [width, setWidth] = useState(fallback);

  // Runs after every render so that an element which mounts later, or is replaced, is picked up too.
  useLayoutEffect(() => {
    const element = ref.current;
    if (watch.current?.element === element) return;
    watch.current?.observer.disconnect();
    watch.current = null;
    if (!element || typeof ResizeObserver === 'undefined') return;

    const update = (measured: number): void => {
      if (!(measured > 0)) return;
      setWidth((current) => (Math.abs(measured - current) < 1 ? current : Math.round(measured)));
    };
    update(element.clientWidth);
    const observer = new ResizeObserver((entries) => {
      const latest = entries[entries.length - 1];
      if (latest) update(latest.contentRect.width);
    });
    observer.observe(element);
    watch.current = { element, observer };
  });

  useLayoutEffect(
    () => () => {
      watch.current?.observer.disconnect();
      watch.current = null;
    },
    [],
  );

  return [ref, width];
}
