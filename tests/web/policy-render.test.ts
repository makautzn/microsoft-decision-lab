import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EvalTask, SavedRun } from '@shared/index';
import { addRun, resetRunStore } from '../../web/src/eval/runStore';
import { modeName, modeNote } from '../../web/src/eval/results/text';
import { tabById } from '../../web/src/nav';
import PolicyTab from '../../web/src/tabs/policy';
import { scopeDefaults } from '../../web/src/tabs/policy/policyModel';
import {
  editField,
  enterPolicyScope,
  rememberDatasetRate,
  resetPolicyStore,
  runScope,
  selectTarget,
} from '../../web/src/tabs/policy/policyStore';
import { binaryTargetsOf, scoredRows } from '../../web/src/tabs/policy/scored';
import { makeSavedRun } from '../helpers/savedRun';

/*
 * The whole Policy tab rendered to markup on the server, with no browser: the session and the shell are faked,
 * and the settings are primed the way the tab's layout effect starts them, because effects do not run here.
 * This catches a section that throws in some state (no runs, no yes or no question, one class only, a typed
 * value that is not a number), a React warning, a NaN on the page, and the structure a screen reader depends
 * on: heading levels, names on controls, ids that labels point at, table captions and a text alternative for
 * every chart. How it looks and how it behaves under the mouse is for the browser tests.
 */

vi.mock('../../web/src/shell/SessionContext', () => ({
  useSession: () => ({ client: {}, info: {} }),
}));

vi.mock('../../web/src/shell/ShellContext', () => ({
  useShell: () => ({
    presenter: false,
    route: { tab: 'policy', params: new URLSearchParams() },
    navigate: vi.fn(),
    redact: (value: string | null | undefined) => value ?? '',
    setNotice: vi.fn(),
    openConnection: vi.fn(),
  }),
}));

afterEach(() => {
  resetPolicyStore();
  resetRunStore();
});

function pseudoRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const REGIONS = ['North', 'South', 'East', 'West'] as const;

type RunRow = SavedRun['rows'][number];

/** Orders with a model score, a current score, a region and a carrier; `fraudShare` of them are fraud. */
function orders(count: number, fraudShare: number): RunRow[] {
  const next = pseudoRandom(11);
  return Array.from({ length: count }, (_, index): RunRow => {
    const fraud = next() < fraudShare;
    const late = next() < 0.3;
    const region = REGIONS[index % REGIONS.length] ?? 'North';
    const lift = region === 'North' ? 0.18 : 0;
    const fraudScore = Math.min(1, (fraud ? 0.3 + next() * 0.69 : next() * 0.75) + lift);
    const currentScore = Math.min(1, (fraud ? 0.2 : 0) + next() * 0.8);
    return {
      id: `o${index + 1}`,
      record: {
        order_id: `o${index + 1}`,
        is_fraud: fraud,
        late,
        engine_score: currentScore,
        region,
        carrier: index % 25 === 0 ? 'Rare Freight' : 'Main Line',
      },
      answers: {
        fraud: { type: 'noul', probability: fraudScore },
        late: { type: 'noul', probability: next() },
      },
    };
  });
}

const TASK: EvalTask = {
  ...makeSavedRun().task,
  baselineColumn: 'engine_score',
  sliceColumns: ['region', 'carrier'],
};

const TWO_QUESTIONS: EvalTask = {
  ...TASK,
  questions: {
    fraud: { type: 'noul', instructions: 'Is this order fraudulent?' },
    late: { type: 'noul', instructions: 'Will it be late?' },
  },
  targets: [
    { kind: 'binary', question: 'fraud', labelColumn: 'is_fraud', positive: true },
    { kind: 'binary', question: 'late', labelColumn: 'late', positive: true },
  ],
};

function runOf(id: string, rows: RunRow[], overrides: Partial<SavedRun> = {}): SavedRun {
  return makeSavedRun({ id, label: 'Order risk at booking', task: TASK, rows, ...overrides });
}

