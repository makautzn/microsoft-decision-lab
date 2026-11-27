import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FluentProvider, SSRProvider, webLightTheme } from '@fluentui/react-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DatasetManifestSchema,
  type DatasetListResponse,
  type DatasetRecord,
  type DatasetResponse,
  type DecideBody,
  type DecideSuccess,
  type EvalTask,
  type Question,
  type Scenario,
  type ScenarioListResponse,
  type SessionInfo,
} from '../../shared/index';
import { succeed, type LabClient } from '../../web/src/api/client';
import {
  loadCatalog,
  loadUpload,
  openDataset,
  openScenario,
  resetEvalStore,
  startRun,
} from '../../web/src/eval/evalStore';
import { parseUpload } from '../../web/src/eval/ingest';
import { resetRunStore } from '../../web/src/eval/runStore';
import EvaluateTab from '../../web/src/tabs/evaluate/index';

// The tab is drawn once on the server, with the session and shell hooks replaced, to catch what the tests of the
// engine and the store cannot: a component that throws, or that makes React log an error.
const mocked = vi.hoisted(() => ({ session: null as unknown, shell: null as unknown }));
vi.mock('../../web/src/shell/SessionContext', () => ({ useSession: () => mocked.session }));
vi.mock('../../web/src/shell/ShellContext', () => ({ useShell: () => mocked.shell }));

const manifest = DatasetManifestSchema.parse({
  id: 'orders-lab',
  title: 'Orders lab',
  description: 'Twelve orders to try the Evaluate tab on.',
  track: 'fraud',
  kind: 'synthetic',
  recordCount: 12,
  generatedBy: 'tests',
  fields: [
    { name: 'order_id', role: 'id', type: 'string', description: 'The order.' },
    { name: 'city', role: 'state', type: 'string', description: 'Where the order goes.' },
    {
      name: 'declared_value_usd',
      role: 'state',
      type: 'number',
      description: 'What the shipper declared.',
    },
    {
      name: 'is_fraud',
      role: 'label',
      type: 'boolean',
      description: 'Whether the order was fraudulent.',
    },
    { name: 'fraud_type', role: 'label', type: 'string', description: 'The kind of fraud.' },
    { name: 'segment', role: 'slice', type: 'string', description: 'The customer segment.' },
    { name: 'legacy_score', role: 'baseline', type: 'number', description: 'The old rule score.' },
  ],
  idColumn: 'order_id',
  labelColumns: ['is_fraud', 'fraud_type'],
  sliceColumns: ['segment'],
  baselineColumn: 'legacy_score',
  card: {
    purpose: 'Tests.',
    composition: 'Twelve rows.',
    limitations: 'Not real.',
    intendedUse: 'Unit tests.',
    notIntendedFor: 'Anything else.',
    labelling: 'By formula.',
    privacy: 'No personal data.',
  },
});

function makeRecords(): DatasetRecord[] {
  return Array.from({ length: 12 }, (_, index) => ({
    order_id: `o${index + 1}`,
    city: index % 2 === 0 ? 'Rotterdam' : 'Antwerp',
    declared_value_usd: 100 + index,
    is_fraud: index % 4 === 0,
    fraud_type: index === 4 ? 'double_brokering' : index % 4 === 0 ? 'identity_theft' : 'none',
    segment: index < 6 ? 'new' : 'repeat',
    legacy_score: index / 12,
  }));
}

const isFraud: Question = { type: 'noul', instructions: 'Is this order fraudulent?' };
const fraudType: Question = {
  type: 'choice',
  instructions: 'Which kind of fraud is it?',
  criteria: { identity_theft: null, double_brokering: null, none: null },
};

const task: EvalTask = {
  datasetId: 'orders-lab',
  stateMode: 'template',
  stateTemplate: 'Order to {{city}}, declared {{declared_value_usd}} USD',
  stateFields: [],
  questions: { is_fraud: isFraud, fraud_type: fraudType },
  targets: [
    { kind: 'binary', question: 'is_fraud', labelColumn: 'is_fraud', positive: true },
    { kind: 'multiclass', question: 'fraud_type', labelColumn: 'fraud_type' },
  ],
  sliceColumns: ['segment'],
  baselineColumn: 'legacy_score',
  idColumn: 'order_id',
};

