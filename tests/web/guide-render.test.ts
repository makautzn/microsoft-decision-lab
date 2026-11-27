import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LINKS } from '@shared/constants';
import type { LabMode } from '@shared/index';
import { isTabId, tabById } from '../../web/src/nav';
import type { KeyValueStorage } from '../../web/src/prefs';
import type { ConnectionCheck } from '../../web/src/shell/ShellContext';
import GuideTab from '../../web/src/tabs/guide';
import { RESOURCES } from '../../web/src/tabs/guide/content';
import {
  EXERCISES,
  exerciseCheckLabel,
  exerciseLinks,
  groupExercises,
} from '../../web/src/tabs/guide/exercises';
import { guideHref, type GuideLink } from '../../web/src/tabs/guide/link';
import { PROGRESS_KEY, saveProgress } from '../../web/src/tabs/guide/progress';
import { BEATS, IF_ASKED } from '../../web/src/tabs/guide/talkTrack';

/*
 * The whole Guide rendered to markup on the server, with no browser and with the session and the shell faked.
 * This catches a section that throws in some state, a React warning, and the structure a screen reader depends
 * on: heading levels, accessible names, regions that a button controls, and ids that labels point at. How it
 * looks and behaves is for the browser tests.
 */

const { state, defaults, DEPLOYMENT, MASK } = vi.hoisted(() => {
  const DEPLOYMENT = 'orders-deployment';
  const defaults = {
    mode: 'live' as LabMode,
    configured: true,
    deployment: DEPLOYMENT as string | null,
    check: { ok: true, latencyMs: 410, responseModel: null } as ConnectionCheck | null,
    chatModel: false,
    presenter: false,
  };
  return { state: { ...defaults }, defaults, DEPLOYMENT, MASK: '••••••' };
});

vi.mock('../../web/src/shell/SessionContext', () => ({
  useSession: () => ({
    info: {
      mode: state.mode,
      connection: { configured: state.configured, deployment: state.deployment },
      features: { hybridLlm: state.chatModel },
    },
    setMode: vi.fn(),
  }),
}));

vi.mock('../../web/src/shell/ShellContext', () => ({
  useShell: () => ({
    presenter: state.presenter,
    connectionCheck: state.check,
    setPresenter: vi.fn(),
    openConnection: vi.fn(),
    setNotice: vi.fn(),
    redact: (value: string | null | undefined) => (state.presenter ? MASK : (value ?? '')),
  }),
}));

beforeEach(() => {
  Object.assign(state, defaults);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function render(): string {
  const warnings = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const html = renderToStaticMarkup(createElement(GuideTab));
    expect(warnings.mock.calls).toEqual([]);
    return html;
  } finally {
    warnings.mockRestore();
  }
}

function memoryStorage(): KeyValueStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

/** The server render has no window, so a test that needs a browser's storage adds one. */
function withBrowserStorage(storage: KeyValueStorage): void {
  vi.stubGlobal('window', { localStorage: storage });
}

const decode = (text: string): string =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** The text a reader gets: no tags, no entities, single spaces. */
const textOf = (html: string): string =>
  decode(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

interface Heading {
  level: number;
  text: string;
}

const outlineOf = (html: string): Heading[] =>
  [...html.matchAll(/<h([1-6])\b[^>]*>(.*?)<\/h\1>/gs)].map((match) => ({
    level: Number(match[1]),
    text: textOf(match[2] ?? ''),
  }));

/** The headings under one h2, up to the next h2. */
function headingsUnder(headings: readonly Heading[], title: string): Heading[] {
  const start = headings.findIndex((heading) => heading.level === 2 && heading.text === title);
  expect(start, title).toBeGreaterThanOrEqual(0);
  const rest = headings.slice(start + 1);
  const end = rest.findIndex((heading) => heading.level === 2);
  return end < 0 ? rest : rest.slice(0, end);
}

function sectionOf(html: string, title: string): string {
  for (const match of html.matchAll(/<section\b[^>]*>(.*?)<\/section>/gs)) {
    const body = match[1] ?? '';
    const heading = /<h2\b[^>]*>(.*?)<\/h2>/s.exec(body)?.[1];
    if (heading !== undefined && textOf(heading) === title) return body;
  }
  throw new Error(`The page has no section titled "${title}".`);
}

interface Anchor {
  href: string;
  text: string;
  attributes: string;
}

const anchorsOf = (html: string): Anchor[] =>
  [...html.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)].map((match) => {
    const attributes = match[1] ?? '';
    return {
      href: decode(/\bhref="([^"]*)"/.exec(attributes)?.[1] ?? ''),
      text: textOf(match[2] ?? ''),
      attributes,
    };
  });

