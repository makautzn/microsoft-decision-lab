import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ALLOWED_SUFFIXES,
  DEFAULT_DEV_PORT,
  DEFAULT_PORT,
  DEFAULT_RETRY,
  labError,
} from '@shared/index';
import { findProjectRoot, loadConfig, LOOPBACK_HOST } from '../../server/config';
import { scrubError, scrubText } from '../../server/http';
import { LabException, toLabError } from '../../server/lab-exception';
import { createLimiter } from '../../server/limiter';
import { createLogger, redactingLogger, type Logger } from '../../server/logger';
import { makeScratchDir, removeScratchDir, sleepFor } from './helpers';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));

interface Deferred {
  promise: Promise<void>;
  resolve(): void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Lets pending continuations (granted slots, finished tasks) run. */
const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return toLabError(error).code;
  }
}

describe('createLimiter', () => {
  it('runs a task at once when a slot is free', async () => {
    const limiter = createLimiter(2);

    const result = await limiter.run(async () => 'done');

    expect(result).toEqual({ value: 'done', queuedMs: 0 });
    expect(limiter.active).toBe(0);
    expect(limiter.queued).toBe(0);
  });

  it('never runs more tasks than the limit, and starts the waiting ones in arrival order', async () => {
    const limiter = createLimiter(2);
    const gates = Array.from({ length: 5 }, deferred);
    const open = (...indexes: number[]) => {
      for (const index of indexes) gates[index]?.resolve();
    };
    const started: number[] = [];
    let running = 0;
    let peak = 0;

    const runs = gates.map((gate, index) =>
      limiter.run(async () => {
        started.push(index);
        running += 1;
        peak = Math.max(peak, running);
        await gate.promise;
        running -= 1;
        return index;
      }),
    );
    await tick();
    expect(started).toEqual([0, 1]);
    expect(limiter.active).toBe(2);
    expect(limiter.queued).toBe(3);

    open(0);
    await tick();
    expect(started).toEqual([0, 1, 2]);
    expect(limiter.active).toBe(2);
    expect(limiter.queued).toBe(2);

    open(1, 2);
    await tick();
    expect(started).toEqual([0, 1, 2, 3, 4]);

    open(3, 4);
    const results = await Promise.all(runs);

    expect(results.map((result) => result.value)).toEqual([0, 1, 2, 3, 4]);
    expect(peak).toBe(2);
    expect(limiter.active).toBe(0);
    expect(limiter.queued).toBe(0);
  });

  it.each([0, -3, 0.5])('treats the limit %s as one', async (max) => {
    const limiter = createLimiter(max);
    let running = 0;
    let peak = 0;

    await Promise.all(
      [1, 2, 3].map((n) =>
        limiter.run(async () => {
          running += 1;
          peak = Math.max(peak, running);
          await sleepFor(2);
          running -= 1;
          return n;
        }),
      ),
    );

    expect(peak).toBe(1);
  });

  it('reports how long a task waited for its slot', async () => {
    const limiter = createLimiter(1);
    const gate = deferred();
    const first = limiter.run(() => gate.promise);
    const second = limiter.run(async () => 'second');

    await sleepFor(40);
    gate.resolve();

    expect((await first).queuedMs).toBe(0);
    expect((await second).queuedMs).toBeGreaterThanOrEqual(20);
  });

  it('drops a waiting task whose signal aborts, and keeps the others in order', async () => {
    const limiter = createLimiter(1);
    const gate = deferred();
    const controller = new AbortController();
    const started: string[] = [];

    const holder = limiter.run(async () => {
      started.push('holder');
      await gate.promise;
    });
    const abandoned = limiter.run(async () => {
      started.push('abandoned');
    }, controller.signal);
    const later = limiter.run(async () => {
      started.push('later');
    });
    await tick();
    expect(limiter.queued).toBe(2);

    controller.abort();

    expect(await codeOf(abandoned)).toBe('cancelled');
    expect(limiter.queued).toBe(1);

    gate.resolve();
    await Promise.all([holder, later]);

    expect(started).toEqual(['holder', 'later']);
    expect(limiter.active).toBe(0);
    expect(limiter.queued).toBe(0);
  });

  it('refuses a task whose signal is already aborted, without taking a slot', async () => {
    const limiter = createLimiter(1);
    const controller = new AbortController();
    controller.abort();
    let called = false;

    const code = await codeOf(
      limiter.run(async () => {
        called = true;
      }, controller.signal),
    );

    expect(code).toBe('cancelled');
    expect(called).toBe(false);
    expect(limiter.active).toBe(0);
  });

  it('does not cancel a task that is already running when its signal aborts', async () => {
    const limiter = createLimiter(1);
    const gate = deferred();
    const controller = new AbortController();

    const running = limiter.run(async () => {
      await gate.promise;
      return 'finished';
    }, controller.signal);
    await tick();
    controller.abort();
    gate.resolve();

    expect((await running).value).toBe('finished');
  });

  it('frees the slot when a task throws, so the next one starts', async () => {
    const limiter = createLimiter(1);
    const gate = deferred();
    const failing = limiter.run(async () => {
      await gate.promise;
      throw new Error('boom');
    });
    const next = limiter.run(async () => 'next');
    await tick();

    gate.resolve();

    await expect(failing).rejects.toThrow('boom');
    expect((await next).value).toBe('next');
    expect(limiter.active).toBe(0);
  });
});