const scenario: Scenario = {
  id: 'f-test',
  title: 'Test scenario',
  summary: 'A scenario for the render tests.',
  track: 'fraud',
  pattern: 'triage-at-scale',
  tags: [],
  whatToNotice: [],
  request: { state: 'Order to Rotterdam', questions: { is_fraud: isFraud } },
  fixtures: [],
  evaluation: task,
};

function answer(): DecideSuccess {
  return {
    ok: true,
    result: {
      model: 'test-model',
      answers: {
        is_fraud: { type: 'noul', probability: 0.7 },
        fraud_type: {
          type: 'choice',
          choice: 'none',
          confidence: 0.8,
          probabilities: { identity_theft: 0.1, double_brokering: 0.1, none: 0.8 },
        },
      },
      usage: { inputTokens: 100, outputTokens: 4, totalTokens: 104 },
    },
    raw: {},
    timing: { upstreamMs: 80, totalMs: 95, attempts: 1 },
    model: { deployment: 'test', responseModel: null },
    warnings: [],
    source: 'live',
  };
}

function deferred(): { promise: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** `gate` holds every answer back until it is released. */
function fakeClient(gate?: Promise<void>): LabClient {
  return {
    datasets: async () => succeed<DatasetListResponse>({ datasets: [manifest], warnings: [] }),
    dataset: async () => succeed<DatasetResponse>({ manifest, records: makeRecords() }),
    scenarios: async () => succeed<ScenarioListResponse>({ scenarios: [scenario], warnings: [] }),
    decide: async (_body: DecideBody) => {
      if (gate) await gate;
      return succeed(answer());
    },
  } as unknown as LabClient;
}

function setSession(client: LabClient, mode: 'live' | 'recorded' = 'live'): void {
  const info = {
    mode,
    connection: { configured: true },
    server: { maxConcurrency: 4 },
  } as unknown as SessionInfo;
  mocked.session = { client, info };
  mocked.shell = {
    route: { tab: 'evaluate', params: new URLSearchParams() },
    setNotice: () => undefined,
  };
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
};

/** The page as a reader gets it: tags gone, entities decoded and every run of space made one. */
function textOf(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/\s+/g, ' ')
    .trim();
}

function headings(html: string, tag: 'h1' | 'h2'): string[] {
  return [...html.matchAll(new RegExp(`<${tag}[^>]*>(.*?)</${tag}>`, 'g'))].map((match) =>
    textOf(match[1] ?? ''),
  );
}

/** The text from one phrase up to the next, to look at one part of the page. */
function between(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  const end = start < 0 ? -1 : text.indexOf(to, start + from.length);
  if (end < 0) throw new Error(`The page has no part from "${from}" to "${to}".`);
  return text.slice(start, end).trim();
}

function render(): { html: string; text: string } {
  const html = renderToStaticMarkup(
    createElement(
      SSRProvider,
      null,
      createElement(FluentProvider, { theme: webLightTheme }, createElement(EvaluateTab)),
    ),
  );
  return { html, text: textOf(html) };
}

/** Columns the model must never be offered as input. */
const NEVER_INPUTS = ['is_fraud', 'fraud_type', 'segment', 'legacy_score'];

let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  resetEvalStore();
  resetRunStore();
  errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  expect(errors.mock.calls).toEqual([]);
  errors.mockRestore();
});

