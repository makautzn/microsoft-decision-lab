import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LINKS, type LabMode } from '@shared/index';
import { tabById } from '../../web/src/nav';
import {
  defaultChain,
  moveStage,
  setStageEnabled,
  setStageSettles,
} from '../../web/src/tabs/pipeline/chain';
import { exampleOrderState } from '../../web/src/tabs/pipeline/orders';
import {
  PIPELINE_STORAGE_KEY,
  emptyStored,
  savePipeline,
} from '../../web/src/tabs/pipeline/persistence';
import { editChain, resetPipeline } from '../../web/src/tabs/pipeline/pipelineStore';
import {
  EXAMPLE_ORDER_ID,
  PIPELINE_PRESETS,
  STAGE_DEFINITIONS,
  STAGE_KINDS,
  presetById,
} from '../../web/src/tabs/pipeline/presets';
import { resetPlayground } from '../../web/src/tabs/playground/playgroundStore';
import { f10, f8, scenarios } from './pipeline-fixtures';
import {
  anchorsOf,
  buttonsOf,
  detailsOf,
  hygieneProblems,
  inputsOf,
  named,
  outlineOf,
  progressbarsOf,
  radiogroupLabel,
  radiosOf,
  sectionOf,
  selectsOf,
  skippedLevels,
  squash,
  stageRow,
  stageRowsOf,
  switchesOf,
  textOf,
} from './pipeline-markup';
import {
  failCatalog,
  memoryStorage,
  ready,
  readyWithDataset,
  render,
  useStorage,
  wording,
} from './pipeline-page';

/*
 * The Pipeline tab as a person meets it before anything has run: the picker, the chain, the controls of "Try one
 * order" and "Run on a sample", and the states around them. The page is rendered on the server, so effects do not
 * run and each test decides what the stores hold.
 */

const { state, defaults } = vi.hoisted(() => {
  const defaults = { mode: 'live' as LabMode, chatModel: false, params: '' };
  return { state: { ...defaults }, defaults };
});

vi.mock('../../web/src/shell/SessionContext', () => ({
  useSession: () => ({
    info: {
      mode: state.mode,
      connection: { configured: true, deployment: 'orders-deployment' },
      features: { hybridLlm: state.chatModel },
      server: { maxConcurrency: 8 },
    },
    client: {},
    setMode: vi.fn(),
  }),
}));

vi.mock('../../web/src/shell/ShellContext', () => ({
  useShell: () => ({
    route: { tab: 'pipeline', params: new URLSearchParams(state.params) },
    navigate: vi.fn(),
    setNotice: vi.fn(),
    connectionOpen: false,
    openConnection: vi.fn(),
  }),
}));

beforeEach(() => {
  vi.stubGlobal('window', { localStorage: memoryStorage() });
  Object.assign(state, defaults);
  resetPlayground();
  resetPipeline();
});

afterEach(() => {
  resetPlayground();
  resetPipeline();
  vi.unstubAllGlobals();
});

const fraudGate = presetById('fraud-gate');
const MICROSOFT_SENTENCE =
  "Microsoft's architecture blog describes three gates adding roughly 370 ms in the worst case; the times here are measured from this laptop and include the network round trip.";

const chainSection = (page: string): string => sectionOf(page, 'Chain');
const orderSection = (page: string): string => sectionOf(page, 'Try one order');
const sampleSection = (page: string): string => sectionOf(page, 'Run on a sample');
const stageNames = (page: string): string[] => stageRowsOf(page).map((row) => row.name);

