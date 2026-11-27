import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LINKS } from '@shared/constants';
import { slug } from '../../scripts/docs/markdown';
import { PROJECT_ROOT, renderDocs, toLf } from '../../scripts/docs/render';
import { main, USAGE } from '../../scripts/generate-docs';
import { makeScratchDir, removeScratchDir } from '../server/helpers';

const scratches: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of scratches.splice(0)) removeScratchDir(dir);
});

const read = (file: string, root: string = PROJECT_ROOT): string =>
  toLf(fs.readFileSync(path.resolve(root, file), 'utf8'));

const documents = (): string[] => [
  'README.md',
  ...fs
    .readdirSync(path.join(PROJECT_ROOT, 'docs'))
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name) => `docs/${name}`),
];

/** The lines outside fenced code blocks, with HTML comments removed. Inline code stays. */
function textOf(markdown: string): string {
  const kept: string[] = [];
  let fence: string | null = null;
  for (const line of markdown.split('\n')) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence === null) {
      if (marker === undefined) kept.push(line);
      else fence = marker;
    } else if (marker !== undefined && marker.startsWith(fence)) {
      fence = null;
    }
  }
  return kept.join('\n').replace(/<!--[\s\S]*?-->/g, '');
}

/** What a reader sees as running text: no fenced code, no inline code, no comments. */
const proseOf = (markdown: string): string => textOf(markdown).replace(/(`+)[^`]*?\1/g, '');

/** Paragraphs, list items, table rows and headings, each as one string. */
function unitsOf(markdown: string): string[] {
  const units: string[] = [];
  let current: string[] = [];
  const flush = (): void => {
    if (current.length > 0) units.push(current.join(' '));
    current = [];
  };
  for (const line of textOf(markdown).split('\n')) {
    if (line.trim() === '') {
      flush();
      continue;
    }
    const standsAlone = /^\s*(\||#{1,6}\s)/.test(line);
    if (standsAlone || /^\s*([-*+]|\d+[.)])\s/.test(line)) flush();
    current.push(line.trim());
    if (standsAlone) flush();
  }
  flush();
  return units;
}

describe('the generated documents', () => {
  it('match the files in the repository, so a change to the source needs npm run docs', async () => {
    const rendered = await renderDocs();
    const stale = rendered.filter((doc) => read(doc.path) !== doc.content).map((doc) => doc.path);
    expect(stale, 'Run `npm run docs` to update these documents.').toEqual([]);
  }, 60_000);
});

