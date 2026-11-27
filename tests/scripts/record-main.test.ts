import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DECISION_API_PATH, DEFAULT_ALLOWED_SUFFIXES } from '@shared/index';
import { main, type MainSettings } from '../../scripts/record';
import { USAGE } from '../../scripts/recording/args';
import { readEntries } from '../../scripts/recording/files';
import type { MockDecision } from '../mock/decision-mock';
import {
  capturingLogger,
  labFixture,
  makeScratchDir,
  removeScratchDir,
  successOf,
} from '../server/helpers';
import {
  evaluation,
  fraudQuestion,
  manifestFor,
  orders,
  scenario,
  writeContent,
} from './record-fixtures';

const fx = labFixture();
const scratches: string[] = [];

afterEach(() => {
  for (const dir of scratches.splice(0)) removeScratchDir(dir);
});

type Content = Parameters<typeof writeContent>[1];

/** One scenario with an example and a dataset run: 1 + rowCount requests. */
const contentFor = (rowCount = 6): Content => ({
  scenarios: [scenario('s1', { evaluation })],
  datasets: [{ manifest: manifestFor(rowCount), records: orders(rowCount) }],
});

/** A scratch folder with the lab's content in it, and where the recordings will go. */
function workspace(content: Content = contentFor()) {
  const dir = makeScratchDir();
  scratches.push(dir);
  writeContent(path.join(dir, 'content'), content);
  const recordings = path.join(dir, 'recordings');
  return {
    dir,
    recordings,
    samples: path.join(recordings, 'samples'),
    file: path.join(recordings, 'samples', 's1.jsonl'),
  };
}

const settingsFor = (dir: string, env: Record<string, string | undefined> = {}): MainSettings => ({
  env,
  overrides: {
    port: 0,
    contentDir: path.join(dir, 'content'),
    recordingsDir: path.join(dir, 'recordings'),
    endpointPolicy: { allowedSuffixes: [...DEFAULT_ALLOWED_SUFFIXES], allowLoopback: true },
    retry: { baseMs: 10, maxMs: 100 },
    logger: capturingLogger([]),
  },
});

const connectionEnv = (mock: MockDecision, apiKey = 'test-key'): Record<string, string> => ({
  DECISION_ENDPOINT: mock.url,
  DECISION_DEPLOYMENT: 'decision-dev',
  DECISION_API_KEY: apiKey,
});

interface Outcome {
  code: number;
  out: string;
  err: string;
  warn: string;
}

