import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { DecisionRequest } from '@shared/index';
import type { SendOutcome } from '../../scripts/recording/capture';
import {
  fileNameFor,
  readEntries,
  readSampleFolder,
  writeEntries,
} from '../../scripts/recording/files';
import { pendingJobs, runRecording, type RecordRunInput } from '../../scripts/recording/run';
import { makeScratchDir, removeScratchDir } from '../server/helpers';
import { RECORDED_AT, at, entryFor, jobFor, jobsFor, rawAnswer } from './record-fixtures';

const scratches: string[] = [];
const scratch = (): string => {
  const dir = makeScratchDir();
  scratches.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of scratches.splice(0)) removeScratchDir(dir);
});

const fixedNow = (): Date => new Date(RECORDED_AT);

const succeeded = (noul = 0.5): SendOutcome => ({
  ok: true,
  raw: rawAnswer(noul),
  upstreamMs: 12,
  responseModel: 'microsoft-decision-1.1',
  warnings: [],
});

/** A `send` that remembers the state of every request it gets. */
function sender(outcome: (state: string, call: number) => SendOutcome = () => succeeded()) {
  const sent: string[] = [];
  const send: RecordRunInput['send'] = (request: DecisionRequest) => {
    const state = typeof request.state === 'string' ? request.state : JSON.stringify(request.state);
    sent.push(state);
    return Promise.resolve(outcome(state, sent.length));
  };
  return { send, sent };
}

const lines = (file: string): string[] => readEntries(file).entries.map((entry) => entry.key);

describe('recording files', () => {
  it('names a file after its scenario', () => {
    expect(fileNameFor('f1-order-risk-at-booking')).toBe('f1-order-risk-at-booking.jsonl');
  });

  describe('writeEntries', () => {
    const pair = jobsFor('a', 2);
    const a = at(pair, 0);
    const b = at(pair, 1);

    it('writes one line per recording, makes the folders and leaves no temporary file behind', () => {
      const file = path.join(scratch(), 'deep', 'er', 'a.jsonl');

      expect(writeEntries(file, [entryFor(a), entryFor(b)])).toBe('written');

      expect(fs.readFileSync(file, 'utf8')).toBe(
        `${JSON.stringify(entryFor(a))}\n${JSON.stringify(entryFor(b))}\n`,
      );
      expect(fs.existsSync(`${file}.part`)).toBe(false);
    });

    it('leaves a file alone when its content would not change', () => {
      const file = path.join(scratch(), 'a.jsonl');
      writeEntries(file, [entryFor(a)]);
      const past = new Date('2020-01-01T00:00:00.000Z');
      fs.utimesSync(file, past, past);

      expect(writeEntries(file, [entryFor(a)])).toBe('unchanged');

      expect(fs.statSync(file).mtime.getTime()).toBe(past.getTime());
    });

    it('rewrites a file whose content changes', () => {
      const file = path.join(scratch(), 'a.jsonl');
      writeEntries(file, [entryFor(a, 0.1)]);

      expect(writeEntries(file, [entryFor(a, 0.9)])).toBe('written');

      expect(readEntries(file).entries.map((entry) => entry.raw)).toEqual([rawAnswer(0.9)]);
    });

    it('makes no file and no folder for nothing', () => {
      const folder = path.join(scratch(), 'samples');
      const file = path.join(folder, 'a.jsonl');

      expect(writeEntries(file, [])).toBe('empty');
      expect(writeEntries(file, [], true)).toBe('empty');

      expect(fs.existsSync(folder)).toBe(false);
    });

    it('keeps an existing file when there is nothing to write, unless it is asked to remove it', () => {
      const file = path.join(scratch(), 'a.jsonl');
      writeEntries(file, [entryFor(a)]);

      expect(writeEntries(file, [])).toBe('empty');
      expect(fs.existsSync(file)).toBe(true);

      expect(writeEntries(file, [], true)).toBe('removed');
      expect(fs.existsSync(file)).toBe(false);
    });
  });

  describe('readEntries', () => {
    const pair = jobsFor('a', 2);
    const a = at(pair, 0);
    const b = at(pair, 1);

    it('reads nothing from a file that is not there', () => {
      expect(readEntries(path.join(scratch(), 'missing.jsonl'))).toEqual({
        entries: [],
        skipped: 0,
      });
    });

    it('reads a file written on Windows, skipping what is not a recording and counting it', () => {
      const file = path.join(scratch(), 'a.jsonl');
      const first = entryFor(a);
      const second = entryFor(b);
      const text = [
        JSON.stringify(first),
        '',
        'not json',
        JSON.stringify({ ...second, v: 2 }),
        JSON.stringify(second),
        '   ',
      ].join('\r\n');
      fs.writeFileSync(file, `\uFEFF${text}\r\n`, 'utf8');

      expect(readEntries(file)).toEqual({ entries: [first, second], skipped: 2 });
    });
  });

  describe('readSampleFolder', () => {
    const job = jobFor('a', 1);

    const putIn = (dir: string, name: string, noul: number): void => {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, name), `${JSON.stringify(entryFor(job, noul))}\n`, 'utf8');
    };

    it('lets the later file win, as the server does', () => {
      const dir = path.join(scratch(), 'samples');
      putIn(dir, 'a.jsonl', 0.1);
      putIn(dir, 'b.jsonl', 0.9);

      const found = readSampleFolder(dir);

      expect(found.size).toBe(1);
      expect(found.get(job.key)?.raw).toEqual(rawAnswer(0.9));
    });

    it('ignores files that are not .jsonl, including a half-written one', () => {
      const dir = path.join(scratch(), 'samples');
      putIn(dir, 'notes.txt', 0.1);
      putIn(dir, 'a.jsonl.part', 0.1);

      expect(readSampleFolder(dir).size).toBe(0);
    });

    it('reads an upper-case extension', () => {
      const dir = path.join(scratch(), 'samples');
      putIn(dir, 'X.JSONL', 0.3);

      expect(readSampleFolder(dir).get(job.key)?.raw).toEqual(rawAnswer(0.3));
    });

    it('finds nothing in a folder that is not there', () => {
      expect(readSampleFolder(path.join(scratch(), 'nowhere')).size).toBe(0);
    });
  });
});

