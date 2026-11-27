import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FluentProvider, SSRProvider, webLightTheme } from '@fluentui/react-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DatasetManifestSchema,
  type DatasetRecord,
  type DecideBody,
  type DecideSuccess,
  type EvalTask,
  type LlmRequest,
  type LlmStatus,
  type LlmSuccess,
  type Question,
  type Scenario,
  type ScenarioListResponse,
  type SessionInfo,
} from '../../shared/index';
import { succeed, type LabClient } from '../../web/src/api/client';
import { resetRunStore } from '../../web/src/eval/runStore';
import { formatHash } from '../../web/src/nav';
import {
  loadScenarioCatalog,
  resetPlayground,
} from '../../web/src/tabs/playground/playgroundStore';
import { CompareSection } from '../../web/src/tabs/hybrid/CompareSection';
import { ConnectionForm } from '../../web/src/tabs/hybrid/ConnectionSection';
import { EscalationSection } from '../../web/src/tabs/hybrid/EscalationSection';
import type { ResolvedSource } from '../../web/src/tabs/hybrid/hybridPlan';
import {
  getHybridRunState,
  resetHybridRun,
  startHybridRun,
  type HybridRunInput,
} from '../../web/src/tabs/hybrid/hybridRun';
import HybridTab from '../../web/src/tabs/hybrid/index';
import { DEFAULT_SYSTEM_PROMPT } from '../../web/src/tabs/hybrid/llmPrompt';
import { PromptEditor } from '../../web/src/tabs/hybrid/PromptSection';
import { ResultsSection } from '../../web/src/tabs/hybrid/ResultsSection';
import { chooseRows } from '../../web/src/tabs/hybrid/rows';
import { RunSection } from '../../web/src/tabs/hybrid/RunSection';
import type { EvaluableScenario, HybridSource } from '../../web/src/tabs/hybrid/useHybridSource';

// The tab is drawn once on the server, with the session and shell hooks replaced, to catch what the tests of the
// logic cannot: a component that throws, that makes React log an error, or that says something wrong in words.
const mocked = vi.hoisted(() => ({ session: null as unknown, shell: null as unknown }));
vi.mock('../../web/src/shell/SessionContext', () => ({ useSession: () => mocked.session }));
vi.mock('../../web/src/shell/ShellContext', () => ({ useShell: () => mocked.shell }));

const F10 = 'f10-gate-then-llm-summary';
const MASK = '••••••';
const ORDERS = 40;

const manifest = DatasetManifestSchema.parse({
  id: 'orders-lab',
  title: 'Orders lab',
  description: 'Forty orders to try the Hybrid tab on.',
  track: 'fraud',
  kind: 'synthetic',
  recordCount: ORDERS,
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
  ],
  idColumn: 'order_id',
  labelColumns: ['is_fraud'],
  sliceColumns: [],
  card: {
    purpose: 'Tests.',
    composition: 'Forty rows.',
    limitations: 'Not real.',
    intendedUse: 'Unit tests.',
    notIntendedFor: 'Anything else.',
    labelling: 'By formula.',
    privacy: 'No personal data.',
  },
});

/** Every fourth order is fraud: 10 of 40. */
function makeRecords(count = ORDERS): DatasetRecord[] {
  return Array.from({ length: count }, (_, index) => ({
    order_id: `o${index + 1}`,
    city: index % 2 === 0 ? 'Rotterdam' : 'Antwerp',
    declared_value_usd: 100 + index,
    is_fraud: index % 4 === 0,
  }));
}

const isFraud: Question = { type: 'noul', instructions: 'Is this order fraudulent?' };

const task: EvalTask = {
  datasetId: 'orders-lab',
  stateMode: 'template',
  stateTemplate: 'Order to {{city}}, declared {{declared_value_usd}} USD',
  stateFields: [],
  questions: { is_fraud: isFraud },
  targets: [{ kind: 'binary', question: 'is_fraud', labelColumn: 'is_fraud', positive: true }],
  sliceColumns: [],
  idColumn: 'order_id',
};

/** One choice question and a multiclass target: nothing a cascade can split on. */
const kindTask: EvalTask = {
  ...task,
  questions: {
    kind: {
      type: 'choice',
      instructions: 'Which kind of order is it?',
      criteria: { local: null, export: null },
    },
  },
  targets: [{ kind: 'multiclass', question: 'kind', labelColumn: 'kind' }],
};

