/**
 * Readers for the static markup of a rendered page. They know nothing about React or the DOM: the render tests of
 * the Pipeline tab use them to ask what a person would read and what a screen reader would announce.
 */

const ENTITIES: readonly (readonly [RegExp, string])[] = [
  [/&quot;/g, '"'],
  [/&#x27;/g, "'"],
  [/&#39;/g, "'"],
  [/&lt;/g, '<'],
  [/&gt;/g, '>'],
  [/&amp;/g, '&'],
];

export function decode(text: string): string {
  return ENTITIES.reduce(
    (value, [pattern, replacement]) => value.replace(pattern, replacement),
    text,
  );
}

/** One line of text: white space is collapsed and no space is left before punctuation. */
export const squash = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+([,.;:!?])/g, '$1');

/** The words of the markup: tags become spaces, entities are decoded and white space is collapsed. */
export const textOf = (markup: string): string => squash(decode(markup.replace(/<[^>]*>/g, ' ')));

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ------------------------------------------------------------------ attributes */

/** The value of an attribute in the text between `<tag` and `>`, or null when it is absent. */
export function attributeOf(attrs: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${escapeRegExp(name)}="([^"]*)"`).exec(attrs);
  return match ? decode(match[1] ?? '') : null;
}

/** True for `name` and `name=""`, and not for `aria-name`. */
export function hasAttribute(attrs: string, name: string): boolean {
  return new RegExp(`(?:^|\\s)${escapeRegExp(name)}(?:="[^"]*")?(?=\\s|/|$)`).test(attrs);
}

/* ------------------------------------------------------------------ structure */

export interface Heading {
  level: number;
  text: string;
}

export function outlineOf(html: string): Heading[] {
  return [...html.matchAll(/<h([1-6])\b[^>]*>(.*?)<\/h\1>/gs)].map((match) => ({
    level: Number(match[1]),
    text: textOf(match[2] ?? ''),
  }));
}

/** Headings that go deeper by more than one level, and a first heading that is not an h1. */
export function skippedLevels(headings: readonly Heading[]): string[] {
  const problems: string[] = [];
  let previous = 0;
  for (const heading of headings) {
    if (heading.level > previous + 1) {
      problems.push(
        `The h${heading.level} "${heading.text}" follows ${previous === 0 ? 'no heading' : `an h${previous}`}.`,
      );
    }
    previous = heading.level;
  }
  return problems;
}

/** The markup of a level 2 section: after its h2, up to the next h2 or the end of the page. */
export function sectionOf(html: string, title: string): string {
  const start = new RegExp(`<h2\\b[^>]*>${escapeRegExp(title)}</h2>`).exec(html);
  if (!start) return '';
  const rest = html.slice(start.index + start[0].length);
  const next = rest.search(/<h2\b/);
  return next === -1 ? rest : rest.slice(0, next);
}

export interface Detail {
  summary: string;
  html: string;
}

export function detailsOf(html: string): Detail[] {
  return [...html.matchAll(/<details\b[^>]*>(.*?)<\/details>/gs)].map((match) => {
    const inner = match[1] ?? '';
    return {
      summary: textOf(/<summary\b[^>]*>(.*?)<\/summary>/s.exec(inner)?.[1] ?? ''),
      html: inner,
    };
  });
}

/* ------------------------------------------------------------------ links and controls */

export interface Anchor {
  href: string;
  text: string;
  target: string | null;
  rel: string | null;
}

export function anchorsOf(html: string): Anchor[] {
  return [...html.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)].map((match) => {
    const attrs = match[1] ?? '';
    return {
      href: attributeOf(attrs, 'href') ?? '',
      text: textOf(match[2] ?? ''),
      target: attributeOf(attrs, 'target'),
      rel: attributeOf(attrs, 'rel'),
    };
  });
}

export interface ButtonInfo {
  name: string;
  attrs: string;
  disabled: boolean;
  ariaDisabled: boolean;
}

