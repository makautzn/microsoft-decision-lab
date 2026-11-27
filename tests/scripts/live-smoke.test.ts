import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ALLOWED_SUFFIXES } from '@shared/index';
import { main, type MainSettings } from '../../scripts/live-smoke';
import { parseSmokeArgs, USAGE } from '../../scripts/smoke/args';
import { BASELINE_ID, QUESTION_KEY_ID } from '../../scripts/smoke/baseline';
import { IMAGES_ID } from '../../scripts/smoke/images';
import { CONTEXT_ID, LEVELS_ID, OPTIONS_ID, QUESTIONS_ID } from '../../scripts/smoke/limits';
import type { SmokeReport } from '../../scripts/smoke/report';
import { hostClass, makeScrubber, scrubDeep } from '../../scripts/smoke/scrub';
import { ALL_TYPES_ID, CRITERIA_ID, ERRORS_ID } from '../../scripts/smoke/shapes';
import type { MockDecision } from '../mock/decision-mock';
import { capturingLogger, labFixture, makeScratchDir, removeScratchDir } from '../server/helpers';

const fx = labFixture();
const scratches: string[] = [];

afterEach(() => {
  for (const dir of scratches.splice(0)) removeScratchDir(dir);
});

function scratch(): string {
  const dir = makeScratchDir();
  scratches.push(dir);
  return dir;
}

const DEFAULT_REPORT = path.join('recordings', 'user', 'live-smoke.json');

const settingsFor = (dir: string, env: Record<string, string | undefined> = {}): MainSettings => ({
  env,
  overrides: {
    recordingsDir: path.join(dir, 'recordings'),
    endpointPolicy: { allowedSuffixes: [...DEFAULT_ALLOWED_SUFFIXES], allowLoopback: true },
    retry: { baseMs: 10, maxMs: 100 },
    logger: capturingLogger([]),
  },
});

