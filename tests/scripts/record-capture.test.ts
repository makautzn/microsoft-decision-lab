import { describe, expect, it } from 'vitest';
import type { DecisionRequest } from '@shared/index';
import {
  DEFAULT_FATAL_STREAK,
  FATAL_CODES,
  capture,
  mergeEntries,
  type CaptureProgress,
  type SendFailure,
  type SendOutcome,
  type SendSuccess,
} from '../../scripts/recording/capture';
import { RECORDED_AT, at, entryFor, jobFor, jobsFor, rawAnswer } from './record-fixtures';

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const fixedNow = (): Date => new Date(RECORDED_AT);

const ok = (noul = 0.5, extra: Partial<SendSuccess> = {}): SendSuccess => ({
  ok: true,
  raw: rawAnswer(noul),
  upstreamMs: 12,
  responseModel: 'microsoft-decision-1.1',
  warnings: [],
  ...extra,
});

const failed = (code: string, message = `${code} happened`): SendFailure => ({
  ok: false,
  code,
  message,
});

/** Answers each call from a list, one outcome per call, in the order the calls come in. */
const script = (outcomes: readonly SendOutcome[]) => {
  let calls = 0;
  return {
    send: (): Promise<SendOutcome> => {
      const outcome = outcomes[calls] ?? failed('internal', 'The script ran out of outcomes.');
      calls += 1;
      return Promise.resolve(outcome);
    },
    calls: (): number => calls,
  };
};

