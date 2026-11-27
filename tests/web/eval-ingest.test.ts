import { describe, expect, it } from 'vitest';
import {
  DATASET_ID_PATTERN,
  DatasetManifestSchema,
  LAB_LIMITS,
  checkDatasetRecords,
  labError,
  type DatasetManifest,
} from '../../shared/index';
import { fail, succeed, type LabClient } from '../../web/src/api/client';
import { formatInteger } from '../../web/src/format';
import {
  GENERATED_ID_COLUMN,
  UNSUPPORTED_FORMAT_MESSAGE,
  assignRole,
  buildUploadManifest,
  checkUpload,
  datasetFromUpload,
  fetchDataset,
  fetchDatasetCatalog,
  mappingFromManifest,
  normalizeMapping,
  parseUpload,
  roleOf,
  uploadDatasetId,
  type ColumnMapping,
  type ParsedUpload,
} from '../../web/src/eval/ingest';
import addressManifestJson from '../../datasets/address-change-requests.manifest.json';

const ORDERS_CSV = [
  'order_id,city,declared_value_usd,is_fraud,fraud_type,legacy_score,segment',
  'o1,Rotterdam,120.5,true,double_brokering,0.91,smb',
  'o2,"Dock 4, Unit 2",80,false,none,0.12,enterprise',
  'o3,Antwerp,,false,none,0.2,smb',
  'o4,Hamburg,1e3,true,identity_theft,0.77,smb',
].join('\n');

function upload(text: string, fileName: string): ParsedUpload {
  const result = parseUpload(text, fileName);
  if (!result.ok) throw new Error(`Expected the file to be read: ${result.message}`);
  return result.upload;
}

function rejection(text: string, fileName: string): string {
  const result = parseUpload(text, fileName);
  if (result.ok) throw new Error('Expected the file to be refused.');
  return result.message;
}

