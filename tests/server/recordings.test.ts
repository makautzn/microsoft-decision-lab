import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkDecisionRequest, type DecisionRequest, type SessionInfo } from '@shared/index';
import { RecordingStore, requestKey, type RecordingEntry } from '../../server/recordings';
import {
  capturingLogger,
  expectFailure,
  labFixture,
  makeScratchDir,
  removeScratchDir,
  sampleRequest,
  successOf,
  type TestLab,
} from './helpers';

const fx = labFixture();
const DECIDE = '/api/decide';

type Questions = Record<string, Record<string, unknown>>;
const questionsOf = (): Questions => sampleRequest().questions as Questions;

/** The request as the server understands it, which is what recordings are keyed on. */
function canonical(body: Record<string, unknown> = sampleRequest()): DecisionRequest {
  const { request } = checkDecisionRequest(body);
  if (!request) throw new Error('The fixture request is not valid.');
  return request;
}

/** What a user might paste from the docs: a model, and `question` where the lab says `instructions`. */
const pasted = (): Record<string, unknown> => ({
  model: 'my-own-deployment',
  state: sampleRequest().state,
  questions: Object.fromEntries(
    Object.entries(questionsOf()).map(([name, { instructions, ...rest }]) => [
      name,
      { ...rest, question: instructions },
    ]),
  ),
});

const reordered = (): Record<string, unknown> => ({
  state: sampleRequest().state,
  questions: Object.fromEntries(Object.entries(questionsOf()).reverse()),
});

const edited = (): Record<string, unknown> => ({
  ...sampleRequest(),
  state: { order_id: 'A-1001', notes: 'Edited after the answer was recorded' },
});

const rawAnswers = (risky: number) => ({
  model: 'microsoft-decision-1.1',
  answers: {
    risky: { type: 'noul', noul: risky },
    action: {
      type: 'choice',
      choice: 'ship',
      probabilities: { ship: 0.8, review: 0.1, cancel: 0.1 },
    },
    severity: {
      type: 'score',
      score: 1,
      legend: { '0': 'None', '1': 'Low', '2': 'Medium', '3': 'High' },
      probabilities: { '0': 0.25, '1': 0.5, '2': 0.25, '3': 0 },
    },
  },
  usage: { input_tokens: 10, output_tokens: 0, total_tokens: 10 },
});

const entryFor = (
  request: DecisionRequest,
  raw: unknown,
  overrides: Partial<RecordingEntry> = {},
): RecordingEntry => ({
  v: 1,
  key: requestKey(request),
  recordedAt: '2025-01-01T00:00:00.000Z',
  upstreamMs: 123,
  responseModel: 'microsoft-decision-1.1',
  raw,
  ...overrides,
});

const userFileIn = (recordingsDir: string): string =>
  path.join(recordingsDir, 'user', 'recordings.jsonl');
const sampleFileIn = (recordingsDir: string, name = 'demo.jsonl'): string =>
  path.join(recordingsDir, 'samples', name);

function writeLines(file: string, lines: string[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.map((line) => `${line}\n`).join(''), 'utf8');
}

const linesOf = (file: string): string[] =>
  fs.existsSync(file)
    ? fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line.trim() !== '')
    : [];

const sessionOf = async (lab: TestLab): Promise<SessionInfo> => {
  const response = await lab.get('/api/session');
  expect(response.status).toBe(200);
  return response.json as SessionInfo;
};

const chooseMode = async (lab: TestLab, mode: 'live' | 'recorded'): Promise<SessionInfo> => {
  const response = await lab.put('/api/mode', { mode });
  expect(response.status).toBe(200);
  return response.json as SessionInfo;
};

const recordNewAnswers = async (lab: TestLab, enabled: boolean): Promise<SessionInfo> => {
  const response = await lab.post('/api/recording', { enabled });
  expect(response.status).toBe(200);
  return response.json as SessionInfo;
};