const buttonsOf = (html: string): string[] =>
  [...html.matchAll(/<button\b[^>]*>(.*?)<\/button>/gs)].map((match) => textOf(match[1] ?? ''));

interface Checkbox {
  label: string;
  checked: boolean;
}

/** The exercise checkboxes. The presenter switch is also an input of type checkbox, with its own role. */
const checkboxesOf = (html: string): Checkbox[] =>
  [...html.matchAll(/<input\b[^>]*>/g)]
    .map((match) => match[0])
    .filter((tag) => tag.includes('type="checkbox"') && !tag.includes('role="switch"'))
    .map((tag) => ({
      label: decode(/\baria-label="([^"]*)"/.exec(tag)?.[1] ?? ''),
      checked: tag.includes(' checked=""'),
    }));

function presenterSwitchChecked(html: string): boolean {
  const tag = /<input\b[^>]*\brole="switch"[^>]*>/.exec(html)?.[0];
  if (tag === undefined) throw new Error('The page has no switch.');
  return tag.includes(' checked=""');
}

function tallyOf(html: string): string {
  const tally = /<p\b[^>]*\brole="status"[^>]*>(.*?)<\/p>/s.exec(html)?.[1];
  if (tally === undefined) throw new Error('The page has no progress count.');
  return textOf(tally);
}

function resetButtonAttributes(html: string): string {
  const attributes = /<button\b([^>]*)>Reset progress<\/button>/.exec(html)?.[1];
  if (attributes === undefined) throw new Error('The page has no Reset progress button.');
  return attributes;
}

const NUMBERED = groupExercises().flatMap((group) => group.items);
const CHECK_LABELS = NUMBERED.map(({ exercise, number }) =>
  exerciseCheckLabel(number, exercise.title),
);
const TOTAL = EXERCISES.length;

const checkLabelOf = (id: string): string => {
  const index = NUMBERED.findIndex(({ exercise }) => exercise.id === id);
  const label = CHECK_LABELS[index];
  if (label === undefined) throw new Error(`No exercise has the id "${id}".`);
  return label;
};

const titled = (title: string, optional: boolean | undefined): string =>
  optional ? `${title} (optional)` : title;