describe('loadConfig', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('has safe defaults when nothing is set', () => {
    const config = loadConfig({});

    expect(config).toMatchObject({
      host: LOOPBACK_HOST,
      port: DEFAULT_PORT,
      devOrigins: [`http://localhost:${DEFAULT_DEV_PORT}`, `http://127.0.0.1:${DEFAULT_DEV_PORT}`],
      maxConcurrency: 4,
      upstreamTimeoutMs: 60_000,
      questionKey: 'instructions',
      initialMode: 'live',
      envConnection: null,
      llmEnvConnection: null,
      configWarnings: [],
      retry: DEFAULT_RETRY,
    });
    expect(config.endpointPolicy).toEqual({
      allowedSuffixes: [...DEFAULT_ALLOWED_SUFFIXES],
      allowLoopback: false,
    });
  });

  it('reads process.env when no environment is passed', () => {
    vi.stubEnv('MAX_CONCURRENCY', '7');

    expect(loadConfig().maxConcurrency).toBe(7);
  });

  it('only ever listens on the loopback interface', () => {
    expect(loadConfig({ HOST: '0.0.0.0', BIND_ADDRESS: '0.0.0.0' }).host).toBe(LOOPBACK_HOST);
    // @ts-expect-error the listening address is not configurable, not even by an override
    expect(loadConfig({}, { host: '0.0.0.0' }).host).toBe(LOOPBACK_HOST);
  });

  it('reads PORT, and falls back with a warning when it is not a port number', () => {
    expect(loadConfig({ PORT: '9100' }).port).toBe(9100);
    expect(loadConfig({ PORT: ' 9101 ' }).port).toBe(9101);
    expect(loadConfig({ PORT: '0' }).port).toBe(0);
    expect(loadConfig({ PORT: '' }).configWarnings).toEqual([]);

    for (const value of ['abc', '70000', '-1', '12.5']) {
      const config = loadConfig({ PORT: value });

      expect(config.port).toBe(DEFAULT_PORT);
      expect(config.configWarnings).toHaveLength(1);
    }
  });

  it('reads DEV_ORIGINS as a list of origins, normalised and without duplicates', () => {
    const config = loadConfig({
      DEV_ORIGINS: 'http://localhost:3000, HTTP://Example.test:4000/ ; http://localhost:3000',
    });

    expect(config.devOrigins).toEqual(['http://localhost:3000', 'http://example.test:4000']);
    expect(config.configWarnings).toEqual([]);
  });

  it('ignores a DEV_ORIGINS entry that is not an http(s) origin, and keeps the defaults when none is usable', () => {
    const some = loadConfig({ DEV_ORIGINS: 'http://localhost:3000,nonsense,ftp://files.test' });
    expect(some.devOrigins).toEqual(['http://localhost:3000']);
    expect(some.configWarnings).toHaveLength(2);

    const none = loadConfig({ DEV_ORIGINS: 'nonsense' });
    expect(none.devOrigins).toEqual([
      `http://localhost:${DEFAULT_DEV_PORT}`,
      `http://127.0.0.1:${DEFAULT_DEV_PORT}`,
    ]);
    expect(none.configWarnings).toHaveLength(1);
  });

  it.each([
    ['8', 8],
    ['1', 1],
    ['0', 1],
    ['-5', 1],
    ['32', 32],
    ['100', 32],
  ])('clamps MAX_CONCURRENCY=%s to %i', (value, expected) => {
    const config = loadConfig({ MAX_CONCURRENCY: value });

    expect(config.maxConcurrency).toBe(expected);
    expect(config.configWarnings).toEqual([]);
  });

  it('uses the default concurrency, with a warning, when MAX_CONCURRENCY is not a whole number', () => {
    for (const value of ['many', '2.5']) {
      const config = loadConfig({ MAX_CONCURRENCY: value });

      expect(config.maxConcurrency).toBe(4);
      expect(config.configWarnings).toHaveLength(1);
    }
    expect(loadConfig({ MAX_CONCURRENCY: '' }).configWarnings).toEqual([]);
  });

  it('reads UPSTREAM_TIMEOUT_MS, and falls back with a warning when it is not a positive whole number', () => {
    expect(loadConfig({ UPSTREAM_TIMEOUT_MS: '5000' }).upstreamTimeoutMs).toBe(5000);

    for (const value of ['0', '-1', 'soon', '1.5']) {
      const config = loadConfig({ UPSTREAM_TIMEOUT_MS: value });

      expect(config.upstreamTimeoutMs).toBe(60_000);
      expect(config.configWarnings).toHaveLength(1);
    }
  });

  it('reads DECISION_QUESTION_KEY and LAB_MODE regardless of case, and warns about anything else', () => {
    const chosen = loadConfig({ DECISION_QUESTION_KEY: 'Question', LAB_MODE: 'RECORDED' });
    expect(chosen).toMatchObject({
      questionKey: 'question',
      initialMode: 'recorded',
      configWarnings: [],
    });

    const wrong = loadConfig({ DECISION_QUESTION_KEY: 'prompt', LAB_MODE: 'offline' });
    expect(wrong).toMatchObject({ questionKey: 'instructions', initialMode: 'live' });
    expect(wrong.configWarnings).toHaveLength(2);
  });

  it.each([
    ['true', true],
    ['TRUE', true],
    ['1', true],
    [' true ', true],
    ['false', false],
    ['0', false],
    ['yes', false],
    ['', false],
  ])('reads ALLOW_LOOPBACK_ENDPOINTS=%j as %s', (value, expected) => {
    expect(loadConfig({ ALLOW_LOOPBACK_ENDPOINTS: value }).endpointPolicy.allowLoopback).toBe(
      expected,
    );
  });

  it('adds ALLOWED_ENDPOINT_SUFFIXES to the built-in suffixes', () => {
    const { endpointPolicy } = loadConfig({
      ALLOWED_ENDPOINT_SUFFIXES: 'Foo.example.com, .bar.example.com;.openai.azure.com',
    });

    expect(endpointPolicy.allowedSuffixes).toEqual([
      ...DEFAULT_ALLOWED_SUFFIXES,
      '.foo.example.com',
      '.bar.example.com',
    ]);
  });

  it('lets overrides win over the environment, and merges partial retry options', () => {
    const logger = createLogger({ out: vi.fn(), err: vi.fn() });

    const config = loadConfig(
      { PORT: '9000', MAX_CONCURRENCY: '9' },
      { port: 1234, maxConcurrency: 2, logger, retry: { maxAttempts: 2 } },
    );

    expect(config.port).toBe(1234);
    expect(config.maxConcurrency).toBe(2);
    expect(config.logger).toBe(logger);
    expect(config.retry).toEqual({ ...DEFAULT_RETRY, maxAttempts: 2 });
  });

  it('puts the content, web build and recordings relative to the project root', () => {
    const config = loadConfig({});

    expect(config.rootDir).toBe(ROOT);
    expect(config.contentDir).toBe(ROOT);
    expect(config.webDir).toBe(path.join(ROOT, 'dist', 'web'));
    expect(config.recordingsDir).toBe(path.join(ROOT, 'recordings'));

    const moved = loadConfig({}, { rootDir: path.join(ROOT, 'elsewhere') });
    expect(moved.contentDir).toBe(path.join(ROOT, 'elsewhere'));
    expect(moved.webDir).toBe(path.join(ROOT, 'elsewhere', 'dist', 'web'));
    expect(moved.recordingsDir).toBe(path.join(ROOT, 'elsewhere', 'recordings'));
  });
});