describe('every document', () => {
  it('links only to addresses the lab lists, or to the local lab', () => {
    const allowed = new Set<string>(Object.values(LINKS));
    const problems: string[] = [];
    for (const file of documents()) {
      for (const match of proseOf(read(file)).matchAll(/https?:\/\/[^\s)>\]"']+/g)) {
        const url = match[0].replace(/[.,;:]+$/, '');
        const host = new URL(url).hostname;
        if (host === 'localhost' || host === '127.0.0.1') continue;
        if (!allowed.has(url) && !allowed.has(url.split('#')[0] ?? url))
          problems.push(`${file}: ${url}`);
      }
    }
    expect(problems, 'Add the address to LINKS in shared/constants.ts, or remove it.').toEqual([]);
  });

  it('puts the README link to the Learn article at the address in LINKS', () => {
    expect(read('README.md')).toContain(`](${LINKS.learnArticle})`);
  });

  it('keeps a placeholder such as <resource> in a code span, where Markdown does not drop it', () => {
    const problems: string[] = [];
    for (const file of documents()) {
      for (const match of proseOf(read(file)).matchAll(/<\/?[A-Za-z][^>\n]*>/g))
        problems.push(`${file}: ${match[0]}`);
    }
    expect(problems).toEqual([]);
  });

  it('attributes a figure from Microsoft to Microsoft, in the same paragraph, row or list item', () => {
    const figures = [
      /\b78\.8\b/,
      /\b123 ?ms\b/,
      /\b370 ?ms\b/,
      /\b385,000\b/,
      /\b32K\b/,
      /\b255\b/,
      /\b280\b/,
      /\b1,568\b/,
    ];
    const problems: string[] = [];
    let stated = 0;
    for (const file of documents()) {
      for (const unit of unitsOf(read(file))) {
        if (!figures.some((figure) => figure.test(unit))) continue;
        stated += 1;
        if (!/Microsoft|published/i.test(unit)) problems.push(`${file}: ${unit.slice(0, 120)}`);
      }
    }
    expect(stated, 'The check found no figure to look at.').toBeGreaterThan(0);
    expect(problems, 'Name Microsoft or say "published" where the line states the figure.').toEqual(
      [],
    );
  });

  it('calls the replay mode Recorded mode, and holds no identifier that looks like an Azure tenant or subscription', () => {
    const guid = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
    const problems: string[] = [];
    for (const file of documents()) {
      const markdown = read(file);
      if (/\boffline mode\b/i.test(markdown)) problems.push(`${file}: says "Offline mode"`);
      if (guid.test(markdown)) problems.push(`${file}: holds a GUID`);
    }
    expect(problems).toEqual([]);
  });

  it('links to files and headings that exist', () => {
    const headings = new Map<string, Set<string>>();
    const headingsOf = (file: string): Set<string> => {
      const known = headings.get(file);
      if (known !== undefined) return known;
      const found = new Set<string>();
      for (const line of textOf(read(file)).split('\n')) {
        const title = /^#{1,6}\s+(.*?)\s*#*$/.exec(line)?.[1];
        if (title === undefined) continue;
        found.add(slug(title.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '')));
      }
      headings.set(file, found);
      return found;
    };

    const problems: string[] = [];
    let checked = 0;
    for (const file of documents()) {
      const here = path.join(PROJECT_ROOT, file);
      for (const match of proseOf(read(file)).matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = match[1] ?? '';
        if (/^(https?:|mailto:)/.test(target)) continue;
        checked += 1;
        const [pathPart = '', anchor] = target.split('#');
        const resolved = pathPart === '' ? here : path.resolve(path.dirname(here), pathPart);
        if (!fs.existsSync(resolved)) {
          problems.push(`${file}: ${target} does not exist`);
        } else if (
          anchor !== undefined &&
          resolved.endsWith('.md') &&
          !headingsOf(resolved).has(anchor)
        ) {
          problems.push(`${file}: ${target} has no such heading`);
        }
      }
    }
    expect(checked, 'The check found no link to look at.').toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
});

describe('the checks on the documents', () => {
  const sample = [
    '# Title',
    '',
    'Text with `<code>` and <tag>.',
    '',
    '```',
    '<fenced>',
    '```',
    '',
    '<!-- <comment> -->',
    '| a | b |',
    '| - | - |',
    '| 255 | row |',
    '',
    '- item one',
    '  continues',
    '- item two',
  ].join('\n');

  it('read a document the way a reader sees it', () => {
    const prose = proseOf(sample);
    expect(prose).toContain('<tag>');
    for (const hidden of ['<code>', '<fenced>', '<comment>']) expect(prose).not.toContain(hidden);
  });

  it('split a document into the units that a claim has to be attributed within', () => {
    expect(unitsOf(sample)).toEqual([
      '# Title',
      'Text with `<code>` and <tag>.',
      '| a | b |',
      '| - | - |',
      '| 255 | row |',
      '- item one continues',
      '- item two',
    ]);
  });
});

describe('the README', () => {
  it('links to every page in docs/', () => {
    const readme = read('README.md');
    const missing = documents()
      .filter((file) => file !== 'README.md')
      .filter((file) => !readme.includes(`](${file})`));
    expect(missing).toEqual([]);
  });

  it('lists every npm script', () => {
    const scripts = Object.keys(
      (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts,
    );
    const mentioned = new Set<string>();
    for (const match of read('README.md').matchAll(/`npm (?:run )?([\w:-]+)[^`]*`/g))
      mentioned.add(match[1] ?? '');
    expect(scripts.filter((name) => !mentioned.has(name))).toEqual([]);
  });
});

describe('npm run docs', () => {
  const quiet = () => ({
    log: vi.spyOn(console, 'log').mockImplementation(() => undefined),
    error: vi.spyOn(console, 'error').mockImplementation(() => undefined),
  });
  const printed = (spy: { mock: { calls: unknown[][] } }): string =>
    spy.mock.calls.map((call) => call.join(' ')).join('\n');

  /** A folder with the real README and no scenarios or datasets: the generator needs nothing else. */
  function scratchRoot(): string {
    const dir = makeScratchDir();
    scratches.push(dir);
    fs.copyFileSync(path.join(PROJECT_ROOT, 'README.md'), path.join(dir, 'README.md'));
    return dir;
  }

  it('prints its usage for --help and rejects an option it does not know', async () => {
    const { log, error } = quiet();
    expect(await main(['--help'])).toBe(0);
    expect(printed(log)).toBe(USAGE);
    expect(await main(['--nope'])).toBe(2);
    expect(printed(error)).toContain('Unknown option: --nope');
  });

  it('writes the documents, then finds them up to date, then writes only the one that changed', async () => {
    const { log, error } = quiet();
    const root = scratchRoot();

    expect(await main([], root)).toBe(0);
    const written = printed(log)
      .split('\n')
      .filter((line) => line.startsWith('Wrote '));
    expect(written).toContain('Wrote docs/troubleshooting.md');
    // The README was copied with its table of tabs filled in, so there is nothing to write.
    expect(written).not.toContain('Wrote README.md');
    expect(fs.existsSync(path.join(root, 'docs', 'troubleshooting.md'))).toBe(true);

    log.mockClear();
    expect(await main(['--check'], root)).toBe(0);
    expect(printed(log)).toBe('The generated documents are up to date.');

    fs.appendFileSync(path.join(root, 'docs', 'lab-guide.md'), '\nA stray line.\n');
    expect(await main(['--check'], root)).toBe(1);
    expect(printed(error)).toContain('  docs/lab-guide.md');
    expect(printed(error)).toContain('Run `npm run docs` to update them.');
    expect(read('docs/lab-guide.md', root)).toContain('A stray line.');

    log.mockClear();
    expect(await main([], root)).toBe(0);
    expect(printed(log)).toBe('Wrote docs/lab-guide.md');
    expect(read('docs/lab-guide.md', root)).not.toContain('A stray line.');
  }, 60_000);

  it('refuses to leave out a scenario that has a problem', async () => {
    const root = scratchRoot();
    fs.mkdirSync(path.join(root, 'scenarios'));
    fs.writeFileSync(path.join(root, 'scenarios', 'broken.json'), '{', 'utf8');
    await expect(renderDocs(root)).rejects.toThrow(/scenarios\/broken\.json: Not valid JSON/);
  });
});