describe('the Guide with the default setup', () => {
  let html = '';
  beforeEach(() => {
    html = render();
  });

  it('has one h1, the six sections in order and no skipped heading levels', () => {
    const headings = outlineOf(html);
    expect(headings.filter(({ level }) => level === 1).map(({ text }) => text)).toEqual([
      tabById('guide').label,
    ]);
    expect(headings.filter(({ level }) => level === 2).map(({ text }) => text)).toEqual([
      'What Decision is, and what it is not',
      'Before you start',
      'Exercises',
      'Talk track for presenters',
      'Responsible use',
      'Resources',
    ]);
    let previous = 0;
    for (const { level, text } of headings) {
      expect(level - previous, text).toBeLessThanOrEqual(1);
      previous = level;
    }
    expect(Math.max(...headings.map(({ level }) => level))).toBeLessThanOrEqual(4);
  });

  it('groups the exercises under the navigation groups, each listed by its title', () => {
    const expected = groupExercises().flatMap((group) => [
      { level: 3, text: group.label },
      ...group.items.map(({ exercise }) => ({
        level: 4,
        text: titled(exercise.title, exercise.optional),
      })),
    ]);
    expect(headingsUnder(outlineOf(html), 'Exercises')).toEqual(expected);
  });

  it('lists the beats of the talk track under Running order, and puts no heading on the answers', () => {
    const headings = headingsUnder(outlineOf(html), 'Talk track for presenters');
    expect(headings.filter(({ level }) => level === 3).map(({ text }) => text)).toEqual([
      'The arc',
      'Running order',
      'Live or recorded',
      'If asked',
    ]);
    expect(headings.filter(({ level }) => level === 4).map(({ text }) => text)).toEqual(
      BEATS.map((beat) => titled(beat.title, beat.optional)),
    );
  });

  it('numbers the exercises continuously across the groups', () => {
    const starts = [...html.matchAll(/<ol\b[^>]*\bstart="(\d+)"/g)].map((match) =>
      Number(match[1]),
    );
    expect(starts).toEqual(groupExercises().map((group) => group.items[0]?.number));
  });

  it('names every checkbox by its position and title, keeping the visible label at the start', () => {
    expect(checkboxesOf(html).map(({ label }) => label)).toEqual(CHECK_LABELS);
    const visible = [...html.matchAll(/<label\b[^>]*>(Mark exercise [^<]*)<\/label>/g)].map(
      (match) => match[1] ?? '',
    );
    expect(visible).toEqual(NUMBERED.map(({ number }) => `Mark exercise ${number} done`));
    visible.forEach((label, index) =>
      expect(CHECK_LABELS[index]?.startsWith(label), label).toBe(true),
    );
  });

  it('gives every exercise a line on what to notice, and a connection button to the one that needs it', () => {
    expect([...html.matchAll(/<strong>What to notice:<\/strong>/g)]).toHaveLength(TOTAL);
    const opening = buttonsOf(sectionOf(html, 'Exercises')).filter(
      (name) => name === 'Open connection settings',
    );
    expect(opening).toHaveLength(EXERCISES.filter((exercise) => exercise.opensConnection).length);
  });

  it('links every exercise and beat with a plain anchor to a real tab', () => {
    const anchors = anchorsOf(html);
    const linked = (link: GuideLink): boolean =>
      anchors.some((anchor) => anchor.href === guideHref(link) && anchor.text === link.label);
    for (const exercise of EXERCISES) {
      for (const link of exerciseLinks(exercise))
        expect(linked(link), `${exercise.id}: ${link.label}`).toBe(true);
    }
    for (const beat of BEATS)
      expect(linked(beat.link), `${beat.id}: ${beat.link.label}`).toBe(true);
    for (const { href } of anchors.filter((anchor) => anchor.href.startsWith('#/'))) {
      expect(isTabId(/^#\/([^?]+)/.exec(href)?.[1] ?? ''), href).toBe(true);
    }
  });

  it('opens every external link in a new tab, and only the links the lab lists', () => {
    const external = anchorsOf(html).filter((anchor) => !anchor.href.startsWith('#/'));
    const known = new Set<string>(Object.values(LINKS));
    for (const anchor of external) {
      expect(known.has(anchor.href), anchor.href).toBe(true);
      expect(anchor.attributes, anchor.href).toContain('target="_blank"');
      expect(anchor.attributes, anchor.href).toContain('rel="noreferrer noopener"');
      expect(anchor.text, anchor.href).toContain('(opens in a new tab)');
    }
    expect(external.map((anchor) => anchor.href)).toEqual(
      expect.arrayContaining(RESOURCES.map((resource) => resource.href)),
    );
  });

  it('keeps each answer in a collapsed region that its button controls', () => {
    const buttons = [
      ...html.matchAll(/<button\b([^>]*\baria-expanded="[^"]*"[^>]*)>(.*?)<\/button>/gs),
    ];
    expect(buttons.map((match) => textOf(match[2] ?? ''))).toEqual(
      IF_ASKED.map((answer) => answer.question),
    );
    for (const match of buttons) {
      const attributes = match[1] ?? '';
      const controlled = /\baria-controls="([^"]+)"/.exec(attributes)?.[1] ?? '';
      expect(attributes).toContain('aria-expanded="false"');
      expect(controlled, attributes).not.toBe('');
      expect(html, attributes).toContain(`<div id="${controlled}" hidden="">`);
    }
  });

  it('keeps ids unique and every reference to one resolving', () => {
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1] ?? '');
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    for (const match of html.matchAll(
      /\s(?:aria-labelledby|aria-controls|aria-describedby|for)="([^"]+)"/g,
    )) {
      for (const id of (match[1] ?? '').split(/\s+/)) expect(ids, id).toContain(id);
    }
  });

  it('hides every icon from assistive technology', () => {
    const icons = [...html.matchAll(/<svg\b[^>]*>/g)].map((match) => match[0]);
    expect(icons.length).toBeGreaterThan(0);
    for (const icon of icons) expect(icon).toContain('aria-hidden="true"');
  });

  it('has no exclamation marks, dashes, emoji or durations in the words on the page', () => {
    const text = textOf(html);
    expect(text).not.toContain('!');
    expect(text).not.toMatch(/[\u2013\u2014]/);
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(text).not.toMatch(/\b\d+\s?(?:minutes?|mins?|seconds?|hours?)\b/i);
  });
});