describe('the page and its picker', () => {
  beforeEach(async () => {
    await ready();
  });

  it('has one h1, then the three sections in order, without skipped levels', () => {
    const headings = outlineOf(render());
    expect(headings.filter((heading) => heading.level === 1)).toEqual([
      { level: 1, text: tabById('pipeline').label },
    ]);
    expect(
      headings.filter((heading) => heading.level === 2).map((heading) => heading.text),
    ).toEqual(['Chain', 'Try one order', 'Run on a sample']);
    expect(skippedLevels(headings)).toEqual([]);
  });

  it('offers both presets and selects Fraud gate', () => {
    const page = render();
    expect(radiogroupLabel(page)).toBe('Preset');
    expect(radiosOf(page)).toEqual([
      { label: PIPELINE_PRESETS[0]?.title, checked: true, tabIndex: '0' },
      { label: PIPELINE_PRESETS[1]?.title, checked: false, tabIndex: '-1' },
    ]);
    expect(radiosOf(page).map((radio) => radio.label)).toEqual([
      'Fraud gate',
      'Fraud gate with summary',
    ]);
    expect(textOf(page)).toContain(fraudGate.summary);
  });

  it('says that Decision gives no reason and that the thresholds are the business choice', () => {
    const text = textOf(render());
    expect(text).toContain('no reason for them');
    expect(text).toContain("The thresholds are the business's choice.");
  });

  it('quotes the Microsoft figure as Microsoft says it, with one link to the blog', () => {
    const page = render();
    expect(textOf(page)).toContain(MICROSOFT_SENTENCE);
    expect(anchorsOf(page).filter((anchor) => anchor.href === LINKS.architectureBlog)).toEqual([
      {
        href: LINKS.architectureBlog,
        text: 'Read the architecture blog (opens in a new tab)',
        target: '_blank',
        rel: 'noreferrer noopener',
      },
    ]);
  });
});

describe('the chain', () => {
  beforeEach(async () => {
    await ready();
  });

  it('lists the stages, the investigator queue and the optional summary in order', () => {
    expect(stageRowsOf(render()).map((row) => [row.number, row.name])).toEqual([
      [1, 'Route'],
      [2, 'Prioritize'],
      [3, 'Guard'],
      [4, 'Investigator queue'],
      [5, 'Investigator summary'],
    ]);
  });

  it('shows the question of each stage from the scenario and the rule in words', () => {
    const page = render();
    const route = stageRow(page, 'Route');
    expect(route.text).toContain(`Question: ${wording(f10, 'route')}`);
    expect(route.text).toContain('Settle as Released when approve is at least 70%');

    const prioritize = stageRow(page, 'Prioritize');
    expect(prioritize.text).toContain(`Question: ${wording(f8, 'investigation_priority')}`);
    expect(prioritize.text).toContain('No settle rule. Every order is passed on.');
    expect(prioritize.text).toContain(
      'This stage tags each order with its nearest level. The investigator queue is ordered by that tag.',
    );

    const guard = stageRow(page, 'Guard');
    expect(guard.text).toContain(`Question: ${wording(f10, 'needs_investigator')}`);
    expect(guard.text).toContain(
      'Settle as Released after check when needs investigator is below 30%',
    );

    expect(stageRow(page, 'Investigator queue').text).toContain(
      'ordered by the level Prioritize gave them',
    );
    expect(stageRow(page, 'Investigator summary').text).toContain(
      'Optional. A chat model writes a short case summary for each order that reaches the queue.',
    );
  });

  it('has a switch for each stage, one for settling, and one for the summary', () => {
    expect(switchesOf(render()).map(({ name, checked }) => [name, checked])).toEqual([
      ['Route in the chain', true],
      ['Settle orders at this stage', true],
      ['Prioritize in the chain', true],
      ['Settle orders at this stage', false],
      ['Guard in the chain', true],
      ['Settle orders at this stage', true],
      ['Investigator summary in the chain', false],
    ]);
  });

  it('has buttons to move a stage that stop at the ends of the chain', () => {
    const buttons = buttonsOf(render());
    expect(named(buttons, 'Move Route up').ariaDisabled).toBe(true);
    expect(named(buttons, 'Move Route down').ariaDisabled).toBe(false);
    expect(named(buttons, 'Move Prioritize up').ariaDisabled).toBe(false);
    expect(named(buttons, 'Move Prioritize down').ariaDisabled).toBe(false);
    expect(named(buttons, 'Move Guard up').ariaDisabled).toBe(false);
    expect(named(buttons, 'Move Guard down').ariaDisabled).toBe(true);
  });

  it('gives a threshold as a slider and a number in percent, and none for a stage with no rule', () => {
    const page = render();
    const route = inputsOf(stageRow(page, 'Route').html);
    expect(named(route, 'Route threshold')).toMatchObject({
      type: 'range',
      min: '0',
      max: '100',
      step: '1',
      value: '70',
    });
    expect(named(route, 'Route threshold in percent')).toMatchObject({
      type: 'number',
      min: '0',
      max: '100',
      step: '1',
      value: '70',
    });

    const guard = inputsOf(stageRow(page, 'Guard').html);
    expect(named(guard, 'Guard threshold').value).toBe('30');
    expect(named(guard, 'Guard threshold in percent').value).toBe('30');

    const controls = inputsOf(stageRow(page, 'Prioritize').html).filter(
      (input) => input.type === 'range' || input.type === 'number',
    );
    expect(controls).toEqual([]);
  });

  it('lets a person pick the option to read and the direction of the rule', () => {
    const page = render();
    const routeSelects = selectsOf(stageRow(page, 'Route').html);
    const option = named(routeSelects, 'Option to read');
    expect(option.options.map((entry) => entry.value)).toEqual([
      'approve',
      'step_up_verify',
      'manual_review',
      'hold',
    ]);
    expect(option.selected).toBe('approve');
    const direction = named(routeSelects, 'Settle when the reading');
    expect(direction.options.map((entry) => [entry.value, entry.label])).toEqual([
      ['atLeast', 'is at least'],
      ['atMost', 'is at most'],
      ['below', 'is below'],
      ['above', 'is above'],
    ]);
    expect(direction.selected).toBe('atLeast');

    const guardSelects = selectsOf(stageRow(page, 'Guard').html);
    expect(guardSelects.map((select) => select.name)).toEqual(['Settle when the reading']);
    expect(guardSelects[0]?.selected).toBe('below');
  });

  it('links each stage to its question in the Playground, and does not offer to edit the wording here', () => {
    const page = chainSection(render());
    expect(
      anchorsOf(page)
        .filter((anchor) => anchor.text === 'Edit this question in the Playground')
        .map((anchor) => anchor.href),
    ).toEqual(
      STAGE_KINDS.map((kind) => `#/playground?scenario=${STAGE_DEFINITIONS[kind].scenarioId}`),
    );
    expect(buttonsOf(page).map((button) => button.name)).toContain('Reset chain to its default');
  });
});