describe('recording a live answer and replaying it', () => {
  it('replays the answer in Recorded mode: identical result, no call to the service', async () => {
    const { lab, mock } = await fx.connected();
    const afterSwitch = await recordNewAnswers(lab, true);
    expect(afterSwitch.recording).toEqual({ enabled: true, recordedCount: 0, sampleCount: 0 });

    const live = successOf(await lab.post(DECIDE, sampleRequest()));
    expect(live.source).toBe('live');
    expect((await sessionOf(lab)).recording).toEqual({
      enabled: true,
      recordedCount: 1,
      sampleCount: 0,
    });

    expect((await chooseMode(lab, 'recorded')).mode).toBe('recorded');
    const replayed = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(replayed.source).toBe('recorded');
    expect(replayed.result).toEqual(live.result);
    expect(replayed.raw).toEqual(live.raw);
    expect(replayed.warnings).toEqual([]);
    expect(replayed.recordedUpstreamMs).toBe(live.timing.upstreamMs);
    expect(Number.isNaN(Date.parse(replayed.recordedAt ?? ''))).toBe(false);
    expect(replayed.timing).toEqual({ upstreamMs: null, totalMs: expect.any(Number), attempts: 0 });
    expect(replayed.model).toEqual({
      deployment: 'decision-dev',
      responseModel: live.model.responseModel,
    });
    expect(mock.calls).toHaveLength(1);
  });

  it('keeps the answer for the next run of the lab', async () => {
    const { lab } = await fx.connected();
    await recordNewAnswers(lab, true);
    const live = successOf(await lab.post(DECIDE, sampleRequest()));

    const later = await fx.lab({
      config: { recordingsDir: lab.recordingsDir, initialMode: 'recorded' },
    });
    const replayed = successOf(await later.post(DECIDE, sampleRequest()));

    expect(replayed.result).toEqual(live.result);
    expect(replayed.model.deployment).toBe('recorded');
  });

  it('still hits after the deployment is renamed', async () => {
    const { lab, mock } = await fx.connected({
      mock: { deployments: ['decision-dev', 'renamed'] },
    });
    await recordNewAnswers(lab, true);
    const live = successOf(await lab.post(DECIDE, sampleRequest()));

    const renamed = await lab.put('/api/connection', {
      endpoint: mock.url,
      deployment: 'renamed',
      auth: { kind: 'apiKey', apiKey: 'test-key' },
    });
    expect(renamed.status).toBe(200);
    await chooseMode(lab, 'recorded');
    const replayed = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(replayed.result).toEqual(live.result);
    expect(replayed.model.deployment).toBe('renamed');
  });

  it('still hits when the lab sends `question` instead of `instructions`', async () => {
    const { lab } = await fx.connected();
    await recordNewAnswers(lab, true);
    const live = successOf(await lab.post(DECIDE, sampleRequest()));

    const other = await fx.lab({
      config: {
        recordingsDir: lab.recordingsDir,
        initialMode: 'recorded',
        questionKey: 'question',
      },
    });
    const replayed = successOf(await other.post(DECIDE, sampleRequest()));

    expect(replayed.source).toBe('recorded');
    expect(replayed.result).toEqual(live.result);
  });

  it('treats a pasted request (a stray model, `question` for `instructions`) as the same request', async () => {
    const { lab } = await fx.connected();
    await recordNewAnswers(lab, true);
    const live = successOf(await lab.post(DECIDE, sampleRequest()));

    await chooseMode(lab, 'recorded');
    const replayed = successOf(await lab.post(DECIDE, pasted()));

    expect(replayed.result).toEqual(live.result);
  });

  it('ignores the order of the questions', async () => {
    const { lab } = await fx.connected();
    await recordNewAnswers(lab, true);
    const live = successOf(await lab.post(DECIDE, sampleRequest()));

    await chooseMode(lab, 'recorded');
    const replayed = successOf(await lab.post(DECIDE, reordered()));

    expect(replayed.result).toEqual(live.result);
  });

  it('says there is no recording for an edited request, and does not call the service', async () => {
    const { lab, mock } = await fx.connected();
    await recordNewAnswers(lab, true);
    successOf(await lab.post(DECIDE, sampleRequest()));

    await chooseMode(lab, 'recorded');
    const error = expectFailure(await lab.post(DECIDE, edited()), 'recording_miss');

    expect(error.hint).toEqual(expect.any(String));
    expect(mock.calls).toHaveLength(1);
    expect(lab.sleeps).toEqual([]);
  });

  it('still checks the request in Recorded mode', async () => {
    const lab = await fx.lab({ config: { initialMode: 'recorded' } });

    const error = expectFailure(
      await lab.post(DECIDE, { state: '', questions: {} }),
      'invalid_request',
    );

    expect((error.issues ?? []).some((issue) => issue.code === 'state.empty')).toBe(true);
  });

  it('needs no connection in Recorded mode', async () => {
    const lab = await fx.lab({ env: { LAB_MODE: 'recorded' } });

    expect((await sessionOf(lab)).mode).toBe('recorded');
    expectFailure(await lab.post(DECIDE, sampleRequest()), 'recording_miss');
  });

  it('reports a recording the lab cannot read as invalid_response', async () => {
    const lab = await fx.lab({ config: { initialMode: 'recorded' } });
    writeLines(userFileIn(lab.recordingsDir), [
      JSON.stringify(entryFor(canonical(), { hello: 'world' })),
    ]);

    const error = expectFailure(await lab.post(DECIDE, sampleRequest()), 'invalid_response');

    expect(error.hint).toEqual(expect.any(String));
  });
});