describe('capture', () => {
  it('stores every answer with the request it belongs to', async () => {
    const jobs = jobsFor('a', 2);
    const sent: DecisionRequest[] = [];

    const result = await capture({
      jobs,
      concurrency: 1,
      now: fixedNow,
      send: (request) => {
        sent.push(request);
        return Promise.resolve(ok(0.25));
      },
    });

    expect(sent).toEqual(jobs.map((job) => job.request));
    expect(result.stop).toBeNull();
    expect(result.attempted).toBe(2);
    expect([...result.entries.keys()]).toEqual(jobs.map((job) => job.key));
    expect(result.entries.get(at(jobs, 0).key)).toEqual(entryFor(at(jobs, 0), 0.25));
  });

  it('reports failures in plan order even when the requests finish out of order', async () => {
    const jobs = jobsFor('a', 3);
    const delays = [30, 10, 0];

    const result = await capture({
      jobs,
      concurrency: 3,
      send: async (request) => {
        const index = jobs.findIndex((job) => job.request === request);
        await pause(delays[index] ?? 0);
        return failed('timeout', `Request ${index}`);
      },
    });

    expect(result.failures.map((failure) => failure.message)).toEqual([
      'Request 0',
      'Request 1',
      'Request 2',
    ]);
    expect(result.failures.map((failure) => failure.job.key)).toEqual(jobs.map((job) => job.key));
    expect(result.stop).toBeNull();
  });

  it('stops after the same unfixable error comes back five times in a row, and sends nothing more', async () => {
    const jobs = jobsFor('a', 20);
    const outcomes = script(jobs.map(() => failed('unauthorized')));

    const result = await capture({ jobs, concurrency: 1, send: outcomes.send });

    expect(result.stop).toBe('fatal');
    expect(result.attempted).toBe(DEFAULT_FATAL_STREAK);
    expect(outcomes.calls()).toBe(DEFAULT_FATAL_STREAK);
    expect(result.failures).toHaveLength(DEFAULT_FATAL_STREAK);
    expect(result.entries.size).toBe(0);
  });

  it('lets the caller choose how many errors in a row end the run', async () => {
    const outcomes = script(jobsFor('a', 6).map(() => failed('forbidden')));

    const result = await capture({
      jobs: jobsFor('a', 6),
      concurrency: 1,
      send: outcomes.send,
      fatalStreak: 2,
    });

    expect(result.stop).toBe('fatal');
    expect(result.attempted).toBe(2);
  });

  it('starts counting again after a different failure or an answer', async () => {
    const outcomes = script([
      failed('unauthorized'),
      failed('unauthorized'),
      failed('timeout'),
      failed('unauthorized'),
      failed('unauthorized'),
      ok(),
    ]);

    const result = await capture({
      jobs: jobsFor('a', 6),
      concurrency: 1,
      send: outcomes.send,
      fatalStreak: 3,
    });

    expect(result.stop).toBeNull();
    expect(result.attempted).toBe(6);
    expect(result.failures).toHaveLength(5);
    expect(result.entries.size).toBe(1);
  });

  it('keeps going through errors that only affect one request', async () => {
    const jobs = jobsFor('a', 12);
    const outcomes = script(
      jobs.map((_job, index) => (index % 2 === 0 ? failed('unprocessable') : ok())),
    );

    const result = await capture({ jobs, concurrency: 1, send: outcomes.send });

    expect(result.stop).toBeNull();
    expect(result.failures).toHaveLength(6);
    expect(result.entries.size).toBe(6);
  });

  it('stops a run with several requests in flight, without sending everything', async () => {
    const jobs = jobsFor('a', 30);
    const outcomes = script(jobs.map(() => failed('unauthorized')));

    const result = await capture({ jobs, concurrency: 3, send: outcomes.send, fatalStreak: 3 });

    expect(result.stop).toBe('fatal');
    expect(result.attempted).toBeLessThan(jobs.length);
    expect(outcomes.calls()).toBeLessThan(jobs.length);
  });

  it('knows which errors repeat for every request', () => {
    for (const code of [
      'unauthorized',
      'forbidden',
      'not_found',
      'credential_unavailable',
      'not_configured',
      'endpoint_rejected',
    ]) {
      expect(FATAL_CODES.has(code)).toBe(true);
    }
    for (const code of [
      'timeout',
      'rate_limited',
      'upstream_error',
      'unprocessable',
      'invalid_response',
      'network',
    ]) {
      expect(FATAL_CODES.has(code)).toBe(false);
    }
  });

  it('treats a cancelled request as neither a failure nor an attempt', async () => {
    const controller = new AbortController();
    const seen: boolean[] = [];

    const result = await capture({
      jobs: jobsFor('a', 4),
      concurrency: 1,
      signal: controller.signal,
      send: (_request, signal) => {
        controller.abort();
        seen.push(signal.aborted);
        return Promise.resolve(failed('cancelled', 'Stopped.'));
      },
    });

    expect(seen).toEqual([true]);
    expect(result.stop).toBe('cancelled');
    expect(result.attempted).toBe(0);
    expect(result.failures).toEqual([]);
  });

  it('keeps what was captured before the run was cancelled', async () => {
    const controller = new AbortController();
    let calls = 0;

    const result = await capture({
      jobs: jobsFor('a', 3),
      concurrency: 1,
      signal: controller.signal,
      send: () => {
        calls += 1;
        if (calls === 1) return Promise.resolve(ok());
        controller.abort();
        return Promise.resolve(failed('cancelled', 'Stopped.'));
      },
    });

    expect(result.entries.size).toBe(1);
    expect(result.attempted).toBe(1);
    expect(result.stop).toBe('cancelled');
    expect(calls).toBe(2);
  });

  it('sends nothing when it is cancelled before it starts', async () => {
    const controller = new AbortController();
    controller.abort();
    const outcomes = script([ok()]);

    const result = await capture({
      jobs: jobsFor('a', 2),
      concurrency: 2,
      signal: controller.signal,
      send: outcomes.send,
    });

    expect(outcomes.calls()).toBe(0);
    expect(result.attempted).toBe(0);
    expect(result.stop).toBe('cancelled');
  });

  it('reports progress after each request, counting recorded and failed', async () => {
    const progress: CaptureProgress[] = [];
    const outcomes = script([ok(), failed('timeout'), ok()]);

    await capture({
      jobs: jobsFor('a', 3),
      concurrency: 1,
      send: outcomes.send,
      onProgress: (value) => progress.push(value),
    });

    expect(progress).toEqual([
      { done: 1, total: 3, recorded: 1, failed: 0 },
      { done: 2, total: 3, recorded: 1, failed: 1 },
      { done: 3, total: 3, recorded: 2, failed: 1 },
    ]);
  });

  it('records an answer that comes with a warning and reports the warning in plan order', async () => {
    const jobs = jobsFor('a', 3);
    const outcomes = script([
      ok(),
      ok(0.5, { warnings: ['An option the question does not list.'] }),
      ok(),
    ]);

    const result = await capture({ jobs, concurrency: 1, send: outcomes.send });

    expect(result.warnings).toEqual([
      { job: at(jobs, 1), messages: ['An option the question does not list.'] },
    ]);
    expect(result.entries.has(at(jobs, 1).key)).toBe(true);
  });

  it.each([
    [2, 6, 2],
    [0, 4, 1],
    [100, 3, 3],
    [2.9, 6, 2],
  ])(
    'with concurrency %d and %d requests it never has more than %d in flight',
    async (concurrency, count, expectedPeak) => {
      let active = 0;
      let peak = 0;

      const result = await capture({
        jobs: jobsFor('a', count),
        concurrency,
        send: async () => {
          active += 1;
          peak = Math.max(peak, active);
          await pause(5);
          active -= 1;
          return ok();
        },
      });

      expect(peak).toBe(expectedPeak);
      expect(result.entries.size).toBe(count);
    },
  );

  it('has nothing to do for no requests', async () => {
    const outcomes = script([ok()]);

    const result = await capture({ jobs: [], concurrency: 4, send: outcomes.send });

    expect(outcomes.calls()).toBe(0);
    expect(result).toEqual({
      entries: new Map(),
      failures: [],
      warnings: [],
      attempted: 0,
      stop: null,
    });
  });
});