describe('presets and the deep link', () => {
  beforeEach(async () => {
    await ready();
  });

  it('selects the preset with the summary stage on for fraud-gate-llm', () => {
    state.params = 'preset=fraud-gate-llm';
    const page = render();
    expect(radiosOf(page).map((radio) => [radio.label, radio.checked, radio.tabIndex])).toEqual([
      ['Fraud gate', false, '-1'],
      ['Fraud gate with summary', true, '0'],
    ]);
    const text = textOf(page);
    expect(text).toContain(presetById('fraud-gate-llm').summary);
    expect(text).not.toContain(fraudGate.summary);
    expect(named(switchesOf(page), 'Investigator summary in the chain').checked).toBe(true);
    expect(stageNames(page)).toEqual([
      'Route',
      'Prioritize',
      'Guard',
      'Investigator queue',
      'Investigator summary',
    ]);
  });

  it('falls back to Fraud gate and says which id was not found', () => {
    state.params = 'preset=nope';
    const page = render();
    const text = textOf(page);
    expect(text).toContain('That preset does not exist');
    expect(text).toContain('There is no preset with the id nope, so Fraud gate is shown instead.');
    expect(radiosOf(page).map((radio) => radio.checked)).toEqual([true, false]);
    expect(text).toContain(fraudGate.summary);
  });

  it('shows no notice for a missing or empty id', () => {
    for (const params of ['', 'preset=', 'preset=fraud-gate']) {
      state.params = params;
      expect(textOf(render()), params).not.toContain('That preset does not exist');
    }
  });

  it('cuts a very long id short in the notice', () => {
    state.params = `preset=${'a'.repeat(100)}`;
    const text = textOf(render());
    expect(text).toContain(`${'a'.repeat(32)}...`);
    expect(text).not.toContain('a'.repeat(33));
  });

  it('shows an id that holds markup as text', () => {
    const id = '<img src=x onerror=alert(1)>';
    state.params = `preset=${encodeURIComponent(id)}`;
    const page = render();
    expect(page).not.toMatch(/<img\b/);
    expect(textOf(page)).toContain(id);
  });
});