function scenarioOf(id: string, title: string): Scenario {
  return {
    id,
    title,
    summary: `${title}, for the render tests.`,
    track: 'fraud',
    pattern: 'triage-at-scale',
    tags: [],
    whatToNotice: [],
    request: { state: 'Order to Rotterdam', questions: { is_fraud: isFraud } },
    fixtures: [],
  };
}

const f10: EvaluableScenario = {
  ...scenarioOf(F10, 'Gate, then summarise'),
  evaluation: task,
  suggestedBands: { review: 0.3, hold: 0.7 },
};
const other: EvaluableScenario = { ...scenarioOf('f-other', 'Another example'), evaluation: task };
const kindScenario: EvaluableScenario = {
  ...scenarioOf('f-kind', 'Which kind'),
  evaluation: kindTask,
};
const referenceOnly: Scenario = scenarioOf('f-reference', 'Reference only');

const pageClient = {
  scenarios: async () =>
    succeed<ScenarioListResponse>({ scenarios: [f10, other, referenceOnly], warnings: [] }),
} as unknown as LabClient;

const SAVED: LlmStatus = {
  configured: true,
  endpoint: 'https://private-chat.example.com',
  deployment: 'private-chat-deployment',
  authKind: 'apiKey',
  tenantId: null,
  apiKeySet: true,
  source: 'ui',
  warnings: [],
  normalizedFrom: null,
};

interface SessionOptions {
  mode?: 'live' | 'recorded';
  configured?: boolean;
  hybridLlm?: boolean;
  presenter?: boolean;
}

function setSession({
  mode = 'live',
  configured = true,
  hybridLlm = false,
  presenter = false,
}: SessionOptions = {}): void {
  const info = {
    mode,
    connection: { configured },
    features: { hybridLlm },
    server: { maxConcurrency: 4 },
  } as unknown as SessionInfo;
  mocked.session = {
    client: pageClient,
    info,
    setMode: async () => succeed(info),
    refresh: async () => succeed(info),
  };
  mocked.shell = {
    route: { tab: 'hybrid', params: new URLSearchParams() },
    setNotice: () => undefined,
    presenter,
    setPresenter: () => undefined,
    redact: (value: string | null | undefined) => (presenter ? MASK : (value ?? '')),
    navigate: () => undefined,
    connectionOpen: false,
    openConnection: () => undefined,
  };
}

/** A source whose orders have loaded, as the page has it once the effects have run. */
function readySource(
  overrides: { scenario?: EvaluableScenario; records?: DatasetRecord[]; count?: number } = {},
): HybridSource {
  const { scenario = f10, records = makeRecords(), count = records.length } = overrides;
  return {
    list: { status: 'ready', scenarios: [f10, other] },
    scenario,
    select: () => undefined,
    orders: { status: 'ready', dataset: { manifest, records, source: 'builtin' } },
    retry: () => undefined,
    chosen: chooseRows(scenario.evaluation, records, count),
  };
}

// What the two models say about the order that sits at `index` in the records above.
function decisionProbability(index: number): number {
  if (index % 4 === 0) {
    const place = index / 4;
    return place < 6 ? 0.9 : place < 8 ? 0.5 : 0.1;
  }
  const place = index - Math.floor(index / 4) - 1;
  return place < 2 ? 0.9 : place < 8 ? 0.5 : 0.05;
}

/** The chat model gets every order right, but the third honest one (order o4). */
const chatSaysFraud = (index: number): boolean => (index === 3 ? true : index % 4 === 0);

function decided(index: number): DecideSuccess {
  return {
    ok: true,
    result: {
      model: 'test-model',
      answers: { is_fraud: { type: 'noul', probability: decisionProbability(index) } },
      usage: { inputTokens: 100, outputTokens: 4, totalTokens: 104 },
    },
    raw: {},
    timing: { upstreamMs: 80, totalMs: 90, attempts: 1 },
    model: { deployment: 'test', responseModel: null },
    warnings: [],
    source: 'live',
  };
}

function replied(index: number): LlmSuccess {
  const json = { is_fraud: { answer: chatSaysFraud(index), confidence: 0.8 } };
  return {
    ok: true,
    text: JSON.stringify(json),
    json,
    usage: { inputTokens: 220, outputTokens: 18, totalTokens: 238 },
    timing: { upstreamMs: 1100, totalMs: 1200, attempts: 1 },
    model: { deployment: 'private-deployment', responseModel: 'private-model' },
    finishReason: 'stop',
    warnings: [],
  };
}