describe('progress on the page', () => {
  it('starts with none done, and says when the browser is not saving progress', () => {
    const html = render();
    expect(tallyOf(html)).toBe(`0 of ${TOTAL} done`);
    expect(checkboxesOf(html).filter(({ checked }) => checked)).toEqual([]);
    expect(textOf(html)).toContain('This browser is not saving progress');
    expect(resetButtonAttributes(html)).toContain('aria-disabled="true"');
  });

  it('shows what the browser saved, in the order of the list', () => {
    const storage = memoryStorage();
    saveProgress(storage, ['check-robustness', 'connect']);
    withBrowserStorage(storage);
    const html = render();
    expect(tallyOf(html)).toBe(`2 of ${TOTAL} done`);
    expect(
      checkboxesOf(html)
        .filter(({ checked }) => checked)
        .map(({ label }) => label),
    ).toEqual([checkLabelOf('connect'), checkLabelOf('check-robustness')]);
    expect(textOf(html)).toContain('Progress is saved in this browser.');
    expect(resetButtonAttributes(html)).not.toContain('aria-disabled');
  });

  it('starts again from none done when the saved value is corrupt', () => {
    const storage = memoryStorage();
    storage.setItem(PROGRESS_KEY, '{not json');
    withBrowserStorage(storage);
    const html = render();
    expect(tallyOf(html)).toBe(`0 of ${TOTAL} done`);
    expect(textOf(html)).toContain('Progress is saved in this browser.');
  });

  it('still renders when the browser denies access to storage', () => {
    vi.stubGlobal('window', {
      get localStorage() {
        throw new Error('Access to storage was denied.');
      },
    });
    const html = render();
    expect(tallyOf(html)).toBe(`0 of ${TOTAL} done`);
    expect(textOf(html)).toContain('This browser is not saving progress');
  });
});

describe('the setup checklist', () => {
  const connectionStates: ReadonlyArray<{
    name: string;
    set(): void;
    status: string;
    button: string | null;
  }> = [
    {
      name: 'the last test passed',
      set: () => undefined,
      status: `Connected to ${DEPLOYMENT}`,
      button: null,
    },
    {
      name: 'settings exist and were not tested',
      set: () => {
        state.check = null;
      },
      status: 'Configured, not tested',
      button: 'Open connection settings',
    },
    {
      name: 'the last test failed',
      set: () => {
        state.check = {
          ok: false,
          error: { code: 'unauthorized', message: 'The deployment rejected the credentials.' },
        };
      },
      status: 'Connection test failed',
      button: 'Open connection settings',
    },
    {
      name: 'nothing is configured',
      set: () => {
        state.configured = false;
        state.check = null;
      },
      status: 'Not connected yet',
      button: 'Open connection settings',
    },
    {
      name: 'recorded replay is on',
      set: () => {
        state.mode = 'recorded';
      },
      status: 'Recorded replay is on',
      button: 'Switch to Live',
    },
  ];

  it.each(connectionStates)('says "$status" in words when $name', ({ set, status, button }) => {
    set();
    const section = sectionOf(render(), 'Before you start');
    expect(textOf(section)).toContain(`Connection ${status}`);
    expect(buttonsOf(section)).toEqual(button === null ? [] : [button]);
  });

  it('shows the chat model as not configured, with a way to the Hybrid tab', () => {
    const section = sectionOf(render(), 'Before you start');
    expect(textOf(section)).toContain('Chat model for the Hybrid tab Not configured');
    expect(anchorsOf(section).map((anchor) => anchor.href)).toEqual(['#/hybrid']);
  });

  it('shows the chat model as configured, with nothing to follow up', () => {
    state.chatModel = true;
    const section = sectionOf(render(), 'Before you start');
    expect(textOf(section)).toContain('Chat model for the Hybrid tab Configured');
    expect(anchorsOf(section)).toEqual([]);
  });

  it('shows presenter mode off, with the switch off', () => {
    const section = sectionOf(render(), 'Before you start');
    expect(textOf(section)).toContain('Presenter mode Off');
    expect(textOf(section)).toContain('Use presenter mode');
    expect(presenterSwitchChecked(section)).toBe(false);
  });

  it('shows presenter mode on, with the switch on and the deployment name hidden everywhere', () => {
    state.presenter = true;
    const html = render();
    const section = sectionOf(html, 'Before you start');
    expect(html).not.toContain(DEPLOYMENT);
    expect(textOf(section)).toContain(`Connected to ${MASK}`);
    expect(textOf(section)).toContain('Presenter mode On');
    expect(presenterSwitchChecked(section)).toBe(true);
  });
});