describe('what gets recorded', () => {
  it('stores the answer, its timing and a hash of the request, never the request itself', async () => {
    const { lab } = await fx.connected({
      lab: { deps: { now: () => Date.parse('2030-01-02T03:04:05.000Z') } },
    });
    await recordNewAnswers(lab, true);

    const live = successOf(
      await lab.post(DECIDE, {
        ...sampleRequest(),
        meta: { scenarioId: 'f1-order-screening', label: 'Baseline' },
      }),
    );

    const lines = linesOf(userFileIn(lab.recordingsDir));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '')).toEqual({
      v: 1,
      key: requestKey(canonical()),
      recordedAt: '2030-01-02T03:04:05.000Z',
      upstreamMs: live.timing.upstreamMs,
      responseModel: live.result.model,
      raw: live.raw,
      meta: { scenarioId: 'f1-order-screening', label: 'Baseline' },
    });
    expect(lines[0]).not.toMatch(/Contoso|Shipping address|fraudulent/);
  });

  it('leaves out meta when none was sent', async () => {
    const { lab } = await fx.connected();
    await recordNewAnswers(lab, true);

    successOf(await lab.post(DECIDE, sampleRequest()));

    expect(JSON.parse(linesOf(userFileIn(lab.recordingsDir))[0] ?? '')).not.toHaveProperty('meta');
  });

  it('does not add a line when the same answer is recorded again', async () => {
    const { lab, mock } = await fx.connected();
    await recordNewAnswers(lab, true);

    for (let call = 0; call < 3; call++) successOf(await lab.post(DECIDE, sampleRequest()));

    expect(mock.calls).toHaveLength(3);
    expect(linesOf(userFileIn(lab.recordingsDir))).toHaveLength(1);
    expect((await sessionOf(lab)).recording.recordedCount).toBe(1);
  });

  it('appends a line when the service answers differently, and replays the newest answer', async () => {
    const { lab, mock } = await fx.connected();
    await recordNewAnswers(lab, true);
    mock.answer('risky', 0.2);
    successOf(await lab.post(DECIDE, sampleRequest()));
    mock.answer('risky', 0.9);
    successOf(await lab.post(DECIDE, sampleRequest()));

    expect(linesOf(userFileIn(lab.recordingsDir))).toHaveLength(2);
    expect((await sessionOf(lab)).recording.recordedCount).toBe(1);

    await chooseMode(lab, 'recorded');
    const replayed = successOf(await lab.post(DECIDE, sampleRequest()));
    expect(replayed.result.answers.risky).toEqual({ type: 'noul', probability: 0.9 });
  });

  it('counts each different request once', async () => {
    const { lab } = await fx.connected();
    await recordNewAnswers(lab, true);

    successOf(await lab.post(DECIDE, sampleRequest()));
    successOf(await lab.post(DECIDE, edited()));

    expect((await sessionOf(lab)).recording.recordedCount).toBe(2);
    expect(linesOf(userFileIn(lab.recordingsDir))).toHaveLength(2);
  });

  it('records nothing unless recording is on', async () => {
    const { lab } = await fx.connected();

    successOf(await lab.post(DECIDE, sampleRequest()));

    expect(fs.existsSync(userFileIn(lab.recordingsDir))).toBe(false);
    expect((await sessionOf(lab)).recording).toEqual({
      enabled: false,
      recordedCount: 0,
      sampleCount: 0,
    });
  });

  it('stops recording when it is switched off again', async () => {
    const { lab } = await fx.connected();
    await recordNewAnswers(lab, true);
    await recordNewAnswers(lab, false);

    successOf(await lab.post(DECIDE, sampleRequest()));

    expect(linesOf(userFileIn(lab.recordingsDir))).toHaveLength(0);
  });

  it('does not record a failed call', async () => {
    const { lab, mock } = await fx.connected();
    await recordNewAnswers(lab, true);
    mock.failNext({ status: 500 });
    expectFailure(await lab.post(DECIDE, sampleRequest()), 'upstream_error');
    mock.failNext({ status: 200, body: { hello: 'world' } });
    expectFailure(await lab.post(DECIDE, sampleRequest()), 'invalid_response');

    expect(fs.existsSync(userFileIn(lab.recordingsDir))).toBe(false);
  });

  it('does not write anything when replaying', async () => {
    const { lab } = await fx.connected();
    await recordNewAnswers(lab, true);
    successOf(await lab.post(DECIDE, sampleRequest()));
    await chooseMode(lab, 'recorded');

    for (let call = 0; call < 2; call++) successOf(await lab.post(DECIDE, sampleRequest()));

    expect(linesOf(userFileIn(lab.recordingsDir))).toHaveLength(1);
  });

  it('still answers when the recording cannot be saved, and adds a warning', async () => {
    const { lab } = await fx.connected();
    fs.mkdirSync(lab.recordingsDir, { recursive: true });
    fs.writeFileSync(path.join(lab.recordingsDir, 'user'), 'a file where a folder should be');
    await recordNewAnswers(lab, true);

    const body = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(body.source).toBe('live');
    expect(body.warnings).toHaveLength(1);
    expect(body.warnings[0]).toEqual(expect.any(String));
    expect((await sessionOf(lab)).recording.recordedCount).toBe(0);
  });
});

