import { describe, expect, it } from 'vitest';
import { PRICE_PRESETS, estimateRequestInputTokens } from '@shared/index';
import { USAGE, parseRecordArgs, type RecordOptions } from '../../scripts/recording/args';
import type { CaptureFailure, CaptureWarning } from '../../scripts/recording/capture';
import type { RecordJob } from '../../scripts/recording/jobs';
import {
  estimateTokens,
  formatCostLine,
  formatCount,
  formatDuration,
  formatFailures,
  formatPlanTable,
  formatProblems,
  formatSummary,
  formatWarnings,
  plural,
  summarizePlan,
} from '../../scripts/recording/report';
import type { RecordRunResult } from '../../scripts/recording/run';
import { at, jobFor, jobsFor, png } from './record-fixtures';

const parsed = (...argv: string[]): RecordOptions => {
  const result = parseRecordArgs(argv);
  if (!result.ok) throw new Error(`Expected the arguments to be accepted: ${result.message}`);
  return result.options;
};

const rejected = (...argv: string[]): string => {
  const result = parseRecordArgs(argv);
  if (result.ok) throw new Error(`Expected "${argv.join(' ')}" to be rejected.`);
  return result.message;
};

describe('parseRecordArgs', () => {
  it('records everything with no options', () => {
    expect(parsed()).toEqual({
      scenarioIds: undefined,
      rowLimit: undefined,
      examplesOnly: false,
      dryRun: false,
      force: false,
      prune: false,
      concurrency: undefined,
      help: false,
    });
  });

  it('reads every option', () => {
    expect(
      parsed(
        '--scenario',
        'f1',
        '--limit',
        '5',
        '--examples-only',
        '--dry-run',
        '--force',
        '--prune',
        '--concurrency',
        '8',
      ),
    ).toEqual({
      scenarioIds: ['f1'],
      rowLimit: 5,
      examplesOnly: true,
      dryRun: true,
      force: true,
      prune: true,
      concurrency: 8,
      help: false,
    });
  });

  it('takes a value after an equals sign as well', () => {
    const options = parsed('--limit=5', '--concurrency=3', '--scenario=f1');
    expect(options.rowLimit).toBe(5);
    expect(options.concurrency).toBe(3);
    expect(options.scenarioIds).toEqual(['f1']);
  });

  it('collects scenarios from repeated options and comma lists, ignoring spaces and empty entries', () => {
    expect(parsed('--scenario', 'a', '--scenario', 'b,c').scenarioIds).toEqual(['a', 'b', 'c']);
    expect(parsed('--scenario= a , ,b,').scenarioIds).toEqual(['a', 'b']);
    expect(parsed('--scenario', ' a ,b').scenarioIds).toEqual(['a', 'b']);
  });

  it('accepts the smallest and largest counts', () => {
    expect(parsed('--limit', '1').rowLimit).toBe(1);
    expect(parsed('--limit', '100000').rowLimit).toBe(100_000);
    expect(parsed('--concurrency', '1').concurrency).toBe(1);
    expect(parsed('--concurrency', '32').concurrency).toBe(32);
  });

  it.each([
    [['--limit', '0'], '--limit must be between 1 and 100000.'],
    [['--limit', '100001'], '--limit must be between 1 and 100000.'],
    [['--concurrency', '0'], '--concurrency must be between 1 and 32.'],
    [['--concurrency', '33'], '--concurrency must be between 1 and 32.'],
    [['--limit', '1.5'], '--limit needs a whole number, not "1.5".'],
    [['--limit', '-3'], '--limit needs a whole number, not "-3".'],
    [['--limit', 'abc'], '--limit needs a whole number, not "abc".'],
    [['--concurrency', 'x'], '--concurrency needs a whole number, not "x".'],
    [['--limit', '--force'], '--limit needs a whole number, not "--force".'],
    [['--limit'], '--limit needs a number.'],
    [['--limit='], '--limit needs a number.'],
    [['--concurrency'], '--concurrency needs a number.'],
  ])('explains what is wrong with %j', (argv, message) => {
    expect(rejected(...argv)).toBe(message);
  });

  it.each([[['--scenario']], [['--scenario', '']], [['--scenario', ',,']], [['--scenario=']]])(
    'asks for a scenario id after %j',
    (argv) => {
      expect(rejected(...argv)).toBe('--scenario needs a scenario id.');
    },
  );

  it.each([
    [['--bogus'], '--bogus'],
    [['positional'], 'positional'],
    [['--bogus=1'], '--bogus=1'],
    [['-x'], '-x'],
  ])('names the option it does not know in %j', (argv, shown) => {
    expect(rejected(...argv)).toBe(`Unknown option "${shown}".`);
  });

  it.each(['--prune=false', '--force=1', '--dry-run=yes', '--examples-only=true', '--help=me'])(
    'does not let %s switch something on by accident',
    (argument) => {
      const name = argument.slice(0, argument.indexOf('='));
      expect(rejected(argument)).toBe(
        `${name} does not take a value. Leave it out to switch it off.`,
      );
    },
  );

  it('stops at the first problem', () => {
    expect(rejected('--limit', 'x', '--bogus')).toBe('--limit needs a whole number, not "x".');
  });

  it.each(['-h', '--help'])('reads %s', (flag) => {
    expect(parsed(flag).help).toBe(true);
  });

  it('describes every option in the usage text', () => {
    for (const option of [
      '--scenario',
      '--limit',
      '--examples-only',
      '--dry-run',
      '--force',
      '--prune',
      '--concurrency',
      '--help',
    ]) {
      expect(USAGE).toContain(option);
    }
    expect(USAGE).toContain('Usage: npm run record -- [options]');
  });
});