/** Runs the command, collecting what it prints and the exit code it would give. */
async function runMain(argv: string[], settings: MainSettings): Promise<Outcome> {
  const printed = { log: [] as string[], error: [] as string[], warn: [] as string[] };
  const spies = (['log', 'error', 'warn'] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      printed[method].push(args.map(String).join(' '));
    }),
  );
  try {
    const code = await main(argv, settings);
    return {
      code,
      out: printed.log.join('\n'),
      err: printed.error.join('\n'),
      warn: printed.warn.join('\n'),
    };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

describe('npm run record: arguments and the plan', () => {
  it('prints the usage and does nothing else for --help', async () => {
    const { dir } = workspace();

    const result = await runMain(['--help'], settingsFor(dir));

    expect(result).toEqual({ code: 0, out: USAGE, err: '', warn: '' });
  });

  it('says what is wrong with an argument and shows the usage, with exit code 2', async () => {
    const { dir } = workspace();

    const result = await runMain(['--limit', 'x'], settingsFor(dir));

    expect(result.code).toBe(2);
    expect(result.err).toContain('--limit needs a whole number, not "x".');
    expect(result.err).toContain('Usage: npm run record');
    expect(result.out).toBe('');
  });

  it('names the scenarios it does know when one is not there', async () => {
    const { dir } = workspace();

    const one = await runMain(['--scenario', 'nope'], settingsFor(dir));
    const several = await runMain(['--scenario', 'nope,other'], settingsFor(dir));

    expect(one.code).toBe(2);
    expect(one.err).toBe('No scenario named "nope". The scenarios are: s1.');
    expect(several.err).toBe('No scenario named "nope", "other". The scenarios are: s1.');
  });

  it('shows the plan and what it would cost without a connection, and sends nothing', async () => {
    const { dir, recordings } = workspace();

    const result = await runMain(['--dry-run'], settingsFor(dir));

    expect(result.code).toBe(0);
    expect(result.out).toContain('Recording plan: 7 requests across 1 scenario.');
    expect(result.out).toMatch(/s1\s+7\s+0\s+7/);
    expect(result.out).toContain('To send: 7. About ');
    expect(result.out).toContain('Dry run: nothing was sent. Recordings would be saved to ');
    expect(result.err).toBe('');
    expect(fs.existsSync(recordings)).toBe(false);
  });

  it('counts only the examples with --examples-only, and speaks of one request in the singular', async () => {
    const { dir } = workspace();

    const result = await runMain(['--dry-run', '--examples-only'], settingsFor(dir));

    expect(result.out).toContain('Recording plan: 1 request across 1 scenario.');
  });

  it('keeps only the first rows with --limit', async () => {
    const { dir } = workspace();

    const result = await runMain(['--dry-run', '--limit', '3'], settingsFor(dir));

    expect(result.out).toContain('Recording plan: 4 requests across 1 scenario.');
    expect(result.out).toMatch(/s1\s+4\s+0\s+4/);
  });

  it('plans only the scenarios it is asked for', async () => {
    const { dir } = workspace({
      ...contentFor(),
      scenarios: [scenario('s1', { evaluation }), scenario('s2')],
    });

    const everything = await runMain(['--dry-run'], settingsFor(dir));
    const justOne = await runMain(['--dry-run', '--scenario', 's2'], settingsFor(dir));

    expect(everything.out).toContain('Recording plan: 8 requests across 2 scenarios.');
    expect(everything.out).toMatch(/Total\s+8\s+0\s+8/);
    expect(justOne.out).toContain('Recording plan: 1 request across 1 scenario.');
    expect(justOne.out).not.toContain('s1');
  });

  it('sends a request that two scenarios share once, and says so', async () => {
    const { dir } = workspace({
      ...contentFor(),
      scenarios: [scenario('s1', { evaluation }), scenario('s2', { evaluation })],
    });

    const result = await runMain(['--dry-run'], settingsFor(dir));

    expect(result.out).toContain('Recording plan: 8 requests across 2 scenarios.');
    expect(result.out).toContain('Asked for more than once and sent once: 6.');
  });

  it('says what it had to leave out and exits with 1, even for a dry run', async () => {
    const { dir } = workspace({
      scenarios: [scenario('s1', { evaluation: { ...evaluation, datasetId: 'missing' } })],
    });

    const result = await runMain(['--dry-run'], settingsFor(dir));

    expect(result.code).toBe(1);
    expect(result.out).toContain('Recording plan: 1 request across 1 scenario.');
    expect(result.out).toContain('Left out:');
    expect(result.out).toContain('  s1: Its dataset "missing" could not be loaded');
  });

  it('warns about a scenario file it cannot read and goes on with the others', async () => {
    const { dir } = workspace();
    fs.writeFileSync(path.join(dir, 'content', 'scenarios', 'bad.json'), '{ "id": ', 'utf8');

    const result = await runMain(['--dry-run'], settingsFor(dir));

    expect(result.code).toBe(0);
    expect(result.warn).toContain('Warning: scenarios/bad.json: ');
    expect(result.out).toContain('Recording plan: 7 requests across 1 scenario.');
  });

  it('explains how to connect, and exits with 2, when it has requests to send and no connection', async () => {
    const { dir, recordings } = workspace();

    const result = await runMain([], settingsFor(dir));

    expect(result.code).toBe(2);
    expect(result.err).toContain('There is no connection to record from.');
    expect(result.err).toContain('DECISION_ENDPOINT');
    expect(result.err).toContain('add --dry-run');
    expect(result.out).not.toContain('Recording from');
    expect(fs.existsSync(recordings)).toBe(false);
  });
});

describe('npm run record: recording against a Decision service', () => {
  it('records every request, and Recorded mode then answers them without a connection', async () => {
    const { dir, recordings, file } = workspace();
    const mock = await fx.mock();
    const env = connectionEnv(mock);
    const interruptHandlers = process.listenerCount('SIGINT');

    const first = await runMain([], settingsFor(dir, env));

    expect(first.code).toBe(0);
    expect(first.err).toBe('');
    expect(first.out).toContain('Recording plan: 7 requests across 1 scenario.');
    expect(first.out).toContain(
      `Recording from ${mock.url}${DECISION_API_PATH}, deployment "decision-dev".`,
    );
    expect(first.out).toContain('7 of 7 sent, 7 recorded, 0 failed');
    expect(first.out).toMatch(/Recorded now\s+7\b/);
    expect(first.out).toMatch(/Files\s+1 written, 0 unchanged/);
    expect(first.out).toContain(
      'Switch the lab to Recorded mode to replay them without a connection.',
    );
    expect(mock.calls).toHaveLength(7);
    expect(readEntries(file).skipped).toBe(0);
    expect(readEntries(file).entries).toHaveLength(7);
    expect(process.listenerCount('SIGINT')).toBe(interruptHandlers);

    const lab = await fx.lab({ config: { recordingsDir: recordings, initialMode: 'recorded' } });
    const example = successOf(
      await lab.post('/api/decide', { state: 'Example s1', questions: { fraud: fraudQuestion } }),
    );
    expect(example).toMatchObject({ source: 'recorded', model: { deployment: 'recorded' } });
    const row = successOf(
      await lab.post('/api/decide', {
        state: 'Order o-003: Note 3',
        questions: { fraud: fraudQuestion },
      }),
    );
    expect(row).toMatchObject({ source: 'recorded', model: { deployment: 'recorded' } });
    expect(mock.calls).toHaveLength(7);
  });

  it('does not send what is already recorded, and sends it all again with --force', async () => {
    const { dir } = workspace();
    const mock = await fx.mock();
    const settings = settingsFor(dir, connectionEnv(mock));
    await runMain([], settings);
    expect(mock.calls).toHaveLength(7);

    const second = await runMain([], settings);
    expect(second.code).toBe(0);
    expect(second.out).toContain(
      'Every request already has a recording. Add --force to record them again.',
    );
    expect(mock.calls).toHaveLength(7);

    const planned = await runMain(['--dry-run'], settings);
    expect(planned.out).toMatch(/s1\s+7\s+7\s+0/);
    const plannedForce = await runMain(['--dry-run', '--force'], settings);
    expect(plannedForce.out).toMatch(/s1\s+7\s+0\s+7/);

    const forced = await runMain(['--force'], settings);
    expect(forced.code).toBe(0);
    expect(forced.out).toMatch(/Recorded now\s+7\b/);
    expect(mock.calls).toHaveLength(14);
  });

  it('keeps what it recorded when requests fail, and the next run sends only the ones that are missing', async () => {
    const { dir, file } = workspace();
    const mock = await fx.mock();
    const settings = settingsFor(dir, connectionEnv(mock));
    mock.failNext({
      status: 422,
      body: { error: { code: 'invalid_request', message: 'The state is not valid.' } },
      times: 2,
    });

    const first = await runMain(['--concurrency', '1'], settings);

    expect(first.code).toBe(1);
    expect(first.out).toMatch(/Recorded now\s+5\b/);
    expect(first.out).toMatch(/Failed\s+2\b/);
    expect(first.out).toMatch(/Still missing\s+2\b/);
    expect(first.out).toContain('2 requests failed (unprocessable x2):');
    expect(first.out).toContain(
      'Run the command again to retry only the requests that are still missing.',
    );
    expect(readEntries(file).entries).toHaveLength(5);
    expect(mock.calls).toHaveLength(7);

    const second = await runMain(['--concurrency', '1'], settings);

    expect(second.code).toBe(0);
    expect(second.out).toMatch(/Already recorded\s+5\b/);
    expect(second.out).toMatch(/Recorded now\s+2\b/);
    expect(mock.calls).toHaveLength(9);
    expect(readEntries(file).entries).toHaveLength(7);
  });

  it('stops when every request is refused, instead of sending them all', async () => {
    const { dir, file } = workspace(contentFor(30));
    const mock = await fx.mock({ apiKeys: ['right-key'] });
    const settings = settingsFor(dir, connectionEnv(mock, 'test-key'));

    const result = await runMain(['--concurrency', '1'], settings);

    expect(result.code).toBe(1);
    expect(result.out).toContain('Stopped early because the same error kept coming back');
    expect(result.out).toContain('(unauthorized x5)');
    expect(mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(mock.calls.length).toBeLessThanOrEqual(5);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('drops recordings nothing asks for any more with --prune, and needs no connection to do it', async () => {
    const { dir, file } = workspace();
    const mock = await fx.mock();
    await runMain([], settingsFor(dir, connectionEnv(mock)));
    expect(readEntries(file).entries).toHaveLength(7);
    writeContent(path.join(dir, 'content'), {
      datasets: [{ manifest: manifestFor(3), records: orders(3) }],
    });

    const kept = await runMain([], settingsFor(dir));
    expect(kept.code).toBe(0);
    expect(kept.out).toContain('Every request already has a recording.');
    expect(readEntries(file).entries).toHaveLength(7);

    const pruned = await runMain(['--prune'], settingsFor(dir));
    expect(pruned.code).toBe(0);
    expect(pruned.out).toMatch(/Files\s+1 written, 0 unchanged/);
    expect(readEntries(file).entries).toHaveLength(4);
    expect(mock.calls).toHaveLength(7);
  });
});

describe('npm run record: --concurrency', () => {
  /** The most requests the service had in flight at once while recording 11 requests that each take 40 ms. */
  async function peakWith(argv: string[], extraEnv: Record<string, string> = {}): Promise<number> {
    const { dir } = workspace(contentFor(10));
    const mock = await fx.mock({ latencyMs: 40 });

    const result = await runMain(argv, settingsFor(dir, { ...connectionEnv(mock), ...extraEnv }));

    expect(result.code).toBe(0);
    expect(mock.calls).toHaveLength(11);
    return mock.inFlightPeak;
  }

  it('sends more at once than the lab does for a person using it, when asked to', async () => {
    const peak = await peakWith(['--concurrency', '8']);

    expect(peak).toBeGreaterThan(4);
    expect(peak).toBeLessThanOrEqual(8);
  });

  it('sends as many at once as the lab is set to otherwise', async () => {
    const peak = await peakWith([]);

    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(4);
  });

  it('follows MAX_CONCURRENCY from the environment', async () => {
    const peak = await peakWith([], { MAX_CONCURRENCY: '2' });

    expect(peak).toBeLessThanOrEqual(2);
  });
});