describe('shipped samples and your own recordings', () => {
  it('replays a sample, without a connection, even when the sample was added while the lab was running', async () => {
    const lab = await fx.lab({ config: { initialMode: 'recorded' } });
    expectFailure(await lab.post(DECIDE, sampleRequest()), 'recording_miss');

    writeLines(sampleFileIn(lab.recordingsDir), [
      JSON.stringify(entryFor(canonical(), rawAnswers(0.11))),
    ]);
    const replayed = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(replayed.source).toBe('recorded');
    expect(replayed.recordedAt).toBe('2025-01-01T00:00:00.000Z');
    expect(replayed.recordedUpstreamMs).toBe(123);
    expect(replayed.result.answers.risky).toEqual({ type: 'noul', probability: 0.11 });
    expect(replayed.model).toEqual({
      deployment: 'recorded',
      responseModel: 'microsoft-decision-1.1',
    });
    expect((await sessionOf(lab)).recording).toEqual({
      enabled: false,
      recordedCount: 0,
      sampleCount: 1,
    });
  });

  it('ignores files in the samples folder that are not .jsonl', async () => {
    const lab = await fx.lab({ config: { initialMode: 'recorded' } });
    writeLines(sampleFileIn(lab.recordingsDir, 'notes.txt'), [
      JSON.stringify(entryFor(canonical(), rawAnswers(0.5))),
    ]);

    expectFailure(await lab.post(DECIDE, sampleRequest()), 'recording_miss');
    expect((await sessionOf(lab)).recording.sampleCount).toBe(0);
  });

  it('prefers your own recording to the sample, and falls back to the sample when they are cleared', async () => {
    const { lab, mock } = await fx.connected();
    writeLines(sampleFileIn(lab.recordingsDir), [
      JSON.stringify(entryFor(canonical(), rawAnswers(0.11))),
    ]);
    mock.answer('risky', 0.77);
    await recordNewAnswers(lab, true);
    successOf(await lab.post(DECIDE, sampleRequest()));
    await chooseMode(lab, 'recorded');

    const own = successOf(await lab.post(DECIDE, sampleRequest()));
    expect(own.result.answers.risky).toEqual({ type: 'noul', probability: 0.77 });
    expect((await sessionOf(lab)).recording.recordedCount).toBe(1);
    expect((await sessionOf(lab)).recording.sampleCount).toBe(1);

    const cleared = await lab.del('/api/recording');
    expect(cleared.status).toBe(200);
    expect((cleared.json as SessionInfo).recording).toEqual({
      enabled: true,
      recordedCount: 0,
      sampleCount: 1,
    });
    const sample = successOf(await lab.post(DECIDE, sampleRequest()));
    expect(sample.result.answers.risky).toEqual({ type: 'noul', probability: 0.11 });
  });

  it('does not treat an answer that matches a sample as new', async () => {
    const { lab } = await fx.connected();
    const first = successOf(await lab.post(DECIDE, sampleRequest()));
    writeLines(sampleFileIn(lab.recordingsDir), [JSON.stringify(entryFor(canonical(), first.raw))]);
    await recordNewAnswers(lab, true);

    successOf(await lab.post(DECIDE, sampleRequest()));

    expect(fs.existsSync(userFileIn(lab.recordingsDir))).toBe(false);
    expect((await sessionOf(lab)).recording).toEqual({
      enabled: true,
      recordedCount: 0,
      sampleCount: 1,
    });
  });

  it('removes only your own recordings when they are cleared', async () => {
    const { lab } = await fx.connected();
    writeLines(sampleFileIn(lab.recordingsDir), [
      JSON.stringify(entryFor(canonical(edited()), rawAnswers(0.3))),
    ]);
    await recordNewAnswers(lab, true);
    successOf(await lab.post(DECIDE, sampleRequest()));
    expect(fs.existsSync(userFileIn(lab.recordingsDir))).toBe(true);

    const cleared = await lab.del('/api/recording');

    expect(cleared.status).toBe(200);
    expect(fs.existsSync(userFileIn(lab.recordingsDir))).toBe(false);
    expect(fs.existsSync(sampleFileIn(lab.recordingsDir))).toBe(true);
    const info = cleared.json as SessionInfo;
    expect(info.recording.recordedCount).toBe(0);
    expect(info.recording.sampleCount).toBe(1);
    expect(info.token).toBe(lab.token);
  });

  it('can be cleared when there is nothing to clear', async () => {
    const lab = await fx.lab();

    const cleared = await lab.del('/api/recording');

    expect(cleared.status).toBe(200);
    expect((cleared.json as SessionInfo).recording).toEqual({
      enabled: false,
      recordedCount: 0,
      sampleCount: 0,
    });
  });

  it('picks up answers written by another process, such as npm run record', async () => {
    const lab = await fx.lab({ config: { initialMode: 'recorded' } });
    expectFailure(await lab.post(DECIDE, sampleRequest()), 'recording_miss');

    writeLines(userFileIn(lab.recordingsDir), [
      JSON.stringify(entryFor(canonical(), rawAnswers(0.61))),
    ]);
    const first = successOf(await lab.post(DECIDE, sampleRequest()));
    expect(first.result.answers.risky).toEqual({ type: 'noul', probability: 0.61 });

    fs.appendFileSync(
      userFileIn(lab.recordingsDir),
      `${JSON.stringify(entryFor(canonical(), rawAnswers(0.62)))}\n`,
      'utf8',
    );
    const second = successOf(await lab.post(DECIDE, sampleRequest()));
    expect(second.result.answers.risky).toEqual({ type: 'noul', probability: 0.62 });
  });
});