const connectionEnv = (
  mock: MockDecision,
  extra: Record<string, string> = {},
): Record<string, string> => ({
  DECISION_ENDPOINT: mock.url,
  DECISION_DEPLOYMENT: 'decision-dev',
  DECISION_API_KEY: 'test-key',
  ...extra,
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

function readReport(dir: string, file = DEFAULT_REPORT): { text: string; report: SmokeReport } {
  const text = fs.readFileSync(path.join(dir, file), 'utf8');
  return { text, report: JSON.parse(text) as SmokeReport };
}

const statusesOf = (report: SmokeReport): Record<string, string> =>
  Object.fromEntries(report.results.map((entry) => [entry.id, entry.status]));

describe('npm run smoke:live: a deployment that behaves as the lab assumes', () => {
  it('checks each assumption and saves a report that names neither the deployment nor the key', async () => {
    const dir = scratch();
    const mock = await fx.mock();
    const interruptHandlers = process.listenerCount('SIGINT');

    const result = await runMain([], settingsFor(dir, connectionEnv(mock)));

    expect(result.code).toBe(0);
    expect(result.err).toBe('');
    expect(result.out).toContain(`Checking the deployment "decision-dev" at ${mock.url}`);
    expect(result.out).toContain('Result: 6 ok, 0 differs, 0 failed, 0 skipped.');
    expect(result.out).toContain(
      "Nothing to change: the lab's assumptions held for this deployment.",
    );
    expect(result.out).toContain(`Sent ${mock.calls.length} requests.`);
    expect(result.out).toMatch(/Report: .*live-smoke\.json/);
    expect(result.out).not.toContain('test-key');
    expect(process.listenerCount('SIGINT')).toBe(interruptHandlers);

    const { text, report } = readReport(dir);
    expect(report).toMatchObject({
      kind: 'decision-lab-live-smoke',
      version: 1,
      baselineWorks: true,
      retried: 0,
      service: { hostClass: 'loopback', auth: 'apiKey', usageReported: true },
      questionKey: { configured: 'instructions', accepted: ['instructions', 'question'] },
    });
    expect(report.requests).toBe(mock.calls.length);
    expect(statusesOf(report)).toEqual({
      [BASELINE_ID]: 'ok',
      [QUESTION_KEY_ID]: 'ok',
      [ALL_TYPES_ID]: 'ok',
      [CRITERIA_ID]: 'ok',
      [IMAGES_ID]: 'ok',
      [ERRORS_ID]: 'ok',
    });
    expect(result.out).toContain(
      'The service takes a reference to an image that is not attached and reads it as plain text: it adds no image tokens. The lab stops such a request before sending, as its own guard rail',
    );
    for (const identifier of ['decision-dev', 'test-key', mock.url, '127.0.0.1']) {
      expect(text).not.toContain(identifier);
    }
  });

  it('counts a request the service answered only after the lab sent it again', async () => {
    const dir = scratch();
    const mock = await fx.mock();
    mock.failNext({ status: 429, body: { error: { code: '429', message: 'Too many requests.' } } });

    const result = await runMain([], settingsFor(dir, connectionEnv(mock)));

    expect(result.code).toBe(0);
    expect(result.out).toContain('(1 sent again after a busy or failed answer)');
    const { report } = readReport(dir);
    expect(report.retried).toBe(1);
    expect(mock.calls).toHaveLength(report.requests + 1);
  });

  it('probes the size limits only when asked to', async () => {
    const dir = scratch();
    const mock = await fx.mock();

    const result = await runMain(['--limits'], settingsFor(dir, connectionEnv(mock)));

    expect(result.code).toBe(0);
    expect(result.out).toContain('Size limits:     checked');
    expect(statusesOf(readReport(dir).report)).toMatchObject({
      // The mock has no context limit, so a state above Microsoft's published 32K is taken: a finding, not an error.
      [CONTEXT_ID]: 'differs',
      [QUESTIONS_ID]: 'ok',
      [OPTIONS_ID]: 'ok',
      [LEVELS_ID]: 'ok',
    });
    expect(result.out).toContain('What to do next');

    const plain = await runMain([], settingsFor(scratch(), connectionEnv(mock)));
    expect(plain.out).toContain('Size limits:     not checked (add --limits)');
    expect(plain.out).not.toContain('Context length');
  });
});

describe('npm run smoke:live: a deployment that differs from what the lab assumes', () => {
  it('skips the rest and says where to look when the key is refused', async () => {
    const dir = scratch();
    const mock = await fx.mock({ apiKeys: ['another-key'] });

    const result = await runMain([], settingsFor(dir, connectionEnv(mock)));

    expect(result.code).toBe(1);
    expect(result.out).toMatch(/\[failed\]\s+Basic request/);
    expect(result.out).toContain(
      'Not run, because the basic request did not work. Fix that first.',
    );
    expect(result.out).toContain('Result: 0 ok, 0 differs, 1 failed, 5 skipped.');
    expect(result.out).toContain('#/deploy?topic=');
    expect(result.out).not.toContain('test-key');
    expect(mock.calls.length).toBeLessThanOrEqual(2);

    const { report } = readReport(dir);
    expect(report.baselineWorks).toBe(false);
    expect(report.results.map((entry) => entry.status)).toEqual([
      'failed',
      'skipped',
      'skipped',
      'skipped',
      'skipped',
      'skipped',
    ]);
  });

  it('recommends DECISION_QUESTION_KEY when the service reads the question in the other field', async () => {
    const dir = scratch();
    const mock = await fx.mock({ questionKey: 'question' });

    const result = await runMain([], settingsFor(dir, connectionEnv(mock)));

    expect(result.code).toBe(0);
    expect(result.out).toMatch(/\[differs\]\s+Question field/);
    expect(result.out).toContain('DECISION_QUESTION_KEY=question');
    expect(readReport(dir).report.questionKey).toEqual({
      configured: 'instructions',
      accepted: ['question'],
      read: ['question'],
    });

    const configured = await runMain(
      [],
      settingsFor(scratch(), connectionEnv(mock, { DECISION_QUESTION_KEY: 'question' })),
    );
    expect(configured.out).toContain('Result: 6 ok, 0 differs, 0 failed, 0 skipped.');
  });

  it('explains how to connect, and exits with 2, when there is no connection to check', async () => {
    const dir = scratch();

    const result = await runMain([], settingsFor(dir));

    expect(result.code).toBe(2);
    expect(result.err).toContain('There is no connection to check.');
    expect(result.err).toContain('DECISION_ENDPOINT');
    expect(result.err).toContain('DECISION_DEPLOYMENT');
    expect(result.out).toBe('');
    expect(fs.existsSync(path.join(dir, 'recordings'))).toBe(false);
  });
});

describe('npm run smoke:live: arguments and the report file', () => {
  it('prints the usage and does nothing else for --help', async () => {
    const result = await runMain(['--help'], settingsFor(scratch()));

    expect(result).toEqual({ code: 0, out: USAGE, err: '', warn: '' });
  });

  it('says what is wrong with an argument and shows the usage, with exit code 2', async () => {
    const unknown = await runMain(['--nope'], settingsFor(scratch()));
    const noPath = await runMain(['--report', '--limits'], settingsFor(scratch()));

    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('Unknown option "--nope".');
    expect(unknown.err).toContain('Usage: npm run smoke:live');
    expect(noPath.code).toBe(2);
    expect(noPath.err).toContain('--report needs a file path.');
    expect(noPath.out).toBe('');
  });

  it('writes the report where --report says, and nowhere else', async () => {
    const dir = scratch();
    const mock = await fx.mock();
    const file = path.join(dir, 'elsewhere', 'report.json');

    const result = await runMain(['--report', file], settingsFor(dir, connectionEnv(mock)));

    expect(result.code).toBe(0);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
      kind: 'decision-lab-live-smoke',
    });
    expect(fs.existsSync(path.join(dir, 'recordings'))).toBe(false);
  });

  it('warns, and keeps the findings it printed, when the report cannot be saved', async () => {
    const dir = scratch();
    const mock = await fx.mock();
    const blocker = path.join(dir, 'blocker');
    fs.writeFileSync(blocker, 'a file where a folder is needed', 'utf8');

    const result = await runMain(
      ['--report', path.join(blocker, 'report.json')],
      settingsFor(dir, connectionEnv(mock)),
    );

    expect(result.code).toBe(0);
    expect(result.warn).toContain('Warning: the report could not be saved to ');
    expect(result.out).toContain('Result: 6 ok, 0 differs, 0 failed, 0 skipped.');
    expect(result.out).not.toContain('Report:');
  });

  it('reads --report=<path>, and refuses a value for a switch', () => {
    expect(parseSmokeArgs(['--report=out.json', '--limits'])).toEqual({
      ok: true,
      options: { limits: true, reportPath: 'out.json', help: false },
    });
    expect(parseSmokeArgs(['--limits=false'])).toEqual({
      ok: false,
      message: '--limits does not take a value. Leave it out to switch it off.',
    });
  });
});