interface Options {
  /** The dataset's suggested fraud share; null for a dataset that has none. */
  rate?: number | null;
  /** Which of the run's yes or no questions is picked. */
  target?: number;
}

/** Adds the run, which becomes the picked one, and puts the settings where the tab's layout effect would leave them. */
function open(run: SavedRun, { rate = 0.01, target = 0 }: Options = {}): void {
  addRun(run);
  rememberDatasetRate(run.task.datasetId, rate);
  const picked = binaryTargetsOf(run.task)[target];
  if (!picked) return;
  if (target > 0) selectTarget(run.id, target);
  const points = scoredRows(picked, run.task, run.rows).map((entry) => entry.point);
  enterPolicyScope(runScope(run.id, target), scopeDefaults(points, rate));
}

/** Starts from nothing, then opens the run. */
function prime(run: SavedRun, options: Options = {}): void {
  resetPolicyStore();
  resetRunStore();
  open(run, options);
}

function render(): string {
  const warnings = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const html = renderToStaticMarkup(
      createElement(FluentProvider, { theme: webLightTheme }, createElement(PolicyTab)),
    );
    expect(warnings.mock.calls).toEqual([]);
    return html;
  } finally {
    warnings.mockRestore();
  }
}

function plain(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<\/(p|li|h[1-6]|tr|div|section|figcaption|caption|button|label)>/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim();
}

/** What a screen reader says that is not in the text: names and values carried by attributes. */
function spoken(html: string): string {
  return [...html.matchAll(/\s(?:aria-label|aria-valuetext|value|title)="([^"]*)"/g)]
    .map((match) => match[1] ?? '')
    .join('\n');
}

function headings(html: string): string[] {
  return [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map(
    (match) => `h${match[1] ?? ''} ${plain(match[2] ?? '')}`,
  );
}

const hasName = (attributes: string, labelled: ReadonlySet<string>, content = ''): boolean => {
  const id = /\sid="([^"]+)"/.exec(attributes)?.[1] ?? '';
  return (
    /\saria-label="[^"]+"/.test(attributes) ||
    /\saria-labelledby="[^"]+"/.test(attributes) ||
    labelled.has(id) ||
    content.replace(/<[^>]+>/g, '').trim() !== ''
  );
};

/** Everything a screen reader needs that markup alone can get wrong; an empty list means none found. */
function structureProblems(html: string): string[] {
  const problems: string[] = [];

  const levels = [...html.matchAll(/<h([1-6])\b/g)].map((match) => Number(match[1]));
  if (levels.filter((level) => level === 1).length !== 1)
    problems.push('the page needs exactly one h1');
  levels.forEach((level, index) => {
    const before = levels[index - 1] ?? 0;
    if (level > before + 1) problems.push(`the heading level jumps from ${before} to ${level}`);
  });

  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1] ?? '');
  const known = new Set(ids);
  if (known.size !== ids.length) problems.push('two elements share an id');
  for (const tag of html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/g)) {
    for (const match of (tag[2] ?? '').matchAll(
      /\s(for|aria-labelledby|aria-describedby)="([^"]*)"/g,
    )) {
      for (const id of (match[2] ?? '').split(/\s+/).filter(Boolean)) {
        if (!known.has(id))
          problems.push(
            `${match[1] ?? ''} points at a missing id (${id}) in ${tag[0].slice(0, 160)}`,
          );
      }
    }
  }

  const labelled = new Set(
    [...html.matchAll(/<label\b[^>]*\sfor="([^"]+)"/g)].map((match) => match[1] ?? ''),
  );
  for (const match of html.matchAll(/<input\b([^>]*)>/g)) {
    const attributes = match[1] ?? '';
    if (!hasName(attributes, labelled))
      problems.push(`an input has no name (${attributes.slice(0, 80)})`);
    if (/\stype="range"/.test(attributes) && !/\saria-valuetext="[^"]+"/.test(attributes)) {
      problems.push('a slider has no text value');
    }
  }
  for (const match of html.matchAll(/<(button|select|textarea)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
    const attributes = match[2] ?? '';
    if (!hasName(attributes, labelled, match[3] ?? '')) {
      problems.push(`a ${match[1] ?? 'control'} has no name (${attributes.slice(0, 80)})`);
    }
  }

  for (const match of html.matchAll(/<table\b[\s\S]*?<\/table>/g)) {
    if (!/<caption\b/.test(match[0])) problems.push('a table has no caption');
    if (!/<th\b/.test(match[0])) problems.push('a table has no header cells');
  }
  for (const match of html.matchAll(/<svg\b([^>]*)\srole="img"([^>]*)>/g)) {
    if (!hasName(`${match[1] ?? ''} ${match[2] ?? ''}`, labelled))
      problems.push('a chart has no text alternative');
  }
  return problems;
}