describe('the chat model', () => {
  beforeEach(async () => {
    await ready();
    state.params = 'preset=fraud-gate-llm';
  });

  it('explains what is missing and links to the Hybrid tab when the connection has no chat deployment', () => {
    const section = orderSection(render());
    expect(outlineOf(section).map((heading) => [heading.level, heading.text])).toContainEqual([
      3,
      'Needs a chat deployment',
    ]);
    expect(textOf(section)).toContain('this connection has no chat deployment yet');
    expect(anchorsOf(section).filter((anchor) => anchor.href === '#/hybrid')).toEqual([
      {
        href: '#/hybrid',
        text: 'Set up a chat deployment in the Hybrid tab',
        target: null,
        rel: null,
      },
    ]);
    expect(buttonsOf(section).map((button) => button.name)).not.toContain('Switch to Live');
  });

  it('says the same for Recorded mode and offers to switch to Live', () => {
    state.mode = 'recorded';
    const section = orderSection(render());
    expect(outlineOf(section).map((heading) => heading.text)).toContain('Needs a chat deployment');
    expect(textOf(section)).toContain('Recorded mode has none');
    expect(buttonsOf(section).map((button) => button.name)).toContain('Switch to Live');
    expect(anchorsOf(section).map((anchor) => anchor.href)).toContain('#/hybrid');
  });

  it('is not shown when a chat model is set up', () => {
    state.chatModel = true;
    expect(textOf(render())).not.toContain('Needs a chat deployment');
  });

  it('is not shown when the summary stage is off', () => {
    state.params = '';
    expect(textOf(render())).not.toContain('Needs a chat deployment');
  });
});

describe('the states around the stage questions', () => {
  it('shows a loading state with the picker and the notes while the questions load', () => {
    const page = render();
    expect(progressbarsOf(page).map((bar) => bar.label)).toEqual(['Loading the stage questions']);
    expect(outlineOf(page).filter((heading) => heading.level === 2)).toEqual([]);
    expect(page).not.toContain('<ol');
    expect(radiosOf(page)).toHaveLength(2);
    expect(textOf(page)).toContain('no reason for them');
  });

  it('says that the questions could not be loaded and offers to try again', async () => {
    await failCatalog();
    const page = render();
    const text = textOf(page);
    expect(text).toContain('The stage questions could not be loaded');
    expect(text).toContain('The service did not answer.');
    expect(buttonsOf(page).map((button) => button.name)).toContain('Try again');
    expect(anchorsOf(page).map((anchor) => anchor.href)).toContain('#/deploy?topic=network');
    expect(outlineOf(page)).toEqual([{ level: 1, text: tabById('pipeline').label }]);
  });

  it('lists what a missing question blocks and does not offer to run', async () => {
    await ready([f10]);
    const page = render();
    const text = textOf(page);
    expect(text).toContain('This preset cannot run until these are fixed');
    expect(text).toContain(
      `The Prioritize stage needs the scenario "${f8.id}", which is not in the catalog.`,
    );
    expect(stageNames(page)).toEqual([
      'Route',
      'Prioritize',
      'Guard',
      'Investigator queue',
      'Investigator summary',
    ]);
    expect(textOf(orderSection(page))).toContain(
      'Running the chain needs every stage question. Fix the problems listed above first.',
    );
    expect(textOf(sampleSection(page))).toContain(
      'Running a sample needs every stage question. Fix the problems listed above first.',
    );
    const names = buttonsOf(page).map((button) => button.name);
    expect(names).not.toContain('Run chain on this order');
    expect(names.filter((name) => name.startsWith('Run all stages'))).toEqual([]);
  });
});