describe('parseUpload: delimited files', () => {
  it('reads a CSV, recognises numbers and booleans per column, and keeps quoted commas', () => {
    const parsed = upload(ORDERS_CSV, 'orders.csv');
    expect(parsed.format).toBe('csv');
    expect(parsed.columns).toEqual([
      'order_id',
      'city',
      'declared_value_usd',
      'is_fraud',
      'fraud_type',
      'legacy_score',
      'segment',
    ]);
    expect(parsed.types).toEqual({
      order_id: 'string',
      city: 'string',
      declared_value_usd: 'number',
      is_fraud: 'boolean',
      fraud_type: 'string',
      legacy_score: 'number',
      segment: 'string',
    });
    expect(parsed.records).toHaveLength(4);
    expect(parsed.records[0]).toEqual({
      order_id: 'o1',
      city: 'Rotterdam',
      declared_value_usd: 120.5,
      is_fraud: true,
      fraud_type: 'double_brokering',
      legacy_score: 0.91,
      segment: 'smb',
    });
    expect(parsed.records[1]?.city).toBe('Dock 4, Unit 2');
    expect(parsed.records[2]?.declared_value_usd).toBeNull();
    expect(parsed.records[3]?.declared_value_usd).toBe(1000);
    expect(parsed.warnings).toEqual([]);
  });

  it('guesses the id, the labels and the baseline from the column names', () => {
    expect(upload(ORDERS_CSV, 'orders.csv').suggested).toEqual({
      idColumn: 'order_id',
      labelColumns: ['is_fraud', 'fraud_type'],
      sliceColumns: [],
      baselineColumn: 'legacy_score',
    });
  });

  it('finds semicolons and reads tab-separated files', () => {
    const semicolons = upload('id;name;is_fraud\n1;Ann;true\n2;Bob;false', 'people.csv');
    expect(semicolons.columns).toEqual(['id', 'name', 'is_fraud']);
    expect(semicolons.records[1]).toEqual({ id: 2, name: 'Bob', is_fraud: false });

    const tabs = upload('id\tname\n1\tAnn\n2\tBob', 'people.tsv');
    expect(tabs.format).toBe('tsv');
    expect(tabs.columns).toEqual(['id', 'name']);
  });

  it('keeps a number with many digits as text, because it is an identifier', () => {
    const parsed = upload(
      'tracking,is_fraud\n1234567890123456789,true\n1234567890123456780,false',
      'tracking.csv',
    );
    expect(parsed.types.tracking).toBe('string');
    expect(parsed.records[0]?.tracking).toBe('1234567890123456789');
  });

  it('changes column names a template cannot use, and says so', () => {
    const parsed = upload(
      'id,Declared value (USD),Declared value (USD),,2024 total,is_fraud\n1,1,2,3,4,true\n2,5,6,7,8,false',
      'odd.csv',
    );
    expect(parsed.columns).toEqual([
      'id',
      'Declared_value_USD',
      'Declared_value_USD_2',
      'column_4',
      'column_2024_total',
      'is_fraud',
    ]);
    expect(parsed.warnings).toHaveLength(1);
    expect(parsed.warnings[0]).toContain('"Declared value (USD)" is now "Declared_value_USD"');
    expect(parsed.records[0]).toMatchObject({
      Declared_value_USD: 1,
      Declared_value_USD_2: 2,
      column_4: 3,
    });
  });

  it('copes with a byte order mark, blank lines, short rows and extra cells', () => {
    const parsed = upload('\uFEFFid,name,note\n1,Ann\n\n2,Bob,late,extra\n', 'messy.csv');
    expect(parsed.columns).toEqual(['id', 'name', 'note']);
    expect(parsed.records).toEqual([
      { id: 1, name: 'Ann', note: null },
      { id: 2, name: 'Bob', note: 'late' },
    ]);
    expect(parsed.warnings.join(' ')).toMatch(/1 row had more cells than the header row/);
  });

  it('adds a row number when no column is different for every record', () => {
    const parsed = upload(
      'city,is_fraud\nRotterdam,true\nRotterdam,false\nAntwerp,false',
      'cities.csv',
    );
    expect(parsed.generatedIdColumn).toBe(GENERATED_ID_COLUMN);
    expect(parsed.columns).toEqual([GENERATED_ID_COLUMN, 'city', 'is_fraud']);
    expect(parsed.records.map((record) => record[GENERATED_ID_COLUMN])).toEqual([1, 2, 3]);
    expect(parsed.suggested.idColumn).toBe(GENERATED_ID_COLUMN);
    expect(parsed.suggested.labelColumns).toEqual(['is_fraud']);
  });

  it('does not reuse the name of a column that is already there for the added row number', () => {
    const parsed = upload('row_number,city\n1,A\n1,B', 'rows.csv');
    expect(parsed.generatedIdColumn).toBe('row_number_2');
    expect(parsed.columns[0]).toBe('row_number_2');
  });

  it('suggests the last column as the label when it has a few different values and no name gives it away', () => {
    expect(
      upload('id,notes,outcome_code\n1,a,x\n2,b,y\n3,c,x', 'cases.csv').suggested.labelColumns,
    ).toEqual(['outcome_code']);
    expect(upload('id,notes\n1,a\n2,b\n3,c', 'cases.csv').suggested.labelColumns).toEqual([]);
  });
});

describe('parseUpload: JSON', () => {
  const json = JSON.stringify([
    { id: 'a', amount: 10, flag: true, tags: ['x', 'y'], meta: { k: 1 } },
    { id: 'b', amount: null, flag: false, tags: [], meta: { k: 2 } },
    { id: 'c', amount: 3, flag: true, tags: ['z'], extra: 'only here' },
  ]);

  it('reads an array of objects with their own types, lists included', () => {
    const parsed = upload(json, 'cases.json');
    expect(parsed.format).toBe('json');
    expect(parsed.columns).toEqual(['id', 'amount', 'flag', 'tags', 'meta', 'extra']);
    expect(parsed.types).toMatchObject({
      id: 'string',
      amount: 'number',
      flag: 'boolean',
      tags: 'string[]',
      meta: 'string',
      extra: 'string',
    });
    expect(parsed.records[0]).toMatchObject({
      amount: 10,
      flag: true,
      tags: ['x', 'y'],
      extra: null,
    });
    expect(parsed.records[2]?.extra).toBe('only here');
  });

  it('keeps nested objects as text and says so', () => {
    const parsed = upload(json, 'cases.json');
    expect(parsed.records[0]?.meta).toBe('{"k":1}');
    expect(parsed.warnings.join(' ')).toMatch(/"meta" held nested objects/);
  });

  it('treats a column of mixed kinds as text', () => {
    const parsed = upload('[{"v":1},{"v":"x"},{"v":true}]', 'mixed.json');
    expect(parsed.types.v).toBe('string');
    expect(parsed.records.map((record) => record.v)).toEqual(['1', 'x', 'true']);
    expect(parsed.warnings.join(' ')).toMatch(/"v" mixed different kinds of values/);
  });

  it('accepts JSON Lines saved with a .json extension', () => {
    expect(
      upload('{"id":1,"is_fraud":true}\n{"id":2,"is_fraud":false}', 'lines.json').records,
    ).toHaveLength(2);
  });

  it('refuses what is not an array of objects, in words that say how to fix it', () => {
    expect(rejection('{"a":1}', 'one.json')).toMatch(/must hold an array of objects/);
    expect(rejection('[{"a":1}, 2]', 'mixed.json')).toMatch(/Item 2 of the array is not an object/);
    expect(rejection('[{"a":1},', 'broken.json')).toMatch(/not valid JSON/);
    expect(rejection('[]', 'none.json')).toMatch(/has no records/);
  });
});