describe('the connection from the environment', () => {
  const base = {
    DECISION_ENDPOINT: ' https://demo.services.ai.azure.com ',
    DECISION_DEPLOYMENT: ' decision-dev ',
  };

  it('uses an API key when one is set, trimmed, even when a tenant is set too', () => {
    const config = loadConfig({
      ...base,
      DECISION_API_KEY: ' sentinel-key ',
      AZURE_TENANT_ID: 'tenant-1',
    });

    expect(config.envConnection).toEqual({
      endpoint: 'https://demo.services.ai.azure.com',
      deployment: 'decision-dev',
      auth: { kind: 'apiKey', apiKey: 'sentinel-key' },
    });
    expect(config.configWarnings).toEqual([]);
  });

  it('signs in with Entra otherwise, for the tenant when one is set', () => {
    expect(loadConfig(base).envConnection?.auth).toEqual({ kind: 'entra' });
    expect(loadConfig({ ...base, AZURE_TENANT_ID: ' tenant-1 ' }).envConnection?.auth).toEqual({
      kind: 'entra',
      tenantId: 'tenant-1',
    });
  });

  it('needs both an endpoint and a deployment, and says so without echoing the key', () => {
    const key = 'sentinel-key-123';

    for (const env of [
      { DECISION_ENDPOINT: 'https://demo.services.ai.azure.com', DECISION_API_KEY: key },
      { DECISION_DEPLOYMENT: 'decision-dev', DECISION_API_KEY: key },
    ]) {
      const config = loadConfig(env);

      expect(config.envConnection).toBeNull();
      expect(config.configWarnings).toHaveLength(1);
      expect(config.configWarnings.join(' ')).not.toContain(key);
    }
  });

  it('is simply absent when neither is set', () => {
    const config = loadConfig({
      DECISION_API_KEY: 'sentinel-key-123',
      AZURE_TENANT_ID: 'tenant-1',
    });

    expect(config.envConnection).toBeNull();
    expect(config.configWarnings).toEqual([]);
  });
});