/** The position of the order in the records, read from the text the order was turned into. */
function indexOfOrder(text: string): number {
  const match = /declared (\d+) USD/.exec(text);
  if (!match) throw new Error(`The request does not hold an order: ${text}`);
  return Number(match[1] ?? '') - 100;
}

const runClient = {
  decide: async (body: DecideBody) => succeed(decided(indexOfOrder(String(body.state)))),
  llm: async (body: LlmRequest) => succeed(replied(indexOfOrder(body.messages[1]?.content ?? ''))),
} as unknown as HybridRunInput['client'];

/** A clock that moves a second on every reading, so runs get different ids. */
function steppingClock(): () => number {
  let time = Date.UTC(2026, 0, 15, 9, 15, 0);
  return () => {
    time += 1000;
    return time;
  };
}

const ASK: ResolvedSource = { kind: 'ask' };

function runInput(): HybridRunInput {
  return {
    client: runClient,
    mode: 'live',
    maxConcurrency: 4,
    scenario: { id: F10, title: f10.title, suggestedBands: { review: 0.3, hold: 0.7 } },
    task,
    records: makeRecords(),
    decision: ASK,
    chat: ASK,
    decisionPrice: null,
    chatPrice: null,
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    maxOutputTokens: null,
    budgetUsd: null,
    now: steppingClock(),
  };
}

/** Both models answer the 40 orders, so the Results and Escalation sections have something to show. */
async function runBoth(): Promise<void> {
  expect(await startHybridRun(runInput())).toEqual({ started: true });
  expect(getHybridRunState().pair).not.toBeNull();
}

const announce = (): void => undefined;

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
};

/** The page as a reader gets it: styles and tags gone, entities decoded and every run of space made one. */
function textOf(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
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

function textsOf(html: string, tag: string): string[] {
  return [...html.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map(
    (match) => textOf(match[1] ?? ''),
  );
}

/** Every table row as the text of its cells. */
function rowsOf(html: string): string[][] {
  return [...html.matchAll(/<tr(?:\s[^>]*)?>([\s\S]*?)<\/tr>/g)].map((row) =>
    [...(row[1] ?? '').matchAll(/<t[dh](?:\s[^>]*)?>([\s\S]*?)<\/t[dh]>/g)].map((cell) =>
      textOf(cell[1] ?? ''),
    ),
  );
}

interface OptionView {
  value: string;
  label: string;
  selected: boolean;
}

function optionsOf(html: string): OptionView[] {
  return [...html.matchAll(/<option([^>]*)>([\s\S]*?)<\/option>/g)].map((match) => {
    const attributes = match[1] ?? '';
    return {
      value: /value="([^"]*)"/.exec(attributes)?.[1] ?? '',
      label: textOf(match[2] ?? ''),
      selected: /\sselected(?:=|\s|$)/.test(attributes),
    };
  });
}

function render(element: ReactElement): { html: string; text: string } {
  const html = renderToStaticMarkup(
    createElement(
      SSRProvider,
      null,
      createElement(FluentProvider, { theme: webLightTheme }, element),
    ),
  );
  return { html, text: textOf(html) };
}

// Words that would pick a winner. Two sentences say, on purpose, that the lab does not.
const CLAIMS =
  /\b(better|worse|winner|outperform\w*|beats?|wins?|superior|cheaper|faster|slower|more accurate|recommend\w*)\b/i;
const DISCLAIMERS = ['does not pick a winner', 'does not recommend values'];

function expectNoClaims(text: string): void {
  const copy = DISCLAIMERS.reduce((left, phrase) => left.split(phrase).join(' '), text);
  expect(CLAIMS.exec(copy)?.[0] ?? null).toBeNull();
}

function expectNoBrokenText(text: string): void {
  expect(/undefined|NaN|\[object Object\]/.exec(text)?.[0] ?? null).toBeNull();
}

let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  resetRunStore();
  resetPlayground();
  resetHybridRun();
  errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  expect(errors.mock.calls).toEqual([]);
  errors.mockRestore();
});

