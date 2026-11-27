import { describe, expect, it } from 'vitest';
import { runPool, type PoolClock } from '../../web/src/lib/pool';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Time moves only when something sleeps, and only after the work already queued has run. */
function fakeClock(): PoolClock & { time: number } {
  const clock = {
    time: 0,
    now: () => clock.time,
    async sleep(ms: number, signal?: AbortSignal): Promise<void> {
      await tick();
      if (signal?.aborted) throw new Error('aborted');
      clock.time += ms;
    },
  };
  return clock;
}

describe('runPool', () => {
  it('never runs more workers than the cap, and returns results in item order', async () => {
    let active = 0;
    let peak = 0;
    const { results, started, end } = await runPool(
      [1, 2, 3, 4, 5, 6, 7, 8],
      async (n) => {
        active += 1;
        peak = Math.max(peak, active);
        await tick();
        active -= 1;
        return n * 2;
      },
      { concurrency: 3 },
    );
    expect(peak).toBe(3);
    expect(results).toEqual([2, 4, 6, 8, 10, 12, 14, 16]);
    expect(started).toBe(8);
    expect(end).toBe('completed');
  });

  it('treats a cap below one as one, and copes with no items', async () => {
    expect(await runPool([], async () => 1, { concurrency: 0 })).toEqual({
      results: [],
      started: 0,
      end: 'completed',
    });
    let active = 0;
    let peak = 0;
    await runPool(
      [1, 2, 3],
      async () => {
        active += 1;
        peak = Math.max(peak, active);
        await tick();
        active -= 1;
      },
      { concurrency: Number.NaN },
    );
    expect(peak).toBe(1);
  });

  it('stops starting items once aborted, and lets the running ones finish', async () => {
    const controller = new AbortController();
    const begun: number[] = [];
    const result = await runPool(
      [0, 1, 2, 3, 4, 5],
      async (n) => {
        begun.push(n);
        if (n === 1) controller.abort();
        await tick();
        return n;
      },
      { concurrency: 2, signal: controller.signal },
    );
    expect(begun).toEqual([0, 1]);
    expect(result.end).toBe('aborted');
    expect(result.started).toBe(2);
    expect(result.results).toEqual([0, 1, undefined, undefined, undefined, undefined]);
  });

  it('halts when shouldStop says so', async () => {
    let done = 0;
    const result = await runPool(
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      async () => {
        await tick();
        done += 1;
      },
      { concurrency: 1, shouldStop: () => done >= 3 },
    );
    expect(result.end).toBe('halted');
    expect(result.started).toBe(3);
  });

  it('spaces starts to the per-minute allowance', async () => {
    const clock = fakeClock();
    const startTimes: number[] = [];
    const result = await runPool(
      [0, 1, 2, 3, 4],
      async () => {
        startTimes.push(clock.now());
      },
      { concurrency: 5, requestsPerMinute: 2, clock },
    );
    expect(startTimes).toEqual([0, 0, 60_000, 60_000, 120_000]);
    expect(result.end).toBe('completed');
  });

  it('stops waiting for a slot when aborted', async () => {
    const controller = new AbortController();
    const blocking: PoolClock = {
      now: () => 0,
      sleep: (_ms, signal) =>
        new Promise((_resolve, reject) => {
          if (signal?.aborted) {
            reject(new Error('aborted'));
            return;
          }
          signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        }),
    };
    const begun: number[] = [];
    const pending = runPool(
      [0, 1, 2, 3],
      async (n) => {
        begun.push(n);
      },
      { concurrency: 4, requestsPerMinute: 1, clock: blocking, signal: controller.signal },
    );
    await tick();
    controller.abort();
    const result = await pending;
    expect(begun).toEqual([0]);
    expect(result.end).toBe('aborted');
  });

  it('rethrows a worker failure after the running items finish', async () => {
    const finished: number[] = [];
    await expect(
      runPool(
        [0, 1, 2, 3],
        async (n) => {
          if (n === 1) throw new Error('boom');
          await tick();
          finished.push(n);
        },
        { concurrency: 2 },
      ),
    ).rejects.toThrow('boom');
    expect(finished).toEqual([0]);
  });
});