describe('the chat model connection from the environment', () => {
  const base = {
    LLM_ENDPOINT: ' https://chat.openai.azure.com ',
    LLM_DEPLOYMENT: ' chat-dev ',
  };

  it('reads LLM_* the way DECISION_* is read, and shares the tenant', () => {
    const withKey = loadConfig({ ...base, LLM_API_KEY: ' chat-key ', AZURE_TENANT_ID: 'tenant-1' });
    expect(withKey.llmEnvConnection).toEqual({
      endpoint: 'https://chat.openai.azure.com',
      deployment: 'chat-dev',
      auth: { kind: 'apiKey', apiKey: 'chat-key' },
    });
    expect(withKey.configWarnings).toEqual([]);

    expect(loadConfig(base).llmEnvConnection?.auth).toEqual({ kind: 'entra' });
    expect(loadConfig({ ...base, AZURE_TENANT_ID: 'tenant-1' }).llmEnvConnection?.auth).toEqual({
      kind: 'entra',
      tenantId: 'tenant-1',
    });
  });

  it('is independent of the Decision connection', () => {
    const decisionOnly = loadConfig({
      DECISION_ENDPOINT: 'https://demo.services.ai.azure.com',
      DECISION_DEPLOYMENT: 'decision-dev',
      DECISION_API_KEY: 'decision-key',
    });
    expect(decisionOnly.llmEnvConnection).toBeNull();
    expect(decisionOnly.envConnection).not.toBeNull();

    const both = loadConfig({
      ...base,
      LLM_API_KEY: 'chat-key',
      DECISION_ENDPOINT: 'https://demo.services.ai.azure.com',
      DECISION_DEPLOYMENT: 'decision-dev',
      DECISION_API_KEY: 'decision-key',
    });
    expect(both.envConnection?.auth).toEqual({ kind: 'apiKey', apiKey: 'decision-key' });
    expect(both.llmEnvConnection?.auth).toEqual({ kind: 'apiKey', apiKey: 'chat-key' });
    expect(both.llmEnvConnection?.deployment).toBe('chat-dev');
  });

  it('needs both an endpoint and a deployment, and says so without echoing the key', () => {
    const key = 'sentinel-chat-key-123';

    for (const env of [
      { LLM_ENDPOINT: 'https://chat.openai.azure.com', LLM_API_KEY: key },
      { LLM_DEPLOYMENT: 'chat-dev', LLM_API_KEY: key },
    ]) {
      const config = loadConfig(env);

      expect(config.llmEnvConnection).toBeNull();
      expect(config.configWarnings).toHaveLength(1);
      expect(config.configWarnings.join(' ')).toContain('LLM_');
      expect(config.configWarnings.join(' ')).not.toContain(key);
    }
  });

  it('is absent when only the key is set', () => {
    const config = loadConfig({ LLM_API_KEY: 'sentinel-chat-key-123' });

    expect(config.llmEnvConnection).toBeNull();
    expect(config.configWarnings).toEqual([]);
  });
});