describe('the scrubber', () => {
  const TENANT = '11111111-2222-3333-4444-555555555555';
  const scrub = makeScrubber({
    endpoint: 'https://contoso-ai.services.ai.azure.com/',
    deployment: 'decision-prod',
    tenantId: TENANT,
    secrets: ['sk-secret-value-123'],
  });

  it('masks keys wherever they appear', () => {
    expect(scrub('The key sk-secret-value-123 was refused (sk-secret-value-123).')).toBe(
      'The key [redacted] was refused ([redacted]).',
    );
  });

  it('replaces the endpoint, the host and the resource name', () => {
    expect(
      scrub(
        'POST https://contoso-ai.services.ai.azure.com/providers/microsoft/v1/systemone failed',
      ),
    ).toBe('POST [endpoint]/providers/microsoft/v1/systemone failed');
    expect(scrub('Host contoso-ai.services.ai.azure.com, resource Contoso-AI.')).toBe(
      'Host [host], resource [resource].',
    );
  });

  it('replaces the deployment as a whole name only', () => {
    expect(scrub('The deployment `decision-prod` does not exist.')).toBe(
      'The deployment `[deployment]` does not exist.',
    );
    expect(scrub('decision-prod2 and decision-prod-b are other names.')).toBe(
      'decision-prod2 and decision-prod-b are other names.',
    );

    const short = makeScrubber({
      endpoint: 'http://localhost:8799',
      deployment: 'decision',
      tenantId: null,
      secrets: [],
    });
    expect(short('Microsoft-Decision-1.1 answered for decision')).toBe(
      'Microsoft-Decision-1.1 answered for [deployment]',
    );
  });

  it('takes out the tenant and any other id, token, address or resource path', () => {
    const other = '99999999-8888-7777-6666-555555555555';
    const jwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlc2lnbmF0dXJl';

    const scrubbed = scrub(
      [
        `tenant ${TENANT} and ${other}`,
        `token ${jwt}`,
        'Authorization: Bearer abcdefghijklmnop123',
        'signed in as alice@contoso.com',
        'see /subscriptions/abc/resourceGroups/rg/providers/x',
      ].join('\n'),
    );

    expect(scrubbed).toBe(
      [
        'tenant [id] and [id]',
        'token [token]',
        'Authorization: Bearer [token]',
        'signed in as [user]',
        'see [resource id]',
      ].join('\n'),
    );
  });

  it('leaves a loopback address alone and scrubs every string inside a value', () => {
    const local = makeScrubber({
      endpoint: 'http://127.0.0.1:8799',
      deployment: 'dev',
      tenantId: null,
      secrets: [],
    });

    expect(local('http://127.0.0.1:8799/providers')).toBe('http://127.0.0.1:8799/providers');
    expect(scrubDeep({ 'decision-prod': ['sk-secret-value-123', 4, null] }, scrub)).toEqual({
      '[deployment]': ['[redacted]', 4, null],
    });
  });

  it('says what kind of host an endpoint is without saying which', () => {
    expect(hostClass('https://contoso-ai.services.ai.azure.com', DEFAULT_ALLOWED_SUFFIXES)).toBe(
      '*.services.ai.azure.com',
    );
    expect(hostClass('http://localhost:8799', DEFAULT_ALLOWED_SUFFIXES)).toBe('loopback');
    expect(hostClass('https://example.com', DEFAULT_ALLOWED_SUFFIXES)).toBe('other');
    expect(hostClass('not a url', DEFAULT_ALLOWED_SUFFIXES)).toBe('unknown');
  });
});