describe('the Evaluate tab, drawn on the server', () => {
  it('reads as one flow from the top down, and says what to do first', () => {
    setSession(fakeClient());
    const { html, text } = render();

    expect(headings(html, 'h1')).toEqual(['Evaluate']);
    expect(headings(html, 'h2').map((title) => title.replace(/\s*\(\d+\)$/, ''))).toEqual([
      'Dataset',
      'What the model sees',
      'Questions',
      'What counts as correct',
      'Run the evaluation',
      'Results',
    ]);
    expect(text).toContain('Choose a dataset first.');
    expect(text).toContain('No runs yet.');
  });

  it('shows an example whole: its state, questions, targets, settings and cost', async () => {
    const client = fakeClient();
    setSession(client);
    await loadCatalog(client);
    await openScenario(client, 'f-test');
    const { html, text } = render();

    expect(text).toContain('Questions (2)');
    expect(text).toContain('Order to Rotterdam, declared 100 USD');
    expect(text).toContain('Yes or no: is_fraud');
    expect(text).toContain('One category: fraud_type');
    expect(text).toContain('This run covers 12 records');
    expect(text).toContain('Run on 12 records');
    expect(text).not.toContain('Recorded mode');
    expect(html).toContain('href="#/deploy?topic=rate-limited"');
  });

  it('never offers the correct answers, the grouping columns or the current score as input', async () => {
    const client = fakeClient();
    setSession(client);
    await loadCatalog(client);
    await openScenario(client, 'f-test');
    const { html, text } = render();

    expect(html).toContain('aria-label="Add city to the text"');
    expect(html).toContain('aria-label="Add declared_value_usd to the text"');
    for (const column of NEVER_INPUTS) expect(html).not.toContain(`Add ${column} to the text`);

    const preview = between(text, 'First 5 records', 'How often each correct answer appears');
    expect(preview).toContain('Rotterdam');
    for (const column of NEVER_INPUTS) expect(preview).not.toContain(column);
  });

  it('starts a dataset without questions, and names the one thing missing before a run', async () => {
    const client = fakeClient();
    setSession(client);
    await loadCatalog(client);
    await openDataset(client, 'orders-lab');
    const { text } = render();

    expect(text).toContain('No targets yet.');
    expect(between(text, 'Before you can run:', 'Results')).toBe(
      'Before you can run: Add at least one question.',
    );
  });

  it('shows progress and a way to cancel while a run is going, and the saved run after it', async () => {
    const gate = deferred();
    const client = fakeClient(gate.promise);
    setSession(client);
    await loadCatalog(client);
    await openScenario(client, 'f-test');
    const run = startRun({ client, mode: 'live', price: null, maxConcurrency: 4 });
    await tick();

    const during = render();
    expect(during.html).toContain('role="progressbar"');
    expect(during.html).toContain('aria-label="Run progress"');
    expect(during.text).toContain('Cancel run');
    expect(during.text).toContain('0 of 12 rows, 0 failed, 0 input tokens');
    expect(during.text).not.toContain('Run on 12 records');

    gate.release();
    await run;
    const after = render();
    expect(after.text).toContain('Run finished. 12 of 12 rows, 0 failed, 1,200 input tokens.');
    expect(after.text).toContain('Saved runs (1)');
    expect(after.text).toContain('Show results');
    expect(after.html).toContain('aria-label="Showing results for “Test scenario”"');
    expect(after.text).toContain('Run on 12 records');
  });

  it('says that a recorded session replays its answers, and that a row without a recording fails', async () => {
    const client = fakeClient();
    setSession(client, 'recorded');
    await loadCatalog(client);
    await openScenario(client, 'f-test');
    const { text } = render();

    expect(text).toContain(
      'Recorded mode replays answers from recordings, and a row without a recording fails.',
    );
  });

  it('lets the person say what each column of an uploaded file is for, and says the data is theirs', () => {
    const client = fakeClient();
    setSession(client);
    const parsed = parseUpload(
      'id,city,amount,is_fraud\na1,Rotterdam,10,true\na2,Antwerp,20,false\n',
      'orders.csv',
    );
    if (!parsed.ok) throw new Error(parsed.message);
    loadUpload(parsed.upload);
    const { html, text } = render();

    expect(text).toContain('Columns in orders.csv');
    expect(text).toContain('Uploaded by you');
    expect(html).toContain('<select');
    expect(text).toContain('Shown to the model');
    expect(text).toContain('Correct answer');
  });
});