describe('damaged recordings', () => {
  it('skips lines that are not recordings and still serves the good ones', async () => {
    const lab = await fx.lab({ config: { initialMode: 'recorded' } });
    const request = canonical();
    writeLines(userFileIn(lab.recordingsDir), [
      '{"v":1,"key":"abc"',
      JSON.stringify(entryFor(request, rawAnswers(0.33))),
      JSON.stringify({ ...entryFor(request, rawAnswers(0.99)), v: 2 }),
      JSON.stringify({ ...entryFor(request, rawAnswers(0.98)), key: 'not-a-hash' }),
      'a line of plain text, not JSON',
    ]);

    const replayed = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(replayed.result.answers.risky).toEqual({ type: 'noul', probability: 0.33 });
    expect((await sessionOf(lab)).recording.recordedCount).toBe(1);
    expect(lab.logs.some((line) => line.startsWith('WARN'))).toBe(true);
    expect(lab.logs.join('\n')).not.toContain('plain text');
  });

  it('keeps working when a file is nothing but damage', async () => {
    const lab = await fx.lab({ config: { initialMode: 'recorded' } });
    writeLines(sampleFileIn(lab.recordingsDir), ['{', '[]', '42', 'null']);
    writeLines(userFileIn(lab.recordingsDir), ['\u0000\u0001']);

    expectFailure(await lab.post(DECIDE, sampleRequest()), 'recording_miss');
    expect((await sessionOf(lab)).recording).toEqual({
      enabled: false,
      recordedCount: 0,
      sampleCount: 0,
    });
  });

  it('does not lose a new recording that follows a half-written line', async () => {
    const { lab } = await fx.connected();
    fs.mkdirSync(path.dirname(userFileIn(lab.recordingsDir)), { recursive: true });
    fs.writeFileSync(userFileIn(lab.recordingsDir), '{"v":1,"key":"cut off here', 'utf8');
    await recordNewAnswers(lab, true);

    successOf(await lab.post(DECIDE, sampleRequest()));
    await chooseMode(lab, 'recorded');
    const replayed = successOf(await lab.post(DECIDE, sampleRequest()));

    expect(replayed.source).toBe('recorded');
    expect(linesOf(userFileIn(lab.recordingsDir))).toHaveLength(2);
  });
});