describe('formatting counts and times', () => {
  it('shows counts with thousands separators', () => {
    expect(formatCount(1_234_567)).toBe('1,234,567');
    expect(formatCount(2.6)).toBe('3');
    expect(formatCount(0)).toBe('0');
  });

  it.each([
    [0, '0s'],
    [-5, '0s'],
    [Number.NaN, '0s'],
    [Number.POSITIVE_INFINITY, '0s'],
    [1500, '1.5s'],
    [9949, '9.9s'],
    [10_000, '10s'],
    [45_000, '45s'],
    [59_600, '1m 0s'],
    [125_000, '2m 5s'],
    [3_900_000, '1h 5m'],
  ])('shows %d ms as %s', (ms, shown) => {
    expect(formatDuration(ms)).toBe(shown);
  });

  it('picks the singular only for exactly one', () => {
    expect(plural(1, 'request')).toBe('request');
    expect(plural(0, 'request')).toBe('requests');
    expect(plural(2, 'request')).toBe('requests');
    expect(plural(2, 'index', 'indices')).toBe('indices');
  });
});

describe('the plan', () => {
  it('counts requests and existing recordings per scenario, in the order the scenarios first appear', () => {
    const jobs = [jobFor('b', 1), jobFor('a', 1), jobFor('b', 2)];
    const rows = summarizePlan(jobs, new Set([at(jobs, 2).key]));

    expect(rows).toEqual([
      { scenarioId: 'b', requests: 2, recorded: 1 },
      { scenarioId: 'a', requests: 1, recorded: 0 },
    ]);
  });

  const cells = (line: string): string[] => line.trim().split(/\s+/);

  it('says so when there is nothing to record', () => {
    expect(formatPlanTable([])).toEqual(['  Nothing to record.']);
  });

  it('shows one scenario without a total', () => {
    const lines = formatPlanTable([{ scenarioId: 'f1', requests: 12, recorded: 2 }]);

    expect(lines).toHaveLength(2);
    expect(cells(at(lines, 0))).toEqual(['Scenario', 'Requests', 'Recorded', 'To', 'send']);
    expect(cells(at(lines, 1))).toEqual(['f1', '12', '2', '10']);
  });

  it('adds a total for several scenarios and lines the columns up, even with a long id and big numbers', () => {
    const lines = formatPlanTable([
      { scenarioId: 'f8-investigation-queue-priority-and-more', requests: 1234, recorded: 4 },
      { scenarioId: 'w1', requests: 16, recorded: 0 },
    ]);

    expect(lines).toHaveLength(4);
    expect(cells(at(lines, 1))).toEqual([
      'f8-investigation-queue-priority-and-more',
      '1,234',
      '4',
      '1,230',
    ]);
    expect(cells(at(lines, 3))).toEqual(['Total', '1,250', '4', '1,246']);
    expect(new Set(lines.map((line) => line.length)).size).toBe(1);
  });
});