describe('a chain that has been edited', () => {
  beforeEach(async () => {
    await ready();
  });

  it('shows the rule and the threshold control of a stage that is made to settle', () => {
    editChain(fraudGate, (chain) => setStageSettles(chain, 'prioritize', true));
    const row = stageRow(render(), 'Prioritize');
    expect(row.text).toContain('Settle as Routine when the expected level is at most 0.5');
    expect(row.text).toContain('Threshold as an expected level');
    expect(row.text).not.toContain('This stage tags each order with its nearest level');
    const controls = inputsOf(row.html);
    expect(named(controls, 'Prioritize threshold as an expected level')).toMatchObject({
      type: 'number',
      max: '3',
      value: '0.5',
    });
    expect(named(controls, 'Prioritize threshold')).toMatchObject({
      type: 'range',
      min: '0',
      max: '3',
      step: '0.05',
    });
    expect(named(selectsOf(row.html), 'Settle when the reading').selected).toBe('atMost');
    expect(named(switchesOf(row.html), 'Settle orders at this stage').checked).toBe(true);
  });

  it('marks a stage that is switched off, and the queue stops naming it', () => {
    editChain(fraudGate, (chain) => setStageEnabled(chain, 'prioritize', false));
    const page = render();
    const row = stageRow(page, 'Prioritize');
    expect(row.text).toMatch(/^2 Prioritize Off /);
    expect(named(switchesOf(row.html), 'Prioritize in the chain').checked).toBe(false);
    expect(named(switchesOf(row.html), 'Settle orders at this stage').disabled).toBe(true);
    expect(stageRow(page, 'Investigator queue').text).not.toContain(
      'ordered by the level Prioritize gave them',
    );
    expect(stageNames(page).slice(0, 3)).toEqual(['Route', 'Prioritize', 'Guard']);
  });

  it('shows a stage moved up in its new place with the buttons following', () => {
    editChain(fraudGate, (chain) => moveStage(chain, 'guard', -1));
    const page = render();
    expect(stageNames(page)).toEqual([
      'Route',
      'Guard',
      'Prioritize',
      'Investigator queue',
      'Investigator summary',
    ]);
    const buttons = buttonsOf(page);
    expect(named(buttons, 'Move Guard up').ariaDisabled).toBe(false);
    expect(named(buttons, 'Move Guard down').ariaDisabled).toBe(false);
    expect(named(buttons, 'Move Prioritize down').ariaDisabled).toBe(true);
  });

  it('starts from the chain saved in this browser', () => {
    const storage = memoryStorage();
    savePipeline(storage, {
      ...emptyStored(),
      chains: { 'fraud-gate': moveStage(defaultChain(fraudGate), 'guard', -1) },
    });
    useStorage(storage);
    expect(stageNames(render()).slice(0, 3)).toEqual(['Route', 'Guard', 'Prioritize']);
  });

  it('starts from the default chain when the saved data is corrupt', () => {
    useStorage(memoryStorage({ [PIPELINE_STORAGE_KEY]: '{not json' }));
    expect(stageNames(render()).slice(0, 3)).toEqual(['Route', 'Prioritize', 'Guard']);
  });

  it('keeps a chain saved for another preset out of this one', () => {
    const storage = memoryStorage();
    const other = presetById('fraud-gate-llm');
    savePipeline(storage, {
      ...emptyStored(),
      chains: { [other.id]: moveStage(defaultChain(other), 'guard', -1) },
    });
    useStorage(storage);
    expect(stageNames(render()).slice(0, 3)).toEqual(['Route', 'Prioritize', 'Guard']);
  });
});