describe('session controls', () => {
  it('starts live with recording off', async () => {
    const lab = await fx.lab();

    const info = await sessionOf(lab);

    expect(info.mode).toBe('live');
    expect(info.recording).toEqual({ enabled: false, recordedCount: 0, sampleCount: 0 });
  });

  it('returns the whole session after each change', async () => {
    const lab = await fx.lab();

    const mode = await chooseMode(lab, 'recorded');
    const recording = await recordNewAnswers(lab, true);

    for (const info of [mode, recording]) {
      expect(info.token).toBe(lab.token);
      expect(info.app.name).toEqual(expect.any(String));
      expect(info.connection.configured).toBe(false);
    }
    expect(mode.mode).toBe('recorded');
    expect(recording.mode).toBe('recorded');
    expect(recording.recording.enabled).toBe(true);
  });

  it.each([
    ['an unknown mode', 'put', '/api/mode', { mode: 'turbo' }, 'mode'],
    ['a mode with an extra field', 'put', '/api/mode', { mode: 'live', extra: 1 }, ''],
    ['no mode', 'put', '/api/mode', {}, 'mode'],
    [
      'a recording setting that is not a boolean',
      'post',
      '/api/recording',
      { enabled: 'yes' },
      'enabled',
    ],
    [
      'a recording setting with an extra field',
      'post',
      '/api/recording',
      { enabled: true, extra: 1 },
      '',
    ],
  ] as const)('rejects %s', async (_label, method, route, body, issuePath) => {
    const lab = await fx.lab();

    const error = expectFailure(await lab[method](route, body), 'invalid_request');

    expect(
      (error.issues ?? []).some((issue) => issue.severity === 'error' && issue.path === issuePath),
    ).toBe(true);
    expect((await sessionOf(lab)).mode).toBe('live');
  });
});