describe('the cost estimate', () => {
  it('adds up the input tokens of every request and counts the images', () => {
    const text = jobsFor('a', 3);
    const first = at(text, 0);
    const withImages: RecordJob = {
      ...first,
      request: {
        ...first.request,
        state: 'Front: image:front Back: image:back',
        assets: { front: png, back: png, unused: png },
      },
    };

    expect(estimateTokens(text)).toEqual({
      inputTokens: text.reduce(
        (sum, job) => sum + estimateRequestInputTokens(job.request).inputTokens,
        0,
      ),
      images: 0,
    });
    expect(estimateTokens(text).inputTokens).toBeGreaterThan(0);
    // An image nothing points to is not sent, so it is not counted either.
    expect(estimateTokens([withImages, ...text]).images).toBe(2);
  });

  it('says "under $0.01" for a small bill and rounds a larger one to cents', () => {
    expect(formatCostLine({ inputTokens: 100_000, images: 0 })).toContain(': under $0.01 at the');
    expect(formatCostLine({ inputTokens: 50_000_000, images: 0 })).toContain(
      'About 50,000,000 input tokens: about $2.10 at the',
    );
  });

  it('names the price it used and that it is a list price', () => {
    const line = formatCostLine({ inputTokens: 1000, images: 0 });

    expect(line).toContain(`${PRICE_PRESETS[0]?.label} price of $0.042 per million`);
    expect(line).toContain('estimate from list prices');
    expect(line).not.toContain('not counting');
  });

  it('says that images are not in the estimate', () => {
    expect(formatCostLine({ inputTokens: 1000, images: 1 })).toContain(', not counting 1 image:');
    expect(formatCostLine({ inputTokens: 1000, images: 3 })).toContain(', not counting 3 images:');
  });
});

describe('problems, failures and warnings', () => {
  const failure = (
    job: RecordJob,
    code: string,
    message = 'Something went wrong.',
  ): CaptureFailure => ({ job, code, message });

  it('lists what was left out under the scenario it belongs to', () => {
    expect(
      formatProblems([
        { scenarioId: 'w1', message: 'Its dataset "support-tickets" could not be loaded.' },
      ]),
    ).toEqual(['  w1: Its dataset "support-tickets" could not be loaded.']);
  });

  it('prints nothing for no failures', () => {
    expect(formatFailures([])).toEqual([]);
  });

  it('names one failure in the singular', () => {
    const job = jobFor('a', 2);

    expect(formatFailures([failure(job, 'timeout', 'The service did not answer.')])).toEqual([
      '1 request failed (timeout x1):',
      '  a · 2 [timeout] The service did not answer.',
    ]);
  });

  it('groups failures by code, shows the first five and counts the rest', () => {
    const jobs = jobsFor('a', 7);
    const codes = [
      'unauthorized',
      'timeout',
      'unauthorized',
      'timeout',
      'unauthorized',
      'timeout',
      'unauthorized',
    ];
    const lines = formatFailures(jobs.map((job, index) => failure(job, at(codes, index))));

    expect(at(lines, 0)).toBe('7 requests failed (unauthorized x4, timeout x3):');
    expect(lines).toHaveLength(7);
    expect(at(lines, 5)).toBe('  a · 5 [unauthorized] Something went wrong.');
    expect(at(lines, 6)).toBe('  ... and 2 more.');
  });

  it('prints nothing for no warnings', () => {
    expect(formatWarnings([])).toEqual([]);
  });

  it('shows warnings with the label of the request and the first three only', () => {
    const jobs = jobsFor('a', 4);
    const warnings: CaptureWarning[] = jobs.map((job, index) => ({
      job,
      messages: [`First ${index}.`, `Second ${index}.`],
    }));

    expect(formatWarnings(warnings.slice(0, 1))).toEqual([
      '1 answer saved with a warning. Check the service still behaves as expected:',
      '  a · 1: First 0. Second 0.',
    ]);
    const lines = formatWarnings(warnings);
    expect(at(lines, 0)).toBe(
      '4 answers saved with a warning. Check the service still behaves as expected:',
    );
    expect(lines).toHaveLength(5);
    expect(at(lines, 4)).toBe('  ... and 1 more.');
  });
});