describe('parseUpload: JSON Lines', () => {
  it('reads one object per line', () => {
    const parsed = upload(
      '{"id":"a","amount":1.5,"is_fraud":true}\n\n{"id":"b","amount":2,"is_fraud":false}\n',
      'rows.jsonl',
    );
    expect(parsed.format).toBe('jsonl');
    expect(parsed.columns).toEqual(['id', 'amount', 'is_fraud']);
    expect(parsed.records[1]).toEqual({ id: 'b', amount: 2, is_fraud: false });
    expect(upload('{"id":"a"}', 'rows.ndjson').format).toBe('jsonl');
  });

  it('names the problem when a line cannot be read', () => {
    expect(rejection('{"id":"a"}\nnot json\n{"id":"c"}', 'rows.jsonl').length).toBeGreaterThan(0);
  });
});

describe('parseUpload: refusing a file', () => {
  it('gives a message for each problem', () => {
    expect(rejection('a,b', 'notes.txt')).toBe(UNSUPPORTED_FORMAT_MESSAGE);
    expect(rejection('a,b', 'no-extension')).toBe(UNSUPPORTED_FORMAT_MESSAGE);
    expect(rejection('  \n ', 'empty.csv')).toBe('"empty.csv" is empty.');
    expect(rejection('id,name\n', 'header.csv')).toBe('"header.csv" has no records.');
    expect(rejection('id,notes\n1,"never closed\n2,fine', 'quotes.csv')).toMatch(
      /quoted value is not closed/,
    );
  });

  it('uses only the file name, not the folders it came from', () => {
    expect(upload('id\n1', 'C:\\Users\\me\\Documents\\orders.csv').fileName).toBe('orders.csv');
  });

  it(`reads up to ${LAB_LIMITS.maxDatasetRows} records and refuses more`, () => {
    const rows = (count: number): string =>
      ['id', ...Array.from({ length: count }, (_, index) => String(index + 1))].join('\n');
    expect(upload(rows(LAB_LIMITS.maxDatasetRows), 'big.csv').records).toHaveLength(
      LAB_LIMITS.maxDatasetRows,
    );
    const message = rejection(rows(LAB_LIMITS.maxDatasetRows + 1), 'big.csv');
    expect(message).toContain(formatInteger(LAB_LIMITS.maxDatasetRows + 1));
    expect(message).toContain(formatInteger(LAB_LIMITS.maxDatasetRows));
    expect(message).toMatch(/sample/);
  });
});

describe('normalizeMapping', () => {
  it('gives each column one job: id, then label, then baseline, then slice', () => {
    expect(
      normalizeMapping(
        {
          idColumn: 'id',
          labelColumns: ['id', 'y', 'y', 'unknown'],
          sliceColumns: ['y', 'seg', 'id', 'base', 'seg'],
          baselineColumn: 'y',
        },
        ['id', 'y', 'seg', 'base'],
      ),
    ).toEqual({
      idColumn: 'id',
      labelColumns: ['y'],
      sliceColumns: ['seg', 'base'],
      baselineColumn: null,
    });
  });

  it('falls back to the first column when the id column is not there', () => {
    expect(
      normalizeMapping(
        { idColumn: 'gone', labelColumns: [], sliceColumns: [], baselineColumn: null },
        ['a', 'b'],
      ).idColumn,
    ).toBe('a');
  });
});