describe('findProjectRoot', () => {
  it.each(['server', 'tests/server', 'dist/server'])('finds the project from %s', (relative) => {
    expect(findProjectRoot(path.join(ROOT, ...relative.split('/')))).toBe(ROOT);
  });

  it('skips package.json files of other projects or that cannot be read, and stops at the first match', () => {
    const scratch = makeScratchDir();
    try {
      const outer = path.join(scratch, 'outer');
      const inner = path.join(outer, 'inner');
      const deepest = path.join(inner, 'deepest');
      fs.mkdirSync(deepest, { recursive: true });
      fs.writeFileSync(
        path.join(outer, 'package.json'),
        JSON.stringify({ name: 'microsoft-decision-lab' }),
      );
      fs.writeFileSync(path.join(inner, 'package.json'), '{ not json');
      fs.writeFileSync(
        path.join(deepest, 'package.json'),
        JSON.stringify({ name: 'somebody-else' }),
      );

      expect(findProjectRoot(deepest)).toBe(outer);
    } finally {
      removeScratchDir(scratch);
    }
  });

  it('gives up at the top of the drive', () => {
    expect(findProjectRoot(path.parse(ROOT).root)).toBeNull();
  });
});

describe('createLogger', () => {
  const at = () => new Date('2026-01-02T03:04:05.678Z');

  it('writes one timestamped line per message, and warnings and errors to the error stream', () => {
    const out: string[] = [];
    const err: string[] = [];
    const logger = createLogger(
      { out: (line) => out.push(line), err: (line) => err.push(line) },
      at,
    );

    logger.info('hello');
    logger.warn('careful');
    logger.error('broken');

    expect(out).toEqual(['2026-01-02T03:04:05.678Z INFO hello']);
    expect(err).toEqual([
      '2026-01-02T03:04:05.678Z WARN careful',
      '2026-01-02T03:04:05.678Z ERROR broken',
    ]);
  });

  it('keeps a multi-line message on one line, so it cannot forge further log lines', () => {
    const out: string[] = [];
    const logger = createLogger({ out: (line) => out.push(line), err: vi.fn() }, at);

    logger.info('first\r\nsecond\nINFO forged');

    expect(out).toHaveLength(1);
    expect(out[0]).not.toMatch(/[\r\n]/);
  });
});

