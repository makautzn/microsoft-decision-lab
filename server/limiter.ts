import { labError } from '@shared/index';
import { LabException } from './lab-exception';

export interface Limiter {
  /** Runs `fn` once a slot is free. Slots are granted in arrival order. */
  run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<{ value: T; queuedMs: number }>;
  readonly active: number;
  readonly queued: number;
}

const cancelled = () =>
  new LabException(labError('cancelled', 'The request was cancelled before it started.'));

export function createLimiter(max: number): Limiter {
  const limit = Math.max(1, Math.floor(max));
  const waiters: Array<() => void> = [];
  let active = 0;

  const release = () => {
    const next = waiters.shift();
    if (next) next();
    else active -= 1;
  };

  return {
    async run<T>(fn: () => Promise<T>, signal?: AbortSignal) {
      if (signal?.aborted) throw cancelled();
      const enqueuedAt = performance.now();

      if (active < limit) {
        active += 1;
      } else {
        await new Promise<void>((resolve, reject) => {
          const grant = () => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
          };
          const onAbort = () => {
            const index = waiters.indexOf(grant);
            if (index !== -1) waiters.splice(index, 1);
            reject(cancelled());
          };
          waiters.push(grant);
          signal?.addEventListener('abort', onAbort, { once: true });
        });
      }

      // A granted slot is handed over without freeing it, so `active` stays accurate.
      const queuedMs = Math.round(performance.now() - enqueuedAt);
      if (signal?.aborted) {
        release();
        throw cancelled();
      }
      try {
        return { value: await fn(), queuedMs };
      } finally {
        release();
      }
    },
    get active() {
      return active;
    },
    get queued() {
      return waiters.length;
    },
  };
}