describe('roleOf and assignRole', () => {
  const mapping: ColumnMapping = {
    idColumn: 'id',
    labelColumns: ['y'],
    sliceColumns: ['seg'],
    baselineColumn: 'base',
  };

  it('reads the job of each column, and a column with none is read by the model', () => {
    expect(['id', 'y', 'seg', 'base', 'city'].map((column) => roleOf(column, mapping))).toEqual([
      'id',
      'label',
      'slice',
      'baseline',
      'state',
    ]);
  });

  it('moves a column to its new job and takes it from the old one', () => {
    expect(assignRole(mapping, 'y', 'slice')).toEqual({
      idColumn: 'id',
      labelColumns: [],
      sliceColumns: ['seg', 'y'],
      baselineColumn: 'base',
    });
    expect(assignRole(mapping, 'city', 'label').labelColumns).toEqual(['y', 'city']);
    expect(assignRole(mapping, 'seg', 'state')).toEqual({
      idColumn: 'id',
      labelColumns: ['y'],
      sliceColumns: [],
      baselineColumn: 'base',
    });
  });

  it('keeps one baseline and one id, and the column that lost its job is read by the model again', () => {
    const baseline = assignRole(mapping, 'seg', 'baseline');
    expect(baseline).toEqual({
      idColumn: 'id',
      labelColumns: ['y'],
      sliceColumns: [],
      baselineColumn: 'seg',
    });
    expect(roleOf('base', baseline)).toBe('state');
    const id = assignRole(mapping, 'city', 'id');
    expect(id.idColumn).toBe('city');
    expect(roleOf('id', id)).toBe('state');
  });

  it('does not leave the records without an id', () => {
    expect(assignRole(mapping, 'id', 'label')).toBe(mapping);
  });

  it('does not change the mapping it was given', () => {
    const before = JSON.stringify(mapping);
    assignRole(mapping, 'y', 'baseline');
    expect(JSON.stringify(mapping)).toBe(before);
  });
});

describe('uploadDatasetId', () => {
  it('makes an id that a server dataset never has', () => {
    expect(uploadDatasetId('My Orders (Q3).csv')).toBe('upload-my-orders-q3');
    expect(uploadDatasetId('C:\\data\\Claims.JSONL')).toBe('upload-claims');
  });

  it('always matches the dataset id pattern', () => {
    for (const name of ['###.csv', '.csv', `${'long-name-'.repeat(20)}.csv`, 'ünïcödé.csv']) {
      expect(DATASET_ID_PATTERN.test(uploadDatasetId(name))).toBe(true);
    }
    expect(uploadDatasetId('###.csv')).toBe('upload');
  });
});

describe('the dataset of an upload', () => {
  it('is a manifest that the schema accepts, and its card says the data is the user’s', () => {
    const parsed = upload(ORDERS_CSV, 'orders.csv');
    const { dataset, mapping, issues } = datasetFromUpload(parsed, {
      ...parsed.suggested,
      sliceColumns: ['segment'],
    });
    const manifest = DatasetManifestSchema.parse(dataset.manifest);

    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([]);
    expect(mapping.sliceColumns).toEqual(['segment']);
    expect(dataset.source).toBe('upload');
    expect(manifest).toMatchObject({
      id: 'upload-orders',
      kind: 'uploaded',
      track: 'warmup',
      recordCount: 4,
      idColumn: 'order_id',
      labelColumns: ['is_fraud', 'fraud_type'],
      sliceColumns: ['segment'],
      baselineColumn: 'legacy_score',
    });
    expect(manifest.generatedBy).toMatch(/Uploaded by you/);
    expect(manifest.card.composition).toMatch(/did not create or review/);
    expect(manifest.card.privacy).toMatch(/memory only/);
    const roles = Object.fromEntries(manifest.fields.map((field) => [field.name, field.role]));
    expect(roles).toEqual({
      order_id: 'id',
      city: 'state',
      declared_value_usd: 'state',
      is_fraud: 'label',
      fraud_type: 'label',
      legacy_score: 'baseline',
      segment: 'slice',
    });
    expect(
      checkDatasetRecords(manifest, dataset.records).filter((issue) => issue.severity === 'error'),
    ).toEqual([]);
  });

  it('describes the row number that the lab added', () => {
    const parsed = upload('city,is_fraud\nRotterdam,true\nRotterdam,false', 'cities.csv');
    const manifest = buildUploadManifest(parsed, parsed.suggested);
    expect(manifest.fields.find((field) => field.role === 'id')?.description).toMatch(
      /added by the lab/,
    );
  });

  it('applies the mapping rules before building', () => {
    const parsed = upload(ORDERS_CSV, 'orders.csv');
    const { mapping } = datasetFromUpload(parsed, {
      idColumn: 'order_id',
      labelColumns: ['is_fraud', 'order_id'],
      sliceColumns: ['is_fraud', 'city'],
      baselineColumn: null,
    });
    expect(mapping).toEqual({
      idColumn: 'order_id',
      labelColumns: ['is_fraud'],
      sliceColumns: ['city'],
      baselineColumn: null,
    });
  });
});