describe('with the orders of the dataset loaded', () => {
  it('lets a person pick any order in Live mode and describes what a sample run asks', async () => {
    await readyWithDataset();
    const page = render();

    const order = orderSection(page);
    const options = named(selectsOf(order), 'Order').options;
    expect(options).toHaveLength(240);
    expect(options[0]).toEqual({
      value: EXAMPLE_ORDER_ID,
      label: `${EXAMPLE_ORDER_ID} (the example order)`,
      selected: true,
    });
    expect(new Set(options.map((option) => option.value)).size).toBe(240);
    expect(named(buttonsOf(order), 'Next order').disabled).toBe(false);
    expect(named(buttonsOf(order), 'Run chain on this order').disabled).toBe(false);
    const booking = detailsOf(order).find(
      (detail) => detail.summary === `Booking text of ${EXAMPLE_ORDER_ID}`,
    );
    const example = exampleOrderState(scenarios());
    if (typeof example !== 'string')
      throw new Error('The example order of scenario f10 should be text.');
    expect(booking && textOf(booking.html)).toContain(squash(example).slice(0, 60));

    const sample = sampleSection(page);
    const fields = inputsOf(sample);
    expect(named(fields, 'Orders in the sample').value).toBe('100');
    expect(named(fields, 'Sample seed').value).toBe('1');
    expect(named(fields, 'Budget in US dollars').value).toBe('');
    expect(named(fields, 'Requests at once').value).toBe('4');
    expect(named(fields, 'Requests per minute').value).toBe('');
    expect(textOf(sample)).toContain(
      'This run covers 100 of 240 orders and asks 3 stages about each: 300 requests',
    );
    expect(named(buttonsOf(sample), 'Run all stages on 100 orders').disabled).toBe(false);
    expect(progressbarsOf(sample)).toEqual([]);
  });

  it('offers the example and the default sample in Recorded mode, and nothing to pay or pace', async () => {
    state.mode = 'recorded';
    await readyWithDataset();
    const page = render();

    const order = orderSection(page);
    const options = named(selectsOf(order), 'Order').options;
    expect([100, 101]).toContain(options.length);
    expect(options[0]).toEqual({
      value: EXAMPLE_ORDER_ID,
      label: `${EXAMPLE_ORDER_ID} (the example order)`,
      selected: true,
    });
    expect(textOf(order)).toContain(
      'Recorded mode offers the example order and the orders of the default sample. Switch to Live to pick any order.',
    );

    const sample = sampleSection(page);
    expect(inputsOf(sample).map((input) => input.name)).toEqual([
      'Orders in the sample',
      'Sample seed',
    ]);
    const text = textOf(sample);
    expect(text).toContain(
      'This run covers 100 of 240 orders and replays 3 stages for each. Recorded mode uses saved answers, so nothing is sent or charged.',
    );
    expect(text).toContain(
      'Only the default sample (100 orders, seed 1) has recordings. An order outside it is reported as having no recording.',
    );
    expect(named(buttonsOf(sample), 'Run all stages on 100 orders').disabled).toBe(false);
  });
});

/* ------------------------------------------------------------------ every state is clean markup */

const STATES: [string, () => Promise<void>][] = [
  ['default, Live', () => ready()],
  [
    'summary preset, no chat model',
    async () => {
      state.params = 'preset=fraud-gate-llm';
      await ready();
    },
  ],
  [
    'summary preset, Recorded',
    async () => {
      state.params = 'preset=fraud-gate-llm';
      state.mode = 'recorded';
      await ready();
    },
  ],
  [
    'summary preset with a chat model',
    async () => {
      state.params = 'preset=fraud-gate-llm';
      state.chatModel = true;
      await ready();
    },
  ],
  [
    'unknown preset',
    async () => {
      state.params = 'preset=nope';
      await ready();
    },
  ],
  ['questions loading', async () => undefined],
  ['questions failed', () => failCatalog()],
  ['a question missing', () => ready([f10])],
  [
    'a stage that settles, one switched off, one moved',
    async () => {
      await ready();
      editChain(fraudGate, (chain) =>
        moveStage(
          setStageEnabled(setStageSettles(chain, 'prioritize', true), 'guard', false),
          'route',
          1,
        ),
      );
    },
  ],
  ['dataset loaded, Live', () => readyWithDataset()],
  [
    'dataset loaded, Recorded',
    async () => {
      state.mode = 'recorded';
      await readyWithDataset();
    },
  ],
];

describe('the markup of every state', () => {
  it.each(STATES)('%s', async (_name, setup) => {
    await setup();
    const page = render();
    expect(hygieneProblems(page)).toEqual([]);
    expect(page).toMatch(/role="status"/);
  });
});