describe('mergeEntries', () => {
  const jobs = jobsFor('a', 3);
  const [first, second, third] = [at(jobs, 0), at(jobs, 1), at(jobs, 2)];
  const noul = (entry: { raw: unknown }): unknown => entry.raw;

  it('puts a fresh answer in place of an old one and keeps the old answers it did not replace', () => {
    const merged = mergeEntries({
      existing: [entryFor(first, 0.1), entryFor(second, 0.2)],
      jobs,
      recorded: new Map([[second.key, entryFor(second, 0.9)]]),
      prune: false,
    });

    expect(merged.entries.map((entry) => entry.key)).toEqual([first.key, second.key]);
    expect(merged.entries.map(noul)).toEqual([rawAnswer(0.1), rawAnswer(0.9)]);
    expect(merged.unrequested).toBe(0);
  });

  it('lists the entries in the order of the requests, not the order of the file', () => {
    const merged = mergeEntries({
      existing: [entryFor(third), entryFor(first), entryFor(second)],
      jobs,
      recorded: new Map(),
      prune: false,
    });

    expect(merged.entries.map((entry) => entry.key)).toEqual([first.key, second.key, third.key]);
  });

  it('keeps answers no request asks for, after the others, unless it is pruning', () => {
    const stray = jobFor('b', 1);
    const existing = [entryFor(stray), entryFor(first)];
    const wanted = [first, second];

    const kept = mergeEntries({ existing, jobs: wanted, recorded: new Map(), prune: false });
    const pruned = mergeEntries({ existing, jobs: wanted, recorded: new Map(), prune: true });

    expect(kept.entries.map((entry) => entry.key)).toEqual([first.key, stray.key]);
    expect(pruned.entries.map((entry) => entry.key)).toEqual([first.key]);
    expect(kept.unrequested).toBe(1);
    expect(pruned.unrequested).toBe(1);
  });

  it('skips requests that have no answer yet', () => {
    const merged = mergeEntries({
      existing: [],
      jobs,
      recorded: new Map([[third.key, entryFor(third)]]),
      prune: false,
    });

    expect(merged.entries.map((entry) => entry.key)).toEqual([third.key]);
  });
});
