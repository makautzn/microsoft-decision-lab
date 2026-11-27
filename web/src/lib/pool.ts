/**
 * A small pool for batch work: run a worker over many items with a cap on how many run at once, an optional
 * cap on how many may start per minute, and clean stopping. Evaluate, Robustness, Pipeline and Hybrid all use it.
 *
 * - Items start in order. An item that has started always finishes; stopping only prevents new starts.
 * - `results[i]` holds the worker's value for item i, or `undefined` when item i never started.
 * - A worker should report failures in its return value. If one throws anyway, the pool stops starting
 *   items, lets the running ones finish and then rethrows the first error.
 */

export interface PoolClock {
  now(): number;
  /** Resolves after `ms`. Rejects when `signal` aborts first. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export interface PoolOptions {
  /** Most workers running at once. Values below 1 count as 1. */
  concurrency: number;
  /** Starts at most this many items in any 60 seconds. Unset or 0 means no limit. */
  requestsPerMinute?: number;
  signal?: AbortSignal;
  /** Checked before each start. Returning true stops further starts, for example when a budget is spent. */
  shouldStop?: () => boolean;
  /** Replaced in tests. */
  clock?: PoolClock;
}

export type PoolEnd = 'completed' | 'aborted' | 'halted';

export interface PoolResult<R> {
  results: (R | undefined)[];
  /** How many items started. */
  started: number;
  /** `aborted` when the signal fired, `halted` when `shouldStop` returned true, otherwise `completed`. */
  end: PoolEnd;
}

const WINDOW_MS = 60_000;

function abortError(): Error {
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

export const realClock: PoolClock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(abortError());
        return;
      }
      const onAbort = (): void => {
        clearTimeout(timer);
        reject(abortError());
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      signal?.addEventListener('abort', onAbort, { once: true });
    }),
};

interface PoolRun {
  started: number;
  end: PoolEnd;
  failed: boolean;
  error: unknown;
}

export async function runPool<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => Promise<R>,
  options: PoolOptions,
): Promise<PoolResult<R>> {
  const { signal, shouldStop } = options;
  const clock = options.clock ?? realClock;
  const concurrency = Math.max(1, Math.floor(options.concurrency) || 1);
  const perMinute =
    options.requestsPerMinute && options.requestsPerMinute > 0
      ? Math.floor(options.requestsPerMinute)
      : 0;

  const results: (R | undefined)[] = new Array<R | undefined>(items.length).fill(undefined);
  const starts: number[] = [];
  const run: PoolRun = { started: 0, end: 'completed', failed: false, error: undefined };
  let next = 0;
  let gate: Promise<void> = Promise.resolve();

  /** Waits, one caller at a time and in call order, until a start fits in the per-minute allowance. */
  const waitForSlot = (): Promise<void> => {
    if (perMinute === 0) return Promise.resolve();
    const turn = gate.then(async () => {
      for (;;) {
        const now = clock.now();
        while (starts.length > 0 && now - (starts[0] ?? now) >= WINDOW_MS) starts.shift();
        if (starts.length < perMinute) {
          starts.push(now);
          return;
        }
        await clock.sleep((starts[0] ?? now) + WINDOW_MS - now, signal);
      }
    });
    gate = turn.then(
      () => undefined,
      () => undefined,
    );
    return turn;
  };

  const stopped = (): boolean => {
    if (run.failed) return true;
    if (signal?.aborted) {
      run.end = 'aborted';
      return true;
    }
    if (shouldStop?.()) {
      if (run.end === 'completed') run.end = 'halted';
      return true;
    }
    return false;
  };

  async function lane(): Promise<void> {
    for (;;) {
      if (stopped() || next >= items.length) return;
      const index = next;
      next += 1;
      try {
        await waitForSlot();
      } catch {
        run.end = 'aborted';
        return;
      }
      if (stopped()) return;
      run.started += 1;
      try {
        results[index] = await worker(items[index] as T, index);
      } catch (error) {
        if (!run.failed) {
          run.failed = true;
          run.error = error;
        }
        return;
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(items.length, 1)) }, () => lane()),
  );
  if (run.failed) throw run.error;
  return { results, started: run.started, end: run.end };
}