export function buttonsOf(html: string): ButtonInfo[] {
  return [...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs)].map((match) => {
    const attrs = match[1] ?? '';
    return {
      name: attributeOf(attrs, 'aria-label') ?? textOf(match[2] ?? ''),
      attrs,
      disabled: hasAttribute(attrs, 'disabled'),
      ariaDisabled: attributeOf(attrs, 'aria-disabled') === 'true',
    };
  });
}

export interface Radio {
  label: string;
  checked: boolean;
  tabIndex: string | null;
}

/** The options of a radio group. The label is drawn twice (once hidden, for the bold width), so the hidden copy is dropped. */
export function radiosOf(html: string): Radio[] {
  return [...html.matchAll(/<button\b([^>]*\brole="radio"[^>]*)>(.*?)<\/button>/gs)].map(
    (match) => {
      const attrs = match[1] ?? '';
      const visible = (match[2] ?? '').replace(
        /<span\b[^>]*aria-hidden="true"[^>]*>.*?<\/span>/gs,
        '',
      );
      return {
        label: textOf(visible),
        checked: attributeOf(attrs, 'aria-checked') === 'true',
        tabIndex: attributeOf(attrs, 'tabindex'),
      };
    },
  );
}

export function radiogroupLabel(html: string): string | null {
  const attrs = /<div\b([^>]*\brole="radiogroup"[^>]*)>/.exec(html)?.[1];
  return attrs === undefined ? null : attributeOf(attrs, 'aria-label');
}

export interface Progressbar {
  label: string | null;
  now: string | null;
  max: string | null;
}

export function progressbarsOf(html: string): Progressbar[] {
  return [...html.matchAll(/<div\b([^>]*\brole="progressbar"[^>]*)>/g)].map((match) => ({
    label: attributeOf(match[1] ?? '', 'aria-label'),
    now: attributeOf(match[1] ?? '', 'aria-valuenow'),
    max: attributeOf(match[1] ?? '', 'aria-valuemax'),
  }));
}

/** `<label for="id">` texts by the id they are for. */
export function labelsByFor(html: string): Map<string, string> {
  const labels = new Map<string, string>();
  for (const match of html.matchAll(/<label\b([^>]*)>(.*?)<\/label>/gs)) {
    const target = attributeOf(match[1] ?? '', 'for');
    if (target) labels.set(target, textOf(match[2] ?? ''));
  }
  return labels;
}

function nameOf(attrs: string, labels: ReadonlyMap<string, string>): string {
  const label = attributeOf(attrs, 'aria-label');
  if (label) return label;
  const id = attributeOf(attrs, 'id');
  return (id ? labels.get(id) : undefined) ?? '';
}

export interface InputInfo {
  name: string;
  type: string;
  role: string | null;
  checked: boolean;
  disabled: boolean;
  min: string | null;
  max: string | null;
  step: string | null;
  value: string | null;
}

export function inputsOf(html: string): InputInfo[] {
  const labels = labelsByFor(html);
  return [...html.matchAll(/<input\b([^>]*)>/g)].map((match) => {
    const attrs = match[1] ?? '';
    return {
      name: nameOf(attrs, labels),
      type: attributeOf(attrs, 'type') ?? 'text',
      role: attributeOf(attrs, 'role'),
      checked: hasAttribute(attrs, 'checked'),
      disabled: hasAttribute(attrs, 'disabled'),
      min: attributeOf(attrs, 'min'),
      max: attributeOf(attrs, 'max'),
      step: attributeOf(attrs, 'step'),
      value: attributeOf(attrs, 'value'),
    };
  });
}

export const switchesOf = (html: string): InputInfo[] =>
  inputsOf(html).filter((input) => input.role === 'switch');

export interface SelectOption {
  value: string;
  label: string;
  selected: boolean;
}

export interface SelectInfo {
  name: string;
  options: SelectOption[];
  selected: string | null;
}

export function selectsOf(html: string): SelectInfo[] {
  const labels = labelsByFor(html);
  return [...html.matchAll(/<select\b([^>]*)>(.*?)<\/select>/gs)].map((match) => {
    const options = [...(match[2] ?? '').matchAll(/<option\b([^>]*)>(.*?)<\/option>/gs)].map(
      (option) => ({
        value: attributeOf(option[1] ?? '', 'value') ?? '',
        label: textOf(option[2] ?? ''),
        selected: hasAttribute(option[1] ?? '', 'selected'),
      }),
    );
    return {
      name: nameOf(match[1] ?? '', labels),
      options,
      selected: options.find((option) => option.selected)?.value ?? null,
    };
  });
}

