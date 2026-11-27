import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LAB_LIMITS,
  type ContentWarning,
  type DatasetListResponse,
  type DatasetResponse,
  type ScenarioListResponse,
} from '@shared/index';
import { expectFailure, labFixture, type TestLab } from './helpers';

const fx = labFixture();

afterEach(() => {
  vi.restoreAllMocks();
});

const SCENARIOS = '/api/content/scenarios';
const DATASETS = '/api/content/datasets';

const scenariosDir = (lab: TestLab): string => path.join(lab.contentDir, 'scenarios');
const datasetsDir = (lab: TestLab): string => path.join(lab.contentDir, 'datasets');

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

const writeJson = (file: string, value: unknown): void =>
  write(file, JSON.stringify(value, null, 2));

const questions = () => ({ risky: { type: 'noul', instructions: 'Is it risky?' } });

const evaluation = (overrides: Record<string, unknown> = {}) => ({
  datasetId: 'orders-demo',
  stateMode: 'json',
  stateFields: ['notes'],
  questions: questions(),
  targets: [{ kind: 'binary', question: 'risky', labelColumn: 'is_fraud', positive: true }],
  ...overrides,
});

const scenario = (overrides: Record<string, unknown> = {}) => ({
  id: 'f1-order-screening',
  title: 'Order screening',
  summary: 'Screen an order at booking.',
  track: 'fraud',
  pattern: 'guard-actions',
  request: { state: 'x', questions: questions() },
  ...overrides,
});

const manifest = (overrides: Record<string, unknown> = {}) => ({
  id: 'orders-demo',
  title: 'Demo orders',
  description: 'A few synthetic orders.',
  track: 'fraud',
  kind: 'synthetic',
  recordCount: 2,
  generatedBy: 'tests',
  fields: [
    { name: 'order_id', role: 'id', type: 'string', description: 'Order identifier' },
    { name: 'notes', role: 'state', type: 'string', description: 'Free-text notes' },
    { name: 'flags', role: 'state', type: 'string[]', description: 'Risk flags' },
    { name: 'is_fraud', role: 'label', type: 'boolean', description: 'Confirmed fraud' },
    { name: 'region', role: 'slice', type: 'string', description: 'Sales region' },
    {
      name: 'legacy_score',
      role: 'baseline',
      type: 'number',
      description: 'The current engine score',
    },
  ],
  idColumn: 'order_id',
  labelColumns: ['is_fraud'],
  sliceColumns: ['region'],
  baselineColumn: 'legacy_score',
  card: {
    purpose: 'Exercise the loader.',
    composition: 'Two orders.',
    limitations: 'Tiny.',
    intendedUse: 'Tests.',
    notIntendedFor: 'Anything else.',
    labelling: 'By hand.',
    privacy: 'Synthetic, no personal data.',
  },
  ...overrides,
});

const records = () => [
  {
    order_id: 'A1',
    notes: 'Address changed twice',
    flags: ['new_account'],
    is_fraud: true,
    region: 'EU',
    legacy_score: 0.7,
  },
  {
    order_id: 'A2',
    notes: 'Routine reorder',
    flags: [],
    is_fraud: false,
    region: 'US',
    legacy_score: 0.1,
  },
];

const jsonl = (rows: readonly unknown[]): string =>
  rows.map((row) => `${JSON.stringify(row)}\n`).join('');

function addDataset(
  lab: TestLab,
  id = 'orders-demo',
  rows: readonly unknown[] = records(),
  overrides: Record<string, unknown> = {},
): void {
  writeJson(path.join(datasetsDir(lab), `${id}.manifest.json`), manifest({ id, ...overrides }));
  write(path.join(datasetsDir(lab), `${id}.jsonl`), jsonl(rows));
}

async function scenariosOf(lab: TestLab): Promise<ScenarioListResponse> {
  const response = await lab.get(SCENARIOS);
  expect(response.status).toBe(200);
  return response.json as ScenarioListResponse;
}

async function datasetsOf(lab: TestLab): Promise<DatasetListResponse> {
  const response = await lab.get(DATASETS);
  expect(response.status).toBe(200);
  return response.json as DatasetListResponse;
}

const filesOf = (warnings: readonly ContentWarning[]): string[] =>
  warnings.map((warning) => warning.file).sort();