const BAD = /NaN|Infinity|undefined|\[object|\bnull\b/;

/** The page is sound: no markup a screen reader trips on, and no broken number anywhere on it. */
function expectSound(html: string): void {
  expect(structureProblems(html)).toEqual([]);
  expect(`${plain(html)}\n${spoken(html)}`).not.toMatch(BAD);
}

const FULL_OUTLINE = [
  `h1 ${tabById('policy').label}`,
  'h2 Run to use',
  'h2 What each outcome costs',
  'h2 Fraud share in production',
  'h2 Approve, review and hold',
  'h2 What happens to 1,000 orders',
  'h3 What the bands catch and miss',
  'h3 Against the alternatives',
  'h2 Review capacity',
  'h2 Expected cost by threshold',
  'h2 How much fraud the first reviews catch',
  'h2 Calibration',
  'h2 Precision against recall',
  'h2 Compared with your current score',
  'h2 Who is flagged',
];

describe('the Policy tab on the server', () => {
  it('offers Evaluate and an import when there are no runs', () => {
    resetPolicyStore();
    resetRunStore();
    const html = render();
    expect(headings(html)).toEqual([`h1 ${tabById('policy').label}`]);
    expect(plain(html)).toContain('Open Evaluate');
    expect(plain(html)).toContain('Import a saved run');
    expectSound(html);
  });

  it('lays out every section of a full run under one h1', () => {
    const run = runOf('full', orders(400, 0.27));
    prime(run);
    const html = render();
    const text = plain(html);
    expect(headings(html)).toEqual(FULL_OUTLINE);
    expect(text).toContain(modeName(run.mode));
    expect(text).toContain(modeNote(run.mode));
    expect(text).toContain('Replace with your own numbers');
    expect(text).toContain('This lab never rejects an order automatically.');
    expect(html.match(/<svg\b[^>]*\srole="img"/g)).toHaveLength(4);
    expect(html.match(/\stype="range"/g)).toHaveLength(3);
    expectSound(html);
  });

  it('says what a live run is, in the words the Evaluate tab uses', () => {
    const run = runOf('live', orders(200, 0.27), { mode: 'live' });
    prime(run);
    const text = plain(render());
    expect(text).toContain(modeName('live'));
    expect(text).toContain(modeNote('live'));
  });

  it('lists every run in the picker', () => {
    prime(runOf('first', orders(120, 0.25)));
    open(runOf('second', orders(90, 0.25), { label: 'Second run', mode: 'live' }));
    const html = render();
    expect(plain(html)).toContain('Second run, 90 orders, Live calls');
    expect(plain(html)).toContain('Order risk at booking, 120 orders, Recorded replay');
    expectSound(html);
  });

  it('shows the second question, and its counts, once it is picked', () => {
    const rows = orders(200, 0.27);
    const late = rows.filter((row) => row.record.late === true).length;
    const fraud = rows.filter((row) => row.record.is_fraud === true).length;
    expect(late).not.toBe(fraud);

    const run = runOf('two', rows, { task: TWO_QUESTIONS });
    prime(run, { target: 1 });
    const second = render();
    expect(plain(second)).toMatch(/Question\s+fraud\s+late/);
    expect(plain(second)).toContain(`${late} fraud and ${rows.length - late} legitimate`);
    expectSound(second);

    prime(run, { target: 0 });
    expect(plain(render())).toContain(`${fraud} fraud and ${rows.length - fraud} legitimate`);
  });

  it('leaves out the current score and the groups when the task has neither', () => {
    prime(
      runOf('plain', orders(200, 0.27), {
        task: { ...TASK, baselineColumn: undefined, sliceColumns: [] },
      }),
    );
    const html = render();
    expect(headings(html)).not.toContain('h2 Compared with your current score');
    expect(plain(html)).toContain('This task has no group columns');
    expectSound(html);
  });

  it('explains a run with no yes or no question and offers Evaluate', () => {
    prime(runOf('none', orders(50, 0.27), { task: { ...TASK, targets: [] } }));
    const html = render();
    expect(headings(html)).toEqual([`h1 ${tabById('policy').label}`, 'h2 Run to use']);
    expect(plain(html)).toContain('This run has no yes or no question');
    expect(plain(html)).toContain('Open Evaluate');
    expectSound(html);
  });

  it('explains a run with one class only, and prices nothing', () => {
    prime(runOf('one', orders(80, 0)));
    const html = render();
    expect(headings(html)).toEqual([`h1 ${tabById('policy').label}`, 'h2 Run to use']);
    expect(plain(html)).toContain('Needs both fraud and legitimate orders');
    expectSound(html);
  });

  it('warns under 50 scored orders, marks small groups and still works', () => {
    prime(runOf('few', orders(30, 0.3)));
    const html = render();
    expect(plain(html)).toContain('Only 30 orders scored');
    expect(plain(html)).toContain('Small group');
    expect(headings(html)).toContain('h2 What happens to 1,000 orders');
    expectSound(html);
  });

  it('waits for the dataset share before it shows anything to set', () => {
    const run = runOf('loading', orders(200, 0.27));
    resetPolicyStore();
    resetRunStore();
    addRun(run);
    const html = render();
    expect(plain(html)).toContain('Loading the fraud share this dataset suggests.');
    expect(headings(html)).toEqual([`h1 ${tabById('policy').label}`, 'h2 Run to use']);
    expectSound(html);
  });

  it('starts from 1 percent, and says so, when the dataset suggests no fraud share', () => {
    prime(runOf('unsuggested', orders(300, 0.27)), { rate: null });
    const html = render();
    expect(plain(html)).toContain('This dataset gives no suggested fraud share');
    expect(html).toContain('aria-valuetext="1 percent"');
    expectSound(html);
  });

  it('keeps what was typed and says what the calculation uses when a number is not valid', () => {
    prime(runOf('typed', orders(300, 0.27)));
    editField('missedFraud', 'abc');
    editField('reviewCase', '');
    editField('baseRate', '150');
    const html = render();
    const text = plain(html);
    expect(html).toContain('value="abc"');
    expect(text).toContain('The calculation still uses $250');
    expect(text).toContain('The calculation still uses $8');
    expect(text).toContain('The calculation still uses 1 percent');
    expectSound(html);
  });

  it('names an empty review band and moves neither threshold', () => {
    prime(runOf('empty-band', orders(300, 0.27)));
    editField('reviewFrom', '90');
    editField('holdFrom', '50');
    const html = render();
    expect(plain(html)).toContain(
      'The review band is empty: Hold from (50 percent) is not above Review from (90 percent)',
    );
    expect(html).toContain('aria-valuetext="90 percent"');
    expect(html).toContain('aria-valuetext="50 percent"');
    expectSound(html);
  });

  it('says every order can be reviewed when the team can review more than arrives', () => {
    prime(runOf('capacity', orders(300, 0.27)));
    editField('ordersPerDay', '1000');
    editField('reviewsPerDay', '5000');
    const html = render();
    expect(plain(html)).toContain(
      'Your team can review more than arrives each day, so every order can be reviewed.',
    );
    expectSound(html);
  });

  it('renders a large run', () => {
    prime(runOf('large', orders(10000, 0.27)));
    expectSound(render());
  });
});