describe('RecordingStore', () => {
  const scratchDirs: string[] = [];
  afterEach(() => {
    for (const dir of scratchDirs.splice(0)) removeScratchDir(dir);
  });

  const newDir = (): string => {
    const dir = makeScratchDir();
    scratchDirs.push(dir);
    return dir;
  };

  const base = canonical();
  const key = requestKey(base);

  it('derives the key from the request alone', () => {
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(requestKey(canonical(reordered()))).toBe(key);
    expect(requestKey(canonical(pasted()))).toBe(key);
    expect(requestKey(canonical(edited()))).not.toBe(key);
    expect(new RecordingStore(newDir()).requestKey(base)).toBe(key);
  });

  it('records, finds and counts an entry', () => {
    const dir = newDir();
    const store = new RecordingStore(dir);
    expect(store.lookup(key)).toBeNull();
    expect(store.counts()).toEqual({ user: 0, samples: 0 });

    expect(store.record(entryFor(base, rawAnswers(0.4)))).toBe(true);

    expect(store.lookup(key)?.raw).toEqual(rawAnswers(0.4));
    expect(store.counts()).toEqual({ user: 1, samples: 0 });
    expect(new RecordingStore(dir).lookup(key)?.raw).toEqual(rawAnswers(0.4));
  });

  it('does not record the same answer twice, but does record a changed one', () => {
    const dir = newDir();
    const store = new RecordingStore(dir);

    expect(store.record(entryFor(base, rawAnswers(0.4)))).toBe(true);
    expect(
      store.record(entryFor(base, rawAnswers(0.4), { recordedAt: '2031-01-01T00:00:00.000Z' })),
    ).toBe(false);
    expect(linesOf(userFileIn(dir))).toHaveLength(1);

    expect(store.record(entryFor(base, rawAnswers(0.5)))).toBe(true);
    expect(linesOf(userFileIn(dir))).toHaveLength(2);
    expect(store.lookup(key)?.raw).toEqual(rawAnswers(0.5));
    expect(new RecordingStore(dir).lookup(key)?.raw).toEqual(rawAnswers(0.5));
  });

  it('lets a later line win and a user recording beat a sample', () => {
    const dir = newDir();
    writeLines(sampleFileIn(dir), [
      JSON.stringify(entryFor(base, rawAnswers(0.1))),
      JSON.stringify(entryFor(base, rawAnswers(0.2))),
    ]);
    const store = new RecordingStore(dir);
    expect(store.lookup(key)?.raw).toEqual(rawAnswers(0.2));
    expect(store.counts()).toEqual({ user: 0, samples: 1 });

    store.record(entryFor(base, rawAnswers(0.3)));

    expect(store.lookup(key)?.raw).toEqual(rawAnswers(0.3));
    expect(store.counts()).toEqual({ user: 1, samples: 1 });
  });

  it('reads sample files in name order, so a later file wins', () => {
    const dir = newDir();
    writeLines(sampleFileIn(dir, 'b.jsonl'), [JSON.stringify(entryFor(base, rawAnswers(0.2)))]);
    writeLines(sampleFileIn(dir, 'a.jsonl'), [JSON.stringify(entryFor(base, rawAnswers(0.1)))]);

    expect(new RecordingStore(dir).lookup(key)?.raw).toEqual(rawAnswers(0.2));
  });

  it('reports skipped lines by file and line number, without their content', () => {
    const dir = newDir();
    writeLines(sampleFileIn(dir), [
      JSON.stringify(entryFor(base, rawAnswers(0.1))),
      'secret-looking text',
    ]);
    writeLines(userFileIn(dir), ['{', '', JSON.stringify(entryFor(base, rawAnswers(0.2)))]);
    const lines: string[] = [];

    const store = new RecordingStore(dir, capturingLogger(lines));

    expect(store.warnings).toEqual(['samples/demo.jsonl:2', 'user/recordings.jsonl:1']);
    expect(store.counts()).toEqual({ user: 1, samples: 1 });
    expect(lines.filter((line) => line.startsWith('WARN'))).toHaveLength(1);
    expect(lines.join('\n')).not.toContain('secret-looking');
  });

  it('requires a complete entry: version, key, time and answer', () => {
    const dir = newDir();
    const good = entryFor(base, rawAnswers(0.1));
    const { recordedAt: _recordedAt, ...noTime } = good;
    const { raw: _raw, ...noAnswer } = good;
    writeLines(userFileIn(dir), [
      JSON.stringify(noTime),
      JSON.stringify(noAnswer),
      JSON.stringify({ ...good, raw: null }),
      JSON.stringify({
        ...good,
        upstreamMs: 'slow',
        responseModel: 7,
        meta: { scenarioId: 3, label: 'ok' },
      }),
    ]);

    const store = new RecordingStore(dir);

    expect(store.warnings).toHaveLength(3);
    expect(store.lookup(key)).toEqual({
      ...good,
      upstreamMs: null,
      responseModel: null,
      meta: { label: 'ok' },
    });
  });

  it('notices changes made to the files without a restart', () => {
    const dir = newDir();
    const store = new RecordingStore(dir);
    expect(store.lookup(key)).toBeNull();

    writeLines(sampleFileIn(dir), [JSON.stringify(entryFor(base, rawAnswers(0.1)))]);
    expect(store.lookup(key)?.raw).toEqual(rawAnswers(0.1));

    writeLines(userFileIn(dir), [JSON.stringify(entryFor(base, rawAnswers(0.2)))]);
    expect(store.lookup(key)?.raw).toEqual(rawAnswers(0.2));

    fs.rmSync(sampleFileIn(dir));
    fs.rmSync(userFileIn(dir));
    expect(store.lookup(key)).toBeNull();
    expect(store.counts()).toEqual({ user: 0, samples: 0 });
  });

  it('reads files with a byte order mark and Windows line endings', () => {
    const dir = newDir();
    fs.mkdirSync(path.dirname(sampleFileIn(dir)), { recursive: true });
    const text = [entryFor(base, rawAnswers(0.1)), entryFor(canonical(edited()), rawAnswers(0.2))]
      .map((entry) => JSON.stringify(entry))
      .join('\r\n');
    fs.writeFileSync(sampleFileIn(dir), `\ufeff${text}\r\n`, 'utf8');

    const store = new RecordingStore(dir);

    expect(store.warnings).toEqual([]);
    expect(store.counts().samples).toBe(2);
  });

  it('starts a new line when the file does not end with one', () => {
    const dir = newDir();
    fs.mkdirSync(path.dirname(userFileIn(dir)), { recursive: true });
    fs.writeFileSync(userFileIn(dir), JSON.stringify(entryFor(base, rawAnswers(0.1))), 'utf8');
    const store = new RecordingStore(dir);

    store.record(entryFor(canonical(edited()), rawAnswers(0.2)));

    expect(linesOf(userFileIn(dir))).toHaveLength(2);
    expect(new RecordingStore(dir).counts().user).toBe(2);
    expect(new RecordingStore(dir).warnings).toEqual([]);
  });

  it('clears only the user recordings, and reload reads the files again', () => {
    const dir = newDir();
    writeLines(sampleFileIn(dir), [JSON.stringify(entryFor(base, rawAnswers(0.1)))]);
    const store = new RecordingStore(dir);
    store.record(entryFor(base, rawAnswers(0.2)));

    store.clearUser();

    expect(fs.existsSync(userFileIn(dir))).toBe(false);
    expect(store.counts()).toEqual({ user: 0, samples: 1 });
    expect(store.lookup(key)?.raw).toEqual(rawAnswers(0.1));

    store.clearUser();
    store.reload();
    expect(store.counts()).toEqual({ user: 0, samples: 1 });
  });
});