describe('pendingJobs', () => {
  it('sends everything when nothing is recorded yet', () => {
    const jobs = jobsFor('a', 3);

    expect(pendingJobs(jobs, path.join(scratch(), 'samples'), false)).toEqual({
      todo: jobs,
      alreadyRecorded: 0,
    });
  });

  it('leaves out what any file in the folder already holds', () => {
    const dir = path.join(scratch(), 'samples');
    const jobs = jobsFor('a', 3);
    writeEntries(path.join(dir, 'elsewhere.jsonl'), [entryFor(at(jobs, 1))]);

    const pending = pendingJobs(jobs, dir, false);

    expect(pending.todo.map((job) => job.key)).toEqual([at(jobs, 0).key, at(jobs, 2).key]);
    expect(pending.alreadyRecorded).toBe(1);
  });

  it('sends everything again when forced', () => {
    const dir = path.join(scratch(), 'samples');
    const jobs = jobsFor('a', 3);
    writeEntries(
      path.join(dir, 'a.jsonl'),
      jobs.map((job) => entryFor(job)),
    );

    expect(pendingJobs(jobs, dir, true)).toEqual({ todo: jobs, alreadyRecorded: 0 });
  });
});

describe('runRecording', () => {
  const run = (
    samplesDir: string,
    jobs: RecordRunInput['jobs'],
    send: RecordRunInput['send'],
    extra: Partial<RecordRunInput> = {},
  ) =>
    runRecording({
      samplesDir,
      jobs,
      send,
      concurrency: 1,
      force: false,
      prune: false,
      now: fixedNow,
      ...extra,
    });

  it('writes one file per scenario, in the order of the requests', async () => {
    const samplesDir = path.join(scratch(), 'samples');
    const jobs = [...jobsFor('a', 3), ...jobsFor('b', 2)];
    const { send, sent } = sender();

    const result = await run(samplesDir, jobs, send, { concurrency: 2 });

    expect(sent).toHaveLength(5);
    expect(result).toMatchObject({
      requested: 5,
      alreadyRecorded: 0,
      recorded: 5,
      missing: 0,
      stop: null,
      failures: [],
      warnings: [],
    });
    expect(result.files).toEqual([
      {
        scenarioId: 'a',
        file: path.join(samplesDir, 'a.jsonl'),
        status: 'written',
        requested: 3,
        recorded: 3,
        total: 3,
      },
      {
        scenarioId: 'b',
        file: path.join(samplesDir, 'b.jsonl'),
        status: 'written',
        requested: 2,
        recorded: 2,
        total: 2,
      },
    ]);
    expect(lines(path.join(samplesDir, 'a.jsonl'))).toEqual(jobsFor('a', 3).map((job) => job.key));
    expect(lines(path.join(samplesDir, 'b.jsonl'))).toEqual(jobsFor('b', 2).map((job) => job.key));
  });

  it('keeps what it got when a request fails, and the next run sends only what is missing', async () => {
    const samplesDir = path.join(scratch(), 'samples');
    const jobs = jobsFor('a', 3);

    const first = sender((state) =>
      state === 'Order a-2'
        ? { ok: false, code: 'timeout', message: 'No answer in time.' }
        : succeeded(),
    );
    const firstRun = await run(samplesDir, jobs, first.send);

    expect(firstRun.recorded).toBe(2);
    expect(firstRun.missing).toBe(1);
    expect(firstRun.failures.map((failure) => failure.code)).toEqual(['timeout']);
    expect(lines(path.join(samplesDir, 'a.jsonl'))).toEqual([at(jobs, 0).key, at(jobs, 2).key]);

    const second = sender();
    const later = new Date('2025-06-07T08:09:10.000Z');
    const secondRun = await run(samplesDir, jobs, second.send, { now: () => later });

    expect(second.sent).toEqual(['Order a-2']);
    expect(secondRun).toMatchObject({
      requested: 3,
      alreadyRecorded: 2,
      recorded: 1,
      missing: 0,
      failures: [],
    });
    const entries = readEntries(path.join(samplesDir, 'a.jsonl')).entries;
    expect(entries.map((entry) => entry.key)).toEqual(jobs.map((job) => job.key));
    expect(entries.map((entry) => entry.recordedAt)).toEqual([
      RECORDED_AT,
      later.toISOString(),
      RECORDED_AT,
    ]);
  });

  it('sends requests that are already recorded again when forced, and replaces the answers', async () => {
    const samplesDir = path.join(scratch(), 'samples');
    const jobs = jobsFor('a', 3);
    await run(samplesDir, jobs, sender(() => succeeded(0.2)).send);

    const again = sender(() => succeeded(0.8));
    const result = await run(samplesDir, jobs, again.send, { force: true });

    expect(again.sent).toHaveLength(3);
    expect(result).toMatchObject({ alreadyRecorded: 0, recorded: 3 });
    expect(result.files.map((file) => file.status)).toEqual(['written']);
    expect(readEntries(path.join(samplesDir, 'a.jsonl')).entries.map((entry) => entry.raw)).toEqual(
      [rawAnswer(0.8), rawAnswer(0.8), rawAnswer(0.8)],
    );
  });

  it('leaves the files untouched when a forced run brings back the same answers', async () => {
    const samplesDir = path.join(scratch(), 'samples');
    const jobs = [...jobsFor('a', 2), ...jobsFor('b', 2)];
    await run(samplesDir, jobs, sender().send);

    const result = await run(samplesDir, jobs, sender().send, { force: true });

    expect(result.files.map((file) => file.status)).toEqual(['unchanged', 'unchanged']);
  });

  it('keeps what it captured when it stops on an error that keeps coming back, and continues next time', async () => {
    const samplesDir = path.join(scratch(), 'samples');
    const jobs = jobsFor('a', 8);

    const broken = sender((_state, call) =>
      call <= 2 ? succeeded() : { ok: false, code: 'unauthorized', message: 'Access denied.' },
    );
    const stopped = await run(samplesDir, jobs, broken.send);

    expect(stopped.stop).toBe('fatal');
    expect(stopped.recorded).toBe(2);
    expect(stopped.missing).toBe(6);
    expect(broken.sent).toHaveLength(7);
    expect(lines(path.join(samplesDir, 'a.jsonl'))).toEqual(jobs.slice(0, 2).map((job) => job.key));

    const fixed = sender();
    const finished = await run(samplesDir, jobs, fixed.send);

    expect(fixed.sent).toHaveLength(6);
    expect(finished).toMatchObject({ alreadyRecorded: 2, recorded: 6, missing: 0, stop: null });
  });

  it('makes no file for a scenario whose requests all failed', async () => {
    const samplesDir = path.join(scratch(), 'samples');
    const { send } = sender(() => ({
      ok: false,
      code: 'unprocessable',
      message: 'The state is not valid.',
    }));

    const result = await run(samplesDir, jobsFor('a', 2), send);

    expect(result.files).toEqual([
      {
        scenarioId: 'a',
        file: path.join(samplesDir, 'a.jsonl'),
        status: 'empty',
        requested: 2,
        recorded: 0,
        total: 0,
      },
    ]);
    expect(result.missing).toBe(2);
    expect(fs.existsSync(samplesDir)).toBe(false);
  });

  it('reports progress against what it has to send, not against everything', async () => {
    const samplesDir = path.join(scratch(), 'samples');
    const jobs = jobsFor('a', 4);
    await run(samplesDir, jobs.slice(0, 3), sender().send);
    const totals: number[] = [];

    await run(samplesDir, jobs, sender().send, {
      onProgress: (progress) => totals.push(progress.total),
    });

    expect(totals).toEqual([1]);
  });

  describe('recordings that no request asks for any more', () => {
    it('keeps them when a run asks for fewer requests', async () => {
      const samplesDir = path.join(scratch(), 'samples');
      const jobs = jobsFor('a', 4);
      await run(samplesDir, jobs, sender().send);

      const result = await run(samplesDir, jobs.slice(0, 2), sender().send);

      expect(result.files.map((file) => file.status)).toEqual(['unchanged']);
      expect(lines(path.join(samplesDir, 'a.jsonl'))).toEqual(jobs.map((job) => job.key));
    });

    it('drops them with --prune', async () => {
      const samplesDir = path.join(scratch(), 'samples');
      const jobs = jobsFor('a', 4);
      await run(samplesDir, jobs, sender().send);

      const result = await run(samplesDir, jobs.slice(0, 2), sender().send, { prune: true });

      expect(result.files).toMatchObject([{ status: 'written', total: 2 }]);
      expect(lines(path.join(samplesDir, 'a.jsonl'))).toEqual(
        jobs.slice(0, 2).map((job) => job.key),
      );
    });

    it('removes a file that --prune leaves empty, and keeps it without --prune', async () => {
      const samplesDir = path.join(scratch(), 'samples');
      const file = path.join(samplesDir, 'a.jsonl');
      await run(samplesDir, jobsFor('a', 2), sender().send);
      const refused = sender(() => ({
        ok: false,
        code: 'unprocessable',
        message: 'The state is not valid.',
      }));
      const replacement = [jobFor('a', 9)];

      const kept = await run(samplesDir, replacement, refused.send);
      expect(kept.files.map((entry) => entry.status)).toEqual(['unchanged']);
      expect(fs.existsSync(file)).toBe(true);

      const pruned = await run(samplesDir, replacement, refused.send, { prune: true });
      expect(pruned.files.map((entry) => entry.status)).toEqual(['removed']);
      expect(fs.existsSync(file)).toBe(false);
    });
  });
});