describe('the Hybrid tab, drawn on the server', () => {
  it('reads top to bottom, with one h1, six sections and a way on to the Pipeline tab', async () => {
    setSession({ hybridLlm: true });
    await loadScenarioCatalog(pageClient);
    const { html, text } = render(createElement(HybridTab));

    expect(headings(html, 'h1')).toEqual(['Hybrid']);
    expect(headings(html, 'h2')).toEqual([
      'Chat model',
      'What to compare',
      'Prompt',
      'Run',
      'Results',
      'Escalation',
    ]);
    expect(html).toContain(`href="${formatHash('pipeline', { preset: 'fraud-gate-llm' })}"`);
    expect(text).toContain('gate then summarise in the Pipeline tab');
    expectNoBrokenText(text);
    expectNoClaims(text);
  });

  it('offers the examples that have orders, and none that has not', async () => {
    setSession({ hybridLlm: true });
    await loadScenarioCatalog(pageClient);
    const { text } = render(createElement(HybridTab));

    expect(text).toContain('Gate, then summarise');
    expect(text).toContain('Another example');
    expect(text).not.toContain('Reference only');
  });

  it('says it is looking while it asks whether a chat model is connected', () => {
    setSession({ hybridLlm: false });
    expect(render(createElement(HybridTab)).text).toContain(
      'Checking for a chat model connection…',
    );

    setSession({ hybridLlm: true });
    expect(render(createElement(HybridTab)).text).toContain(
      'A chat model connection is saved. Reading its details…',
    );
  });

  it('keeps the prompt and the saved-run viewer closed until they are asked for', async () => {
    setSession({ hybridLlm: true });
    await loadScenarioCatalog(pageClient);
    const { html, text } = render(createElement(HybridTab));

    expect(html).toContain('aria-expanded="false"');
    expect(text).toContain('Prompt and exact request');
    expect(text).not.toContain('Show the exact request for one order');
    expect(text).not.toContain('System prompt');
  });

  it('says in Recorded mode that the chat model needs Live mode, and still takes a saved run', () => {
    setSession({ mode: 'recorded' });
    const { html, text } = render(createElement(HybridTab));

    expect(text).toContain(
      'Recorded mode replays Decision answers only. Switch to Live to use the chat model.',
    );
    expect(textsOf(html, 'button')).toEqual(
      expect.arrayContaining(['Switch to Live', 'Import a chat-model run']),
    );
    expect(html).not.toContain('aria-label="Chat model connection"');
    expect(text).toContain(
      'No results yet. Recorded mode replays Decision answers only, so the chat model side needs a saved run. Import one, then press the run button above.',
    );
    expectNoBrokenText(text);
    expectNoClaims(text);
  });

  it('says what it waits for before anything can run, and before any run has happened', () => {
    setSession({ hybridLlm: true });
    const { text } = render(createElement(HybridTab));

    expect(text).toContain('Before you can run: There are no orders to compare yet.');
    expect(text).toContain(
      'No results yet. Press the run button above, or import a saved run and then press it.',
    );
    expect(text).toContain(
      'Run both models above to see what a cascade would do on the same orders.',
    );
  });
});

describe('the chat model connection', () => {
  it('shows a saved connection without its key, and in Presenter mode without its endpoint and deployment', () => {
    setSession({ presenter: false });
    const open = render(
      createElement(ConnectionForm, { status: SAVED, onStatus: () => undefined }),
    );

    expect(open.html).toContain('aria-label="Chat model connection"');
    expect(open.text).toContain('Endpoint');
    expect(open.text).toContain('Deployment name');
    expect(open.text).toContain('Sign-in method');
    expect(open.text).toContain(
      'A key is set on the lab server. Enter it again to replace it, or when you change the endpoint or deployment.',
    );
    const keyField = /<input[^>]*type="password"[^>]*>/.exec(open.html)?.[0] ?? '';
    expect(keyField).not.toBe('');
    expect(keyField).not.toMatch(/value="[^"]+"/);
    expect(textsOf(open.html, 'button')).toEqual(
      expect.arrayContaining(['Test connection', 'Clear credentials']),
    );

    setSession({ presenter: true });
    const hidden = render(
      createElement(ConnectionForm, { status: SAVED, onStatus: () => undefined }),
    );

    expect(hidden.html).not.toContain('private-chat');
    expect(hidden.html).not.toContain('<form');
    expect(hidden.text).toContain(MASK);
    expect(hidden.text).toContain(
      'Presenter mode hides connection details so they stay off the screen.',
    );
    expect(textsOf(hidden.html, 'button')).toContain('Turn off Presenter mode to edit');
  });
});