describe('scenarios', () => {
  it('serves an empty list when there is no scenarios folder, or it is empty', async () => {
    const lab = await fx.lab();
    expect(await scenariosOf(lab)).toEqual({ scenarios: [], warnings: [] });

    fs.mkdirSync(scenariosDir(lab));
    expect(await scenariosOf(lab)).toEqual({ scenarios: [], warnings: [] });
  });

  it('serves a valid scenario, with the schema defaults filled in', async () => {
    const lab = await fx.lab();
    writeJson(
      path.join(scenariosDir(lab), 'f1-order-screening.json'),
      scenario({ tags: ['orders'] }),
    );

    const body = await scenariosOf(lab);

    expect(body.warnings).toEqual([]);
    expect(body.scenarios).toHaveLength(1);
    expect(body.scenarios[0]).toMatchObject({
      id: 'f1-order-screening',
      track: 'fraud',
      pattern: 'guard-actions',
      tags: ['orders'],
      whatToNotice: [],
      fixtures: [],
      request: { state: 'x', questions: questions() },
    });
  });

  it('serves a scenario that can run over a dataset', async () => {
    const lab = await fx.lab();
    writeJson(path.join(scenariosDir(lab), 'f1.json'), scenario({ evaluation: evaluation() }));

    const body = await scenariosOf(lab);

    expect(body.warnings).toEqual([]);
    expect(body.scenarios[0]?.evaluation).toMatchObject({
      datasetId: 'orders-demo',
      targets: [{ kind: 'binary', question: 'risky', labelColumn: 'is_fraud', positive: true }],
    });
  });

  it('accepts a request that refers to an image the browser generates from a fixture', async () => {
    const lab = await fx.lab();
    const request = { state: 'Check the shipping label: image:label', questions: questions() };
    writeJson(
      path.join(scenariosDir(lab), 'with-fixture.json'),
      scenario({
        id: 'with-fixture',
        request,
        fixtures: [{ name: 'label', generator: 'shipping-label' }],
      }),
    );
    writeJson(
      path.join(scenariosDir(lab), 'without-fixture.json'),
      scenario({ id: 'without-fixture', request }),
    );

    const body = await scenariosOf(lab);

    expect(body.scenarios.map((entry) => entry.id)).toEqual(['with-fixture']);
    expect(filesOf(body.warnings)).toEqual(['scenarios/without-fixture.json']);
  });

  it('skips a scenario that is not valid, says why, and still serves the others', async () => {
    const lab = await fx.lab();
    const dir = scenariosDir(lab);
    writeJson(path.join(dir, 'good.json'), scenario({ id: 'good' }));
    write(path.join(dir, 'broken-json.json'), '{ "id": "broken-json", ');
    writeJson(path.join(dir, 'no-title.json'), {
      ...scenario({ id: 'no-title' }),
      title: undefined,
    });
    writeJson(
      path.join(dir, 'unknown-field.json'),
      scenario({ id: 'unknown-field', colour: 'blue' }),
    );
    writeJson(path.join(dir, 'bad-id.json'), scenario({ id: 'Not A Slug' }));
    writeJson(
      path.join(dir, 'bad-request.json'),
      scenario({
        id: 'bad-request',
        request: { state: 'x', questions: { risky: { type: 'noul', instructions: ' ' } } },
      }),
    );
    writeJson(
      path.join(dir, 'bad-evaluation.json'),
      scenario({
        id: 'bad-evaluation',
        evaluation: evaluation({
          targets: [
            {
              kind: 'binary',
              question: 'no-such-question',
              labelColumn: 'is_fraud',
              positive: true,
            },
          ],
        }),
      }),
    );
    write(path.join(dir, 'not-an-object.json'), '[1, 2, 3]');

    const body = await scenariosOf(lab);

    expect(body.scenarios.map((entry) => entry.id)).toEqual(['good']);
    expect(filesOf(body.warnings)).toEqual([
      'scenarios/bad-evaluation.json',
      'scenarios/bad-id.json',
      'scenarios/bad-request.json',
      'scenarios/broken-json.json',
      'scenarios/no-title.json',
      'scenarios/not-an-object.json',
      'scenarios/unknown-field.json',
    ]);
    for (const warning of body.warnings) expect(warning.message.length).toBeGreaterThan(0);
  });

  it('skips a second scenario that reuses an id', async () => {
    const lab = await fx.lab();
    writeJson(path.join(scenariosDir(lab), 'a.json'), scenario({ title: 'First' }));
    writeJson(path.join(scenariosDir(lab), 'b.json'), scenario({ title: 'Second' }));

    const body = await scenariosOf(lab);

    expect(body.scenarios.map((entry) => entry.title)).toEqual(['First']);
    expect(filesOf(body.warnings)).toEqual(['scenarios/b.json']);
  });

  it('ignores files that are not .json, and folders', async () => {
    const lab = await fx.lab();
    const dir = scenariosDir(lab);
    writeJson(path.join(dir, 'good.json'), scenario({ id: 'good' }));
    write(path.join(dir, 'notes.txt'), 'not a scenario');
    write(path.join(dir, 'README.md'), '# Not a scenario');
    fs.mkdirSync(path.join(dir, 'nested.json'));

    const body = await scenariosOf(lab);

    expect(body.scenarios.map((entry) => entry.id)).toEqual(['good']);
    expect(body.warnings).toEqual([]);
  });

  it('reads a file with a byte order mark', async () => {
    const lab = await fx.lab();
    write(
      path.join(scenariosDir(lab), 'bom.json'),
      `\ufeff${JSON.stringify(scenario({ id: 'bom' }))}`,
    );

    expect((await scenariosOf(lab)).scenarios.map((entry) => entry.id)).toEqual(['bom']);
  });

  it('orders scenarios by track, then pattern, then id, not by file name', async () => {
    const lab = await fx.lab();
    const dir = scenariosDir(lab);
    writeJson(
      path.join(dir, 'a.json'),
      scenario({ id: 'w-1', track: 'warmup', pattern: 'route-work' }),
    );
    writeJson(
      path.join(dir, 'b.json'),
      scenario({ id: 'f2', track: 'fraud', pattern: 'guard-actions' }),
    );
    writeJson(
      path.join(dir, 'c.json'),
      scenario({ id: 'f10', track: 'fraud', pattern: 'route-work' }),
    );
    writeJson(
      path.join(dir, 'd.json'),
      scenario({ id: 'f9', track: 'fraud', pattern: 'route-work' }),
    );

    expect((await scenariosOf(lab)).scenarios.map((entry) => entry.id)).toEqual([
      'f9',
      'f10',
      'f2',
      'w-1',
    ]);
  });

  it('shows edits on the next request without a restart', async () => {
    const lab = await fx.lab();
    const file = path.join(scenariosDir(lab), 'f1.json');
    writeJson(file, scenario({ title: 'Before' }));
    expect((await scenariosOf(lab)).scenarios[0]?.title).toBe('Before');

    writeJson(file, scenario({ title: 'After' }));
    expect((await scenariosOf(lab)).scenarios[0]?.title).toBe('After');

    write(file, '{ not json');
    expect(await scenariosOf(lab)).toMatchObject({
      scenarios: [],
      warnings: [{ file: 'scenarios/f1.json' }],
    });

    fs.rmSync(file);
    expect(await scenariosOf(lab)).toEqual({ scenarios: [], warnings: [] });
  });

  it('needs the session token', async () => {
    const lab = await fx.lab();

    expectFailure(await lab.get(SCENARIOS, { token: null }), 'lab_session_invalid');
  });
});