describe('the summary at the end of a run', () => {
  const result = (extra: Partial<RecordRunResult> = {}): RecordRunResult => ({
    requested: 10,
    alreadyRecorded: 0,
    recorded: 10,
    failures: [],
    warnings: [],
    missing: 0,
    stop: null,
    files: [
      {
        scenarioId: 'a',
        file: 'samples/a.jsonl',
        status: 'written',
        requested: 10,
        recorded: 10,
        total: 10,
      },
    ],
    ...extra,
  });
  const folder = 'recordings/samples';

  it('reports a clean run and says where the recordings are', () => {
    expect(formatSummary(result(), 1500, folder)).toEqual([
      'Finished in 1.5s.',
      '  Recorded now      10',
      '  Already recorded  0',
      '  Failed            0',
      '  Still missing     0',
      '  Files             1 written, 0 unchanged',
      '',
      'Recordings are in recordings/samples. Switch the lab to Recorded mode to replay them without a connection.',
    ]);
  });

  it('counts files by what happened to them and mentions removed files only when there are some', () => {
    const files: RecordRunResult['files'] = [
      { scenarioId: 'a', file: 'a', status: 'written', requested: 1, recorded: 1, total: 1 },
      { scenarioId: 'b', file: 'b', status: 'unchanged', requested: 1, recorded: 0, total: 1 },
      { scenarioId: 'c', file: 'c', status: 'removed', requested: 1, recorded: 0, total: 0 },
      { scenarioId: 'd', file: 'd', status: 'empty', requested: 1, recorded: 0, total: 0 },
    ];

    expect(formatSummary(result({ files }), 1000, folder)).toContain(
      '  Files             1 written, 1 unchanged, 1 removed',
    );
    expect(formatSummary(result({ files: files.slice(0, 2) }), 1000, folder)).toContain(
      '  Files             1 written, 1 unchanged',
    );
  });

  it('puts thousands separators in the counts', () => {
    expect(formatSummary(result({ recorded: 1234 }), 1000, folder)).toContain(
      '  Recorded now      1,234',
    );
  });

  it('lists the failures and says what to do about requests that are still missing', () => {
    const job = jobFor('a', 3);
    const lines = formatSummary(
      result({
        recorded: 9,
        missing: 1,
        failures: [{ job, code: 'unprocessable', message: 'The state is not valid.' }],
      }),
      61_000,
      folder,
    );

    expect(at(lines, 0)).toBe('Finished in 1m 1s.');
    expect(lines).toContain('1 request failed (unprocessable x1):');
    expect(lines).toContain('  a · 3 [unprocessable] The state is not valid.');
    expect(lines.at(-1)).toBe(
      'Run the command again to retry only the requests that are still missing.',
    );
    expect(lines.join('\n')).not.toContain('Recordings are in');
  });

  it('explains a run that was cancelled', () => {
    const lines = formatSummary(result({ stop: 'cancelled', missing: 4 }), 1000, folder);

    expect(lines.at(-1)).toBe(
      'Stopped before the end. What was captured is saved; run the command again to continue.',
    );
  });

  it('explains a run that stopped on a repeated error, and that beats the missing-requests advice', () => {
    const lines = formatSummary(result({ stop: 'fatal', missing: 4 }), 1000, folder);

    expect(lines.at(-1)).toBe(
      'Stopped early because the same error kept coming back, so the rest was not sent. Fix the cause, then run the command again to continue.',
    );
    expect(lines.join('\n')).not.toContain('retry only the requests');
  });

  it('never prints two blank lines in a row', () => {
    const job = jobFor('a', 1);
    const lines = formatSummary(
      result({
        missing: 1,
        failures: [{ job, code: 'timeout', message: 'No answer.' }],
        warnings: [{ job, messages: ['An option the question does not list.'] }],
      }),
      1000,
      folder,
    );

    expect(lines.some((line, index) => line === '' && lines[index - 1] === '')).toBe(false);
    expect(lines.join('\n')).toContain('1 answer saved with a warning.');
  });
});