describe('what to compare', () => {
  it('lists the examples with orders, chooses the first, and counts the orders', () => {
    setSession();
    const { html, text } = render(createElement(CompareSection, { source: readySource() }));

    expect(optionsOf(html)).toEqual([
      { value: F10, label: 'Gate, then summarise', selected: true },
      { value: 'f-other', label: 'Another example', selected: false },
    ]);
    expect(text).toContain('Orders to compare');
    expect(text).toMatch(/Orders in the example 40 Orders compared 40/);
    expect(text).toContain('Enter prices to see cost.');
    expect(text).toContain('Chat model input price per 1M tokens (USD)');
    expect(text).toContain('Chat model output price per 1M tokens (USD)');
    expect(text).toContain('Budget for the chat model run (USD, optional)');
    expect(html).toContain(`href="${formatHash('evaluate')}"`);
    expectNoBrokenText(text);
    expectNoClaims(text);
  });

  it('warns in Recorded mode when more orders are asked for than were recorded, and says it only there', () => {
    const source = readySource({ records: makeRecords(150), count: 120 });

    setSession({ mode: 'recorded' });
    const replayed = render(createElement(CompareSection, { source })).text;
    expect(replayed).toContain(
      'Recorded mode has saved Decision answers for the first 100 of these orders. The other 20 orders were not recorded, so Decision cannot answer them in Recorded mode. Choose 100 orders or fewer to replay them all.',
    );

    setSession({ mode: 'live' });
    expect(render(createElement(CompareSection, { source })).text).not.toContain(
      'Recorded mode has saved',
    );
  });
});

describe('the prompt', () => {
  it('shows the exact request for the first order, as it would be sent', () => {
    setSession();
    const { html, text } = render(createElement(PromptEditor, { source: readySource() }));

    expect(text).toContain('System prompt');
    expect(textsOf(html, 'button')).toEqual(
      expect.arrayContaining(['Reset to the default prompt', 'Copy the request']),
    );
    expect(text).toContain('Show the exact request for one order');
    const request =
      /<pre[^>]*aria-label="The exact request for the first order"[^>]*>([\s\S]*?)<\/pre>/.exec(
        html,
      )?.[1] ?? '';
    const sent = textOf(request);
    expect(sent).toContain('"type": "json_schema"');
    expect(sent).toContain('"additionalProperties": false');
    expect(sent).toContain('Order to Rotterdam, declared 100 USD');
    expect(sent).toContain('Is this order fraudulent?');
    expect(sent).not.toContain('temperature');
    expect(text).toContain('Reply length limit (tokens)');
  });

  it('waits for the orders before it can show a request', () => {
    setSession();
    const source: HybridSource = { ...readySource(), orders: { status: 'loading' }, chosen: null };

    expect(render(createElement(PromptEditor, { source })).text).toContain(
      'The request can be shown once the orders have loaded.',
    );
  });
});

describe('the run', () => {
  it('names what is missing, and offers the run only on what is connected', () => {
    setSession({ configured: true, hybridLlm: false });
    const unconnected = render(createElement(RunSection, { source: readySource(), announce }));
    expect(textsOf(unconnected.html, 'button')).toContain('Run Decision on 40 orders');
    expect(unconnected.text).toContain(
      'Before you can run: The chat model is not connected. Connect it above, or choose a saved chat-model run, to compare.',
    );

    setSession({ mode: 'recorded', hybridLlm: false });
    const replayed = render(createElement(RunSection, { source: readySource(), announce }));
    expect(replayed.text).toContain(
      'Recorded mode replays Decision answers only. Switch to Live to use the chat model, or import a saved chat-model run.',
    );
    expect(replayed.text).toContain('Replay the recorded Decision answers');

    setSession({ configured: true, hybridLlm: true });
    const connected = render(createElement(RunSection, { source: readySource(), announce }));
    expect(textsOf(connected.html, 'button')).toContain('Run on 40 orders');
    expect(connected.text).not.toContain('Before you can run');
    expect(connected.text).toContain(
      'Decision answers 40 orders, then the chat model answers the same ones.',
    );
    expectNoBrokenText(connected.text);
    expectNoClaims(connected.text);
  });
});