describe('datasets', () => {
  it('serves an empty list when there is no datasets folder, or it is empty', async () => {
    const lab = await fx.lab();
    expect(await datasetsOf(lab)).toEqual({ datasets: [], warnings: [] });

    fs.mkdirSync(datasetsDir(lab));
    expect(await datasetsOf(lab)).toEqual({ datasets: [], warnings: [] });
  });

  it('lists the manifests, ordered by id, without reading the records', async () => {
    const lab = await fx.lab();
    addDataset(lab, 'orders-b');
    addDataset(lab, 'orders-a');
    fs.rmSync(path.join(datasetsDir(lab), 'orders-a.jsonl'));

    const body = await datasetsOf(lab);

    expect(body.warnings).toEqual([]);
    expect(body.datasets.map((entry) => entry.id)).toEqual(['orders-a', 'orders-b']);
    expect(body.datasets[0]).toEqual(manifest({ id: 'orders-a' }));
  });

  it('warns about a manifest that is not valid or does not match its file name, and skips it', async () => {
    const lab = await fx.lab();
    const dir = datasetsDir(lab);
    addDataset(lab, 'good');
    write(path.join(dir, 'broken.manifest.json'), '{');
    writeJson(path.join(dir, 'no-title.manifest.json'), {
      ...manifest({ id: 'no-title' }),
      title: undefined,
    });
    writeJson(path.join(dir, 'renamed.manifest.json'), manifest({ id: 'something-else' }));
    write(path.join(dir, 'orphan.jsonl'), jsonl(records()));
    write(path.join(dir, 'notes.json'), '{}');

    const body = await datasetsOf(lab);

    expect(body.datasets.map((entry) => entry.id)).toEqual(['good']);
    expect(filesOf(body.warnings)).toEqual([
      'datasets/broken.manifest.json',
      'datasets/no-title.manifest.json',
      'datasets/renamed.manifest.json',
    ]);
  });

  it('serves a dataset: its manifest and its records, exactly as written', async () => {
    const lab = await fx.lab();
    addDataset(lab);

    const response = await lab.get(`${DATASETS}/orders-demo`);

    expect(response.status).toBe(200);
    const body = response.json as DatasetResponse;
    expect(body.manifest).toEqual(manifest());
    expect(body.records).toEqual(records());
  });

  it('reads records with Windows line endings, a byte order mark and blank lines', async () => {
    const lab = await fx.lab();
    addDataset(lab, 'orders-demo', []);
    const [first, second] = records();
    write(
      path.join(datasetsDir(lab), 'orders-demo.jsonl'),
      `\ufeff${JSON.stringify(first)}\r\n\r\n${JSON.stringify(second)}\r\n\r\n`,
    );

    const body = (await lab.get(`${DATASETS}/orders-demo`)).json as DatasetResponse;

    expect(body.records).toEqual(records());
  });

  it('still serves a dataset whose records only cause warnings', async () => {
    const lab = await fx.lab();
    addDataset(lab, 'orders-demo', [{ ...records()[0], surprise: 1 }, { order_id: 'A2' }], {
      recordCount: 5,
    });

    const response = await lab.get(`${DATASETS}/orders-demo`);

    expect(response.status).toBe(200);
    expect((response.json as DatasetResponse).records).toHaveLength(2);
  });

  it('shows edits on the next request without a restart', async () => {
    const lab = await fx.lab();
    addDataset(lab);
    expect(
      ((await lab.get(`${DATASETS}/orders-demo`)).json as DatasetResponse).records,
    ).toHaveLength(2);

    write(path.join(datasetsDir(lab), 'orders-demo.jsonl'), jsonl(records().slice(0, 1)));

    expect(
      ((await lab.get(`${DATASETS}/orders-demo`)).json as DatasetResponse).records,
    ).toHaveLength(1);
  });

  it('says not_found for a dataset that does not exist, or has lost its manifest or records', async () => {
    const lab = await fx.lab();
    addDataset(lab, 'no-records');
    fs.rmSync(path.join(datasetsDir(lab), 'no-records.jsonl'));
    write(path.join(datasetsDir(lab), 'no-manifest.jsonl'), jsonl(records()));

    for (const id of ['nothing-here', 'no-records', 'no-manifest']) {
      expectFailure(await lab.get(`${DATASETS}/${id}`), 'not_found');
    }
    expectFailure(
      await lab.get(`${DATASETS}/nothing-here`, { token: null }),
      'lab_session_invalid',
    );
  });

  describe('records that do not fit the manifest', () => {
    const issueCodes = (issues: readonly { code: string }[] | undefined): string[] =>
      (issues ?? []).map((issue) => issue.code);

    it.each([
      ['a record with no id', [{ ...records()[0], order_id: '' }], 'dataset.id.missing'],
      ['a repeated id', [records()[0], records()[0]], 'dataset.id.duplicate'],
      ['no records at all', [], 'dataset.empty'],
    ])('rejects %s', async (_label, rows, code) => {
      const lab = await fx.lab();
      addDataset(lab, 'orders-demo', rows);

      const error = expectFailure(await lab.get(`${DATASETS}/orders-demo`), 'unprocessable');

      expect(issueCodes(error.issues)).toContain(code);
    });

    it('rejects a line that is not JSON, naming the line', async () => {
      const lab = await fx.lab();
      addDataset(lab);
      write(
        path.join(datasetsDir(lab), 'orders-demo.jsonl'),
        `${JSON.stringify(records()[0])}\n{"order_id": \n[1, 2]\n`,
      );

      const error = expectFailure(await lab.get(`${DATASETS}/orders-demo`), 'unprocessable');

      expect(
        error.issues
          ?.filter((issue) => issue.severity === 'error')
          .map((issue) => [issue.code, issue.path]),
      ).toEqual([
        ['jsonl.syntax', 'line 2'],
        ['jsonl.not_object', 'line 3'],
      ]);
    });

    it('rejects a manifest that uses a column it does not declare', async () => {
      const lab = await fx.lab();
      addDataset(lab, 'orders-demo', records(), { labelColumns: ['is_fraud', 'undeclared_label'] });

      const error = expectFailure(await lab.get(`${DATASETS}/orders-demo`), 'unprocessable');

      expect(issueCodes(error.issues)).toContain('dataset.column.undeclared');
    });

    it('rejects a manifest that is not valid, or whose id is not its file name', async () => {
      const lab = await fx.lab();
      write(path.join(datasetsDir(lab), 'broken.manifest.json'), '{');
      write(path.join(datasetsDir(lab), 'broken.jsonl'), jsonl(records()));
      addDataset(lab, 'renamed');
      writeJson(
        path.join(datasetsDir(lab), 'renamed.manifest.json'),
        manifest({ id: 'something-else' }),
      );

      expectFailure(await lab.get(`${DATASETS}/broken`), 'unprocessable');
      expectFailure(await lab.get(`${DATASETS}/renamed`), 'unprocessable');
    });

    it('rejects a dataset with more records than the lab loads', async () => {
      const lab = await fx.lab();
      const rows = Array.from({ length: LAB_LIMITS.maxDatasetRows + 1 }, (_, index) => ({
        order_id: `R${index}`,
        is_fraud: false,
        region: 'EU',
        legacy_score: 0.5,
      }));
      addDataset(lab, 'orders-demo', rows);

      const error = expectFailure(await lab.get(`${DATASETS}/orders-demo`), 'unprocessable');

      expect(issueCodes(error.issues)).toEqual(['dataset.too_large']);
    });
  });
});

