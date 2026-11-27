import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LINKS } from '@shared/constants';
import { CONTENT_LISTS, RESOURCES } from '../../web/src/tabs/guide/content';
import { EXERCISES, exerciseLinks } from '../../web/src/tabs/guide/exercises';
import type { GuideLink } from '../../web/src/tabs/guide/link';
import { BEATS } from '../../web/src/tabs/guide/talkTrack';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const SCENARIOS_DIR = path.join(ROOT, 'scenarios');
const GUIDE_DIR = path.join(ROOT, 'web', 'src', 'tabs', 'guide');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const scenarios = fs
  .readdirSync(SCENARIOS_DIR)
  .filter((file) => file.endsWith('.json'))
  .map((file) => {
    const json: unknown = JSON.parse(
      fs.readFileSync(path.join(SCENARIOS_DIR, file), 'utf8').replace(/^\uFEFF/, ''),
    );
    if (!isRecord(json) || typeof json.id !== 'string' || typeof json.track !== 'string') {
      throw new Error(`${file} has no id and track.`);
    }
    return { id: json.id, track: json.track };
  });

const sourceFiles = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory() ? sourceFiles(path.join(dir, entry.name)) : [path.join(dir, entry.name)],
    );

/** Every place the guide sends a person inside the lab: the exercises and the beats of the talk track. */
const guideLinks: { where: string; link: GuideLink }[] = [
  ...EXERCISES.flatMap((exercise) =>
    exerciseLinks(exercise).map((link) => ({ where: `exercise ${exercise.id}`, link })),
  ),
  ...BEATS.map((beat) => ({ where: `beat ${beat.id}`, link: beat.link })),
];

describe('guide deep links', () => {
  it('only name scenarios that exist', () => {
    const ids = new Set(scenarios.map((scenario) => scenario.id));
    const named = guideLinks.flatMap(({ where, link }) =>
      link.params?.scenario ? [{ where, scenario: link.params.scenario }] : [],
    );
    expect(ids.size).toBeGreaterThan(0);
    expect(named.length).toBeGreaterThan(0);
    for (const { where, scenario } of named) {
      expect(ids.has(scenario), `${where} names the scenario ${scenario}`).toBe(true);
    }
  });

  it('only name tracks that have scenarios', () => {
    const tracks = new Set(scenarios.map((scenario) => scenario.track));
    const named = guideLinks.flatMap(({ where, link }) =>
      link.params?.track ? [{ where, track: link.params.track }] : [],
    );
    expect(named.length).toBeGreaterThan(0);
    for (const { where, track } of named) {
      expect(tracks.has(track), `${where} names the track ${track}`).toBe(true);
    }
  });
});

describe('guide web addresses', () => {
  const known = new Set<string>(Object.values(LINKS));

  it('list resources only from LINKS', () => {
    for (const resource of RESOURCES) {
      expect(known.has(resource.href), `${resource.name}: ${resource.href}`).toBe(true);
    }
  });

  it('list the eight documents the guide points to', () => {
    expect(new Set(RESOURCES.map((resource) => resource.href))).toEqual(
      new Set([
        LINKS.learnArticle,
        LINKS.deployModels,
        LINKS.quotas,
        LINKS.pricing,
        LINKS.configureEntra,
        LINKS.launchBlog,
        LINKS.architectureBlog,
        LINKS.officialSample,
      ]),
    );
  });

  it('link from the text only to addresses in LINKS', () => {
    const refs = CONTENT_LISTS.flat().flatMap((item) => (item.ref ? [item.ref] : []));
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(known.has(ref.href), `${ref.label}: ${ref.href}`).toBe(true);
  });

  it('are not written into the source files of the guide', () => {
    const files = sourceFiles(GUIDE_DIR).filter((file) => /\.tsx?$/.test(file));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(fs.readFileSync(file, 'utf8'), path.relative(ROOT, file)).not.toMatch(/https?:\/\//);
    }
  });
});