describe('redactingLogger', () => {
  function capture() {
    const lines: string[] = [];
    const inner: Logger = {
      info: (message) => lines.push(`INFO ${message}`),
      warn: (message) => lines.push(`WARN ${message}`),
      error: (message) => lines.push(`ERROR ${message}`),
    };
    return { lines, inner };
  }

  it('masks every occurrence of every secret, at every level', () => {
    const { lines, inner } = capture();
    const logger = redactingLogger(inner, () => ['sentinel-key-1', 'tenant-secret']);

    logger.info('key sentinel-key-1 and again sentinel-key-1');
    logger.warn('tenant-secret leaked');
    logger.error('both: tenant-secret/sentinel-key-1');

    expect(lines).toEqual([
      'INFO key [redacted] and again [redacted]',
      'WARN [redacted] leaked',
      'ERROR both: [redacted]/[redacted]',
    ]);
  });

  it('asks for the secrets on every message, so a key that is set later is covered too', () => {
    const { lines, inner } = capture();
    let secrets: string[] = [];
    const logger = redactingLogger(inner, () => secrets);

    logger.info('late-secret-1');
    secrets = ['late-secret-1'];
    logger.info('late-secret-1');

    expect(lines).toEqual(['INFO late-secret-1', 'INFO [redacted]']);
  });

  it('ignores secrets that are too short to mask sensibly', () => {
    const { lines, inner } = capture();
    const logger = redactingLogger(inner, () => ['', 'abc', 'abcde']);

    logger.info('abc abcde stays');

    expect(lines).toEqual(['INFO abc abcde stays']);
  });
});

describe('scrubText and scrubError', () => {
  const secret = 'sentinel-key-1';

  it('masks secrets of six or more characters in free text', () => {
    expect(scrubText(`a ${secret} b ${secret}`, [secret, 'short', ''])).toBe(
      'a [redacted] b [redacted]',
    );
    expect(scrubText('short stays', ['short'])).toBe('short stays');
  });

  it('masks them in every free-text field of an error and leaves the rest alone', () => {
    const error = labError('upstream_error', `The service said ${secret} is bad`, {
      hint: `Check ${secret}`,
      detail: `{"echo":"${secret}"}`,
      status: 502,
      attempts: 2,
      issues: [
        {
          severity: 'error',
          code: 'upstream.detail',
          path: 'body.model',
          message: `bad ${secret}`,
          fix: `drop ${secret}`,
        },
      ],
    });

    const scrubbed = scrubError(error, [secret]);

    expect(JSON.stringify(scrubbed)).not.toContain(secret);
    expect(scrubbed).toMatchObject({ code: 'upstream_error', status: 502, attempts: 2 });
    expect(scrubbed.issues?.[0]).toMatchObject({ code: 'upstream.detail', path: 'body.model' });
    expect(error.message).toContain(secret);
  });

  it('returns the very same error when there is nothing to mask', () => {
    const error = labError('not_found', 'Nothing here.');

    expect(scrubError(error, [])).toBe(error);
    expect(scrubError(error, ['short'])).toBe(error);
  });
});

describe('toLabError', () => {
  it('keeps structured errors as they are', () => {
    const structured = labError('not_found', 'Nothing here.');

    expect(toLabError(new LabException(structured))).toBe(structured);
    expect(toLabError(structured)).toBe(structured);
  });

  it('hides everything else behind a generic internal error', () => {
    const error = toLabError(new Error('ENOENT: C:\\Users\\someone\\secret.txt'));

    expect(error.code).toBe('internal');
    expect(JSON.stringify(error)).not.toContain('ENOENT');
    expect(JSON.stringify(error)).not.toContain('someone');
  });
});
