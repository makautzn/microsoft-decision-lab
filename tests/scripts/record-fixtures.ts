import fs from 'node:fs';
import path from 'node:path';
import {
  DatasetManifestSchema,
  ScenarioSchema,
  type DatasetManifest,
  type DatasetRecord,
  type DecisionRequest,
  type ImageAsset,
  type Scenario,
} from '@shared/index';
import type { RecordJob } from '../../scripts/recording/jobs';
import { requestKey, type RecordingEntry } from '../../server/recordings';

export const fraudQuestion = { type: 'noul', instructions: 'Is this order fraudulent?' } as const;

export const evaluation = {
  datasetId: 'orders',
  stateMode: 'template',
  stateTemplate: 'Order {{order_id}}: {{notes}}',
  questions: { fraud: fraudQuestion },
  targets: [{ kind: 'binary', question: 'fraud', labelColumn: 'is_fraud', positive: true }],
  idColumn: 'order_id',
};

export const manifestFor = (recordCount: number): DatasetManifest =>
  DatasetManifestSchema.parse({
    id: 'orders',
    title: 'Orders',
    description: 'Orders for the recording tests.',
    track: 'fraud',
    kind: 'synthetic',
    recordCount,
    generatedBy: 'tests',
    fields: [
      { name: 'order_id', role: 'id', type: 'string', description: 'The order.' },
      { name: 'notes', role: 'state', type: 'string', description: 'What the customer wrote.' },
      {
        name: 'is_fraud',
        role: 'label',
        type: 'boolean',
        description: 'Whether the order was fraud.',
      },
    ],
    idColumn: 'order_id',
    labelColumns: ['is_fraud'],
    card: {
      purpose: 'Tests.',
      composition: 'Generated in the test.',
      limitations: 'None.',
      intendedUse: 'Tests.',
      notIntendedFor: 'Anything else.',
      labelling: 'By construction.',
      privacy: 'No personal data.',
    },
  });

export function orders(count: number): DatasetRecord[] {
  return Array.from({ length: count }, (_unused, index) => ({
    order_id: `o-${String(index + 1).padStart(3, '0')}`,
    notes: `Note ${index + 1}`,
    is_fraud: index % 4 === 0,
  }));
}

export function scenario(id: string, extra: Record<string, unknown> = {}): Scenario {
  return ScenarioSchema.parse({
    id,
    title: `Scenario ${id}`,
    summary: 'A scenario for the recording tests.',
    track: 'fraud',
    pattern: 'guard-actions',
    request: { state: `Example ${id}`, questions: { fraud: fraudQuestion } },
    ...extra,
  });
}

export const png: ImageAsset = { type: 'image', format: 'png', data_base64: 'AAAA' };

/** Writes scenarios and datasets where the lab's content loader looks for them. */
export function writeContent(
  root: string,
  files: {
    scenarios?: readonly Scenario[];
    datasets?: readonly { manifest: DatasetManifest; records: readonly DatasetRecord[] }[];
  },
): void {
  const write = (file: string, text: string): void => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, 'utf8');
  };
  for (const item of files.scenarios ?? []) {
    write(path.join(root, 'scenarios', `${item.id}.json`), `${JSON.stringify(item, null, 2)}\n`);
  }
  for (const { manifest, records } of files.datasets ?? []) {
    write(
      path.join(root, 'datasets', `${manifest.id}.manifest.json`),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    write(
      path.join(root, 'datasets', `${manifest.id}.jsonl`),
      records.map((record) => `${JSON.stringify(record)}\n`).join(''),
    );
  }
}

/** What the service sends back for a request with one noul question. */
export function rawAnswer(noul = 0.5): unknown {
  return {
    model: 'microsoft-decision-1.1',
    answers: { fraud: { type: 'noul', noul } },
    usage: { input_tokens: 10, output_tokens: 0, total_tokens: 10 },
  };
}

/** One request of a scenario, as the planner lists it. */
export function jobFor(
  scenarioId: string,
  n: number,
  source: RecordJob['source'] = 'dataset',
): RecordJob {
  const request: DecisionRequest = {
    state: `Order ${scenarioId}-${n}`,
    questions: { fraud: fraudQuestion },
  };
  return {
    key: requestKey(request),
    scenarioId,
    label: `${scenarioId} · ${n}`,
    source,
    ...(source === 'dataset' ? { rowId: `r${n}` } : {}),
    request,
  };
}

export const jobsFor = (scenarioId: string, count: number): RecordJob[] =>
  Array.from({ length: count }, (_unused, index) => jobFor(scenarioId, index + 1));

/** An item of a list the test knows is long enough; throws rather than returning undefined. */
export function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`There is no item at position ${index}.`);
  return item;
}

export const RECORDED_AT = '2025-01-02T03:04:05.000Z';

/** The recording the script would write for a job. */
export function entryFor(job: RecordJob, noul = 0.5): RecordingEntry {
  return {
    v: 1,
    key: job.key,
    recordedAt: RECORDED_AT,
    upstreamMs: 12,
    responseModel: 'microsoft-decision-1.1',
    raw: rawAnswer(noul),
    meta: { scenarioId: job.scenarioId, label: job.label },
  };
}