describe('dataset ids and the file system', () => {
  /** A complete, valid dataset one folder above `datasets`, which a path traversal would reach. */
  function plantSecret(lab: TestLab): void {
    writeJson(path.join(lab.contentDir, 'secret.manifest.json'), manifest({ id: 'secret' }));
    write(path.join(lab.contentDir, 'secret.jsonl'), jsonl(records()));
    write(path.join(datasetsDir(lab), 'orders-demo.jsonl'), jsonl(records()));
    writeJson(path.join(datasetsDir(lab), 'orders-demo.manifest.json'), manifest());
  }

  it.each([
    ['dot dot', '..'],
    ['dot dot and a name', '../secret'],
    ['an encoded slash', '..%2Fsecret'],
    ['an encoded backslash', '..%5Csecret'],
    ['encoded dots', '%2e%2e%2fsecret'],
    ['encoded dots and backslash', '%2e%2e%5csecret'],
    ['a double encoded slash', '..%252Fsecret'],
    ['a nested path', 'orders-demo/../../secret'],
    ['an absolute path', '%2Fetc%2Fpasswd'],
    ['a drive path', 'C%3A%5Cwindows%5Cwin.ini'],
    ['a file extension', 'orders-demo.manifest'],
    ['a trailing dot', 'orders-demo.'],
    ['a trailing space', 'orders-demo%20'],
    ['a null byte', 'orders-demo%00'],
    ['capital letters', 'ORDERS-DEMO'],
    ['an underscore', 'orders_demo'],
    ['a leading hyphen', '-orders-demo'],
    ['a name that is too long', `a${'b'.repeat(64)}`],
  ])('answers not_found for %s, and never reads a file', async (_label, id) => {
    const lab = await fx.lab();
    plantSecret(lab);
    const readFile = vi.spyOn(fs.promises, 'readFile');

    const response = await lab.get(`${DATASETS}/${id}`);

    expectFailure(response, 'not_found');
    expect(response.text).not.toContain('Demo orders');
    expect(readFile).not.toHaveBeenCalled();
  });

  it('answers with an error, never a crash, when the id is not valid percent-encoding', async () => {
    const lab = await fx.lab();
    plantSecret(lab);

    const response = await lab.get(`${DATASETS}/%E0%A4%A`);

    expect([400, 404]).toContain(response.status);
    expect(['invalid_request', 'not_found']).toContain(
      (response.json as { error: { code: string } }).error.code,
    );
    expect((await lab.get(`${DATASETS}/orders-demo`)).status).toBe(200);
  });

  it('serves a dataset whose id is as long as the pattern allows', async () => {
    const lab = await fx.lab();
    const id = `a${'b'.repeat(63)}`;
    addDataset(lab, id);

    const response = await lab.get(`${DATASETS}/${id}`);

    expect(response.status).toBe(200);
    expect((response.json as DatasetResponse).manifest.id).toBe(id);
  });
});