describe('after both models have answered the same orders', () => {
  it('shows how the chat model held up, then both runs side by side, with the caveat on its score', async () => {
    await runBoth();
    setSession({ hybridLlm: true });
    const { html, text } = render(
      createElement(ResultsSection, { source: readySource(), announce }),
    );

    expect(headings(html, 'h2')).toEqual(['Results']);
    expect(text).toContain('Decision run Decision (Live, 40 rows');
    expect(text).toContain('Chat model run Chat model (Live, 40 rows');
    expect(textsOf(html, 'h3')).toEqual(
      expect.arrayContaining(['Chat model health', 'Head to head', 'Save or import a run']),
    );

    const rows = rowsOf(html);
    expect(rows.find((cells) => cells[0] === 'Valid answer')).toEqual(['Valid answer', '40']);
    expect(rows.find((cells) => cells[0] === 'No reply')).toEqual(['No reply', '0']);
    expect(text).toContain('Valid answers 100.0% of 40 replies');
    expect(text).toContain('Input tokens per call 220');
    expect(text).toContain('Output tokens per call 18');
    expect(text).toMatch(/Latency, median \d[\d.,]* (ms|s) /);
    expect(text).toContain('Cost per 1,000 orders Enter prices to see cost');
    expect(text).toContain(
      "The chat model's score is its own stated confidence. It is not a calibrated probability, so compare ranking quality and decisions, not the probability values.",
    );
    expect(text).not.toContain('nothing to compare');
    expect(textsOf(html, 'button')).toEqual(
      expect.arrayContaining(['Save the chat-model run', 'Import a saved run']),
    );
    expect(text).toContain('Open the chat-model run in Evaluate results');
    expect(text).not.toContain('private-deployment');
    expect(text).not.toContain('private-model');
    expectNoBrokenText(text);
  });

  it('works out the cascade, and says how many orders go to the chat model', async () => {
    await runBoth();
    setSession({ hybridLlm: true });
    const { html, text } = render(
      createElement(EscalationSection, { source: readySource(), announce }),
    );

    expect(headings(html, 'h2')).toEqual(['Escalation']);
    expect(textsOf(html, 'h3')).toEqual(
      expect.arrayContaining(['Thresholds', 'Decisions', 'Cost and speed']),
    );
    expect(text).toContain(
      'The cascade sends 8 of 40 orders (20%) to the chat model and lets Decision decide the other 32.',
    );
    expect(text).toContain('It flags 8 of 10 positive orders with 3 false alarms.');
    expect(text).toContain(
      'Decision alone at 50% flags 8 of 10 positive orders with 8 false alarms.',
    );
    expect(text).toContain(
      'The chat model alone flags 10 of 10 positive orders with 1 false alarm.',
    );

    const rows = rowsOf(html);
    const decisions = ['Decision alone, flags from 50%', 'Chat model alone', 'Cascade'].map(
      (arm) => rows.find((cells) => cells[0] === arm)?.slice(0, 5) ?? [],
    );
    expect(decisions).toEqual([
      ['Decision alone, flags from 50%', '8', '8', '2', '22'],
      ['Chat model alone', '10', '1', '0', '29'],
      ['Cascade', '8', '3', '2', '27'],
    ]);

    const costs = rows.filter((cells) => /^\d+ \(\d+%\)$/.test(cells[1] ?? ''));
    expect(costs.map((cells) => [cells[0], cells[1]])).toEqual([
      ['Decision alone, flags from 50%', '0 (0%)'],
      ['Chat model alone', '40 (100%)'],
      ['Cascade', '8 (20%)'],
    ]);
    expect(costs[0]?.[2]).toMatch(/\$\d/);
    expect(costs[1]?.[2]).toBe('Enter prices to see cost');
    expect(costs[2]?.[2]).toBe('Enter prices to see cost');
    expect(text).toContain('Decision decides no below');
    expect(text).toContain('Decision decides yes from');
    expect(text).toContain(
      "Thresholds are the business's choice. The lab does not recommend values.",
    );
    expect(html).toMatch(/value="30"/);
    expect(html).toMatch(/value="70"/);
    expectNoBrokenText(text);
    expectNoClaims(text);
  });

  it('leaves the cascade out when the example has no yes-or-no target', () => {
    setSession({ hybridLlm: true });
    const { html, text } = render(
      createElement(EscalationSection, {
        source: readySource({ scenario: kindScenario }),
        announce,
      }),
    );

    expect(headings(html, 'h2')).toEqual(['Escalation']);
    expect(text).toContain(
      'A cascade sends the orders Decision is unsure about to the chat model, so it needs one yes-or-no target, such as fraud or not fraud. This example has none, so there is nothing to escalate.',
    );
    expect(text).not.toContain('Decision decides no below');
  });
});