describe('checkUpload', () => {
  const codes = (text: string, mapping: Partial<ColumnMapping>): string[] => {
    const parsed = upload(text, 'check.csv');
    return checkUpload(parsed, { ...parsed.suggested, ...mapping }).map((issue) => issue.code);
  };

  it('is quiet about a good mapping', () => {
    expect(codes(ORDERS_CSV, {})).toEqual([]);
  });

  it('stops on an id that is missing or repeated', () => {
    expect(codes('id,city,is_fraud\n1,a,true\n1,b,false', { idColumn: 'id' })).toContain(
      'upload.id.duplicate',
    );
    expect(codes('id,city,is_fraud\n1,a,true\n,b,false', { idColumn: 'id' })).toContain(
      'upload.id.missing',
    );
  });

  it('stops without a label, or when nothing is left for the model to read', () => {
    expect(codes(ORDERS_CSV, { labelColumns: [] })).toContain('upload.label.none');
    expect(
      codes('id,is_fraud\n1,true\n2,false', { idColumn: 'id', labelColumns: ['is_fraud'] }),
    ).toContain('upload.state.none');
  });

  it('warns, without stopping, about a label that never changes and a baseline that is not a number', () => {
    const issues = (text: string, mapping: Partial<ColumnMapping>) => {
      const parsed = upload(text, 'check.csv');
      return checkUpload(parsed, { ...parsed.suggested, ...mapping });
    };
    const constant = issues('id,city,is_fraud\n1,a,true\n2,b,true', {});
    expect(constant.find((issue) => issue.code === 'upload.label.constant')?.severity).toBe(
      'warning',
    );
    const baseline = issues('id,city,is_fraud,rule\n1,a,true,x\n2,b,false,y', {
      baselineColumn: 'rule',
    });
    expect(baseline.find((issue) => issue.code === 'upload.baseline.type')?.severity).toBe(
      'warning',
    );
  });
});

describe('datasets on the server', () => {
  const manifest: DatasetManifest = DatasetManifestSchema.parse(addressManifestJson);
  const records = [{ request_id: 'r1', is_fraud: true }];

  it('lists them, copying the arrays', async () => {
    const list = {
      datasets: [manifest],
      warnings: [{ file: 'x.jsonl', message: 'Could not read x.jsonl.' }],
    };
    const client = { datasets: async () => succeed(list) } as unknown as Pick<
      LabClient,
      'datasets'
    >;
    const result = await fetchDatasetCatalog(client);
    expect(result).toEqual({ ok: true, value: list });
    if (result.ok) expect(result.value.datasets).not.toBe(list.datasets);
  });

  it('passes a failure through', async () => {
    const client = {
      datasets: async () => fail(labError('internal', 'The lab could not list datasets.')),
    } as unknown as Pick<LabClient, 'datasets'>;
    expect(await fetchDatasetCatalog(client)).toMatchObject({
      ok: false,
      error: { code: 'internal' },
    });
  });

  it('loads a dataset with its records, and refuses one without records', async () => {
    const client = {
      dataset: async (id: string) =>
        id === manifest.id ? succeed({ manifest, records }) : succeed({ manifest, records: [] }),
    } as unknown as Pick<LabClient, 'dataset'>;
    expect(await fetchDataset(client, manifest.id)).toEqual({
      ok: true,
      value: { manifest, records, source: 'builtin' },
    });
    const empty = await fetchDataset(client, 'other');
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.error.code).toBe('not_found');
      expect(empty.error.message).toContain(manifest.title);
    }
  });

  it('reads the mapping a manifest already declares', () => {
    expect(mappingFromManifest(manifest)).toEqual({
      idColumn: manifest.idColumn,
      labelColumns: [...manifest.labelColumns],
      sliceColumns: [...manifest.sliceColumns],
      baselineColumn: manifest.baselineColumn ?? null,
    });
  });
});