/** The item with this name, or an error that lists the names there are. */
export function named<T extends { name: string }>(items: readonly T[], name: string): T {
  const found = items.find((item) => item.name === name);
  if (!found) {
    throw new Error(
      `Nothing is named "${name}". Found: ${items.map((item) => `"${item.name}"`).join(', ') || 'nothing'}.`,
    );
  }
  return found;
}

/* ------------------------------------------------------------------ the chain, the runs and the funnel */

export interface Row {
  name: string;
  html: string;
  text: string;
}

export interface StageRow extends Row {
  number: number;
}

/** The rows of the chain: the stages, the investigator queue and the summary stage, each with its number. */
export function stageRowsOf(html: string): StageRow[] {
  const list =
    /<ol\b[^>]*aria-label="Stages in the order they are asked"[^>]*>(.*?)<\/ol>/s.exec(html)?.[1] ??
    '';
  return list
    .split(/<li\b[^>]*>(?=<span\b[^>]*\baria-hidden="true"[^>]*>\d+<\/span>)/)
    .slice(1)
    .map((row) => {
      const rest = row.replace(/^<span\b[^>]*>\d+<\/span>/, '');
      return {
        number: Number(/^<span\b[^>]*>(\d+)<\/span>/.exec(row)?.[1] ?? 0),
        name: textOf(/<span\b[^>]*>([^<]*)<\/span>/.exec(rest)?.[1] ?? ''),
        html: row,
        text: textOf(row),
      };
    });
}

export function stageRow(html: string, name: string): StageRow {
  return named(stageRowsOf(html), name);
}

/** The rows of a single run, one per stage, in the order of the chain. */
export function runRowsOf(html: string): Row[] {
  const list =
    /<ol\b[^>]*aria-label="Stages for order [^"]*"[^>]*>(.*?)<\/ol>/s.exec(html)?.[1] ?? '';
  return list
    .split(/<li\b[^>]*animation-delay[^>]*>/)
    .slice(1)
    .map((row) => ({
      name: textOf(/<span\b[^>]*>([^<]*)<\/span>/.exec(row)?.[1] ?? '').replace(/^\d+\.\s*/, ''),
      html: row,
      text: textOf(row),
    }));
}

/** What a screen reader hears for each segment of the time line. */
export function timelineOf(html: string): string[] {
  const list = /<ol\b[^>]*role="list"[^>]*>(.*?)<\/ol>/s.exec(html)?.[1] ?? '';
  return [...list.matchAll(/<li\b[^>]*><span\b[^>]*>([^<]*)<\/span>/g)].map((match) =>
    textOf(match[1] ?? ''),
  );
}

/** The rows of the funnel: the stages in chain order, then the investigator queue. */
export function funnelRowsOf(html: string): Row[] {
  const list =
    /<ol\b[^>]*aria-label="Stages in chain order, then the investigator queue"[^>]*>(.*?)<\/ol>/s.exec(
      html,
    )?.[1] ?? '';
  return list
    .split(/<li\b[^>]*>/)
    .slice(1)
    .map((row) => ({
      name: textOf(/<span\b[^>]*>([^<]*)<\/span>/.exec(row)?.[1] ?? '').replace(/^\d+\.\s*/, ''),
      html: row,
      text: textOf(row),
    }));
}

export interface TableRow {
  header: string;
  cells: string[];
}

export function tableRowsOf(html: string): TableRow[] {
  return [...html.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gs)].map((row) => {
    const inner = row[1] ?? '';
    return {
      header: textOf(/<th\b[^>]*scope="row"[^>]*>(.*?)<\/th>/s.exec(inner)?.[1] ?? ''),
      cells: [...inner.matchAll(/<td\b[^>]*>(.*?)<\/td>/gs)].map((cell) => textOf(cell[1] ?? '')),
    };
  });
}

/** The table that has this caption. */
export function tableWithCaption(html: string, caption: RegExp | string): string {
  for (const match of html.matchAll(/<table\b[^>]*>(.*?)<\/table>/gs)) {
    const text = textOf(/<caption\b[^>]*>(.*?)<\/caption>/s.exec(match[1] ?? '')?.[1] ?? '');
    if (typeof caption === 'string' ? text === caption : caption.test(text)) return match[1] ?? '';
  }
  throw new Error(`No table has the caption ${String(caption)}.`);
}

/* ------------------------------------------------------------------ hygiene */

const BLOCKS = 'div|ul|ol|table|section|h[1-6]|p|figure|details|form';

/**
 * What is wrong with the markup of a page, whatever state it is in: the heading outline, ids and the references to
 * them, names for every control, hidden decoration, paragraphs that hold blocks, characters the lab's copy avoids,
 * numbers that were never computed, and colours written into styles.
 */
export function hygieneProblems(html: string): string[] {
  const problems: string[] = [];

  const headings = outlineOf(html);
  const h1s = headings.filter((heading) => heading.level === 1).length;
  if (h1s !== 1) problems.push(`The page has ${h1s} h1 headings, not one.`);
  problems.push(...skippedLevels(headings));

  const known = new Set<string>();
  for (const match of html.matchAll(/\sid="([^"]*)"/g)) {
    const id = match[1] ?? '';
    if (known.has(id)) problems.push(`The id "${id}" is used twice.`);
    known.add(id);
  }
  for (const attribute of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
    for (const match of html.matchAll(new RegExp(`\\s${attribute}="([^"]*)"`, 'g'))) {
      for (const id of (match[1] ?? '').split(/\s+/).filter(Boolean)) {
        if (!known.has(id))
          problems.push(`${attribute} points at "${id}", which is not on the page.`);
      }
    }
  }
  for (const target of labelsByFor(html).keys()) {
    if (!known.has(target)) problems.push(`A label is for "${target}", which is not on the page.`);
  }

  for (const match of html.matchAll(/<svg\b([^>]*)>/g)) {
    const attrs = match[1] ?? '';
    if (attributeOf(attrs, 'aria-hidden') !== 'true' && !attributeOf(attrs, 'aria-label')) {
      problems.push('An svg is neither hidden from assistive technology nor named.');
    }
  }

  for (const input of inputsOf(html)) {
    if (input.type !== 'hidden' && !input.name)
      problems.push(`An input of type ${input.type} has no accessible name.`);
  }
  for (const select of selectsOf(html)) {
    if (!select.name) problems.push('A select has no accessible name.');
  }
  for (const button of buttonsOf(html)) {
    if (!button.name && !attributeOf(button.attrs, 'aria-labelledby'))
      problems.push('A button has no accessible name.');
  }

  for (const match of html.matchAll(/<p\b[^>]*>(.*?)<\/p>/gs)) {
    const inner = match[1] ?? '';
    const block = new RegExp(`<(${BLOCKS})\\b`).exec(inner);
    if (block) problems.push(`A p holds a ${block[1]}: "${textOf(inner).slice(0, 60)}".`);
  }

  // An en dash on its own is the lab's mark for a missing value, so only a dash inside text is a problem.
  const text = textOf(html).replace(/(^|\s)–(?=\s|$)/g, '$1');
  if (text.includes('!')) problems.push('The text holds an exclamation mark.');
  if (/[–—]/.test(text)) problems.push('The text holds an en or em dash.');
  if (/\p{Extended_Pictographic}/u.test(text)) problems.push('The text holds an emoji.');
  const broken = /\b(NaN|Infinity|undefined|null)\b|\[object /.exec(text);
  if (broken) problems.push(`The text holds "${broken[0]}", a value that was never formatted.`);

  for (const match of html.matchAll(/\sstyle="([^"]*)"/g)) {
    const style = match[1] ?? '';
    if (/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i.test(style))
      problems.push(`A style writes a colour out: ${style}`);
    if (/\b(NaN|Infinity|undefined|null)\b/.test(style))
      problems.push(`A style holds a value that was never computed: ${style}`);
  }

  return problems;
}
