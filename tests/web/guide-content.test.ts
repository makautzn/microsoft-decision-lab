import { describe, expect, it } from 'vitest';
import { NAV_GROUPS, TABS, isTabId, parseHash } from '../../web/src/nav';
import {
  CONTENT_LISTS,
  INTRO,
  RESOURCES,
  RESPONSIBLE_IN_LAB,
  RESPONSIBLE_OWN_USE,
  WHAT_IT_DOES,
} from '../../web/src/tabs/guide/content';
import {
  EXERCISES,
  exerciseCheckLabel,
  exerciseLinks,
  groupExercises,
} from '../../web/src/tabs/guide/exercises';
import { guideHref } from '../../web/src/tabs/guide/link';
import { splitInline } from '../../web/src/tabs/guide/splitInline';
import {
  BEATS,
  IF_ASKED,
  LIVE_OR_RECORDED,
  MEASURE_IT,
  talkTrackText,
} from '../../web/src/tabs/guide/talkTrack';

/** A full stop inside a number such as 1.1 does not end a sentence. */
const sentences = (text: string): string[] =>
  text.split(/(?<=[.?])\s+/).filter((part) => part.length > 0);

const exerciseText = EXERCISES.flatMap((exercise) => [
  exercise.title,
  exercise.summary,
  exercise.notice,
  ...exerciseLinks(exercise).map((link) => link.label),
]);

const contentText = [
  ...INTRO,
  ...CONTENT_LISTS.flat().flatMap((item) => (item.ref ? [item.text, item.ref.label] : [item.text])),
  ...RESOURCES.flatMap((resource) => [resource.name, resource.note]),
];

const everyShownString = [...exerciseText, ...contentText, ...talkTrackText()];

/** Figures from Microsoft's own material. The lab has not measured any of them. */
const VENDOR_FIGURE = /78\.8|\b102 benchmarks\b|385,000|\b123\s?ms\b|\b2\s?x\b|twice as fast/i;
const LATENCY_FIGURE = /\b123\s?ms\b|twice as fast/i;
const POINTER_TO_EVALUATE = 'Measure it on your own data in Evaluate';

const answerText = (id: string): string =>
  (IF_ASKED.find((answer) => answer.id === id)?.paragraphs ?? []).join(' ');

describe('exercises', () => {
  it('have unique ids and titles', () => {
    const ids = EXERCISES.map((exercise) => exercise.id);
    const titles = EXERCISES.map((exercise) => exercise.title);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('give every exercise a title, a short summary and something to notice', () => {
    for (const exercise of EXERCISES) {
      expect(exercise.title.trim(), `${exercise.id} title`).not.toBe('');
      expect(exercise.summary.trim(), `${exercise.id} summary`).not.toBe('');
      expect(exercise.summary.length, `${exercise.id} summary length`).toBeLessThan(220);
      expect(
        sentences(exercise.summary).length,
        `${exercise.id} summary sentences`,
      ).toBeLessThanOrEqual(2);
      expect(exercise.notice.trim(), `${exercise.id} notice`).not.toBe('');
      expect(
        sentences(exercise.notice).length,
        `${exercise.id} notice sentences`,
      ).toBeLessThanOrEqual(2);
    }
  });

  it('say what to look at and never predict a number', () => {
    for (const exercise of EXERCISES) expect(exercise.notice, exercise.id).not.toMatch(/\d/);
  });

  it('link to real tabs and give each link a label', () => {
    for (const exercise of EXERCISES) {
      for (const link of exerciseLinks(exercise)) {
        expect(isTabId(link.tab), `${exercise.id} links to ${link.tab}`).toBe(true);
        expect(link.label.trim(), `${exercise.id} link label`).not.toBe('');
      }
    }
  });

  it('build addresses the router reads back', () => {
    for (const exercise of EXERCISES) {
      for (const link of exerciseLinks(exercise)) {
        const route = parseHash(guideHref(link));
        expect(route.tab).toBe(link.tab);
        expect([...route.params.entries()]).toEqual(Object.entries(link.params ?? {}));
      }
    }
  });

  it('link to the places the other tabs expect, and the ids are what saved progress is keyed on', () => {
    expect(
      Object.fromEntries(
        EXERCISES.map((exercise) => [exercise.id, exerciseLinks(exercise).map(guideHref)]),
      ),
    ).toEqual({
      connect: ['#/deploy'],
      'warm-up': ['#/scenarios?track=warmup'],
      'score-one-order': ['#/playground?scenario=f1-order-risk-at-booking'],
      'change-criteria': ['#/playground?scenario=f1-order-risk-at-booking'],
      'say-cannot-tell': ['#/playground?scenario=f2-typology-triage'],
      'give-it-a-photo': [
        '#/playground?scenario=f4-damage-claim-triage',
        '#/playground?scenario=f5-proof-of-delivery',
      ],
      'evaluate-labelled-data': ['#/evaluate?scenario=f1-order-risk-at-booking'],
      'choose-thresholds': ['#/policy'],
      'check-robustness': ['#/robustness?scenario=f9-injection-in-notes'],
      'build-a-gate': ['#/pipeline?preset=fraud-gate'],
      'compare-with-llm': ['#/hybrid?scenario=f10-gate-then-llm-summary'],
      'ship-it': ['#/playground', '#/deploy'],
    });
  });

  it('mark the two that can be skipped as optional', () => {
    expect(
      EXERCISES.filter((exercise) => exercise.optional).map((exercise) => exercise.id),
    ).toEqual(['warm-up', 'compare-with-llm']);
  });
});

describe('groupExercises', () => {
  it('puts the exercises under the nav groups, in nav order', () => {
    const groups = groupExercises(EXERCISES);
    expect(groups.map((group) => group.group)).toEqual([
      'start',
      'try',
      'measure',
      'compose',
      'ship',
    ]);
    expect(groups.map((group) => group.label)).toEqual(NAV_GROUPS.map((group) => group.label));
    expect(groups.flatMap((group) => group.items.map((item) => item.exercise.id)).sort()).toEqual(
      EXERCISES.map((exercise) => exercise.id).sort(),
    );
  });

  it('numbers the exercises in one run across the groups', () => {
    const numbers = groupExercises(EXERCISES).flatMap((group) =>
      group.items.map((item) => item.number),
    );
    expect(numbers).toEqual(EXERCISES.map((_exercise, index) => index + 1));
  });

  it('keeps nav order whatever order the exercises come in, and leaves out empty groups', () => {
    const picked = EXERCISES.filter(
      (exercise) => exercise.group === 'ship' || exercise.group === 'try',
    ).reverse();
    const groups = groupExercises(picked);
    expect(groups.map((group) => group.group)).toEqual(['try', 'ship']);
    expect(groups.flatMap((group) => group.items.map((item) => item.number))).toEqual(
      picked.map((_exercise, index) => index + 1),
    );
  });

  it('names the exercise in the label of its checkbox', () => {
    expect(exerciseCheckLabel(3, 'Change the criteria and run again')).toBe(
      'Mark exercise 3 done: Change the criteria and run again',
    );
  });
});

describe('talk track', () => {
  it('gives each beat a place to be, something to say, to show and to watch for', () => {
    const ids = BEATS.map((beat) => beat.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const beat of BEATS) {
      expect(isTabId(beat.link.tab), beat.id).toBe(true);
      for (const field of [beat.title, beat.link.label, beat.say, beat.show, beat.watch]) {
        expect(field.trim(), beat.id).not.toBe('');
      }
    }
  });

  it('keeps what to say to two or three short sentences', () => {
    for (const beat of BEATS) {
      const spoken = sentences(beat.say);
      expect(spoken.length, beat.id).toBeGreaterThanOrEqual(2);
      expect(spoken.length, beat.id).toBeLessThanOrEqual(3);
      for (const sentence of spoken) expect(sentence.length, sentence).toBeLessThanOrEqual(140);
    }
  });

  it('visits the tabs in the order of the navigation', () => {
    const positions = BEATS.map((beat) => TABS.findIndex((tab) => tab.id === beat.link.tab));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('answers the questions a presenter is asked', () => {
    expect(IF_ASKED.map((answer) => answer.id)).toEqual([
      'own-fraud-model',
      'just-use-an-llm',
      'accuracy-and-calibration',
      'bias-and-protected-attributes',
      'where-does-data-go',
      'cost',
      'can-it-decide',
    ]);
    for (const answer of IF_ASKED) {
      expect(answer.question, answer.id).toMatch(/\?$/);
      expect(answer.paragraphs.length, answer.id).toBeGreaterThan(0);
    }
  });

  it('says when a session can run on recordings and when to switch to Live', () => {
    const text = LIVE_OR_RECORDED.join(' ');
    expect(text).toMatch(/unreliable/);
    expect(text).toMatch(/badges every one of them Recorded/);
    expect(text).toMatch(/Switch to Live to show real latency/);
  });
});

describe('vendor figures', () => {
  const answerParagraphs = IF_ASKED.flatMap((answer) => answer.paragraphs);
  const stated = answerParagraphs.filter((paragraph) => VENDOR_FIGURE.test(paragraph));
  const elsewhere = [
    ...exerciseText,
    ...contentText,
    ...LIVE_OR_RECORDED,
    ...BEATS.flatMap((beat) => [beat.title, beat.say, beat.show, beat.watch, beat.link.label]),
    ...talkTrackText().filter((text) => !answerParagraphs.includes(text)),
  ];

  it('appear only in the answers to questions', () => {
    expect(stated.length).toBeGreaterThan(0);
    for (const text of elsewhere) expect(text, text).not.toMatch(VENDOR_FIGURE);
  });

  it('are attributed to Microsoft as reported, and followed by a pointer to Evaluate', () => {
    for (const paragraph of stated) {
      expect(paragraph, paragraph).toMatch(/Microsoft/);
      expect(paragraph, paragraph).toMatch(/\breports?\b/);
      const figureAt = paragraph.search(VENDOR_FIGURE);
      const pointerAt = paragraph.indexOf(POINTER_TO_EVALUATE);
      expect(pointerAt, paragraph).toBeGreaterThan(figureAt);
    }
  });

  it('follow a latency figure with the note that this lab measures its own latency', () => {
    const latency = stated.filter((paragraph) => LATENCY_FIGURE.test(paragraph));
    expect(latency.length).toBeGreaterThan(0);
    for (const paragraph of latency) expect(paragraph).toContain(MEASURE_IT);
  });
});

describe('claims', () => {
  it('never says the probabilities are calibrated', () => {
    for (const text of everyShownString) {
      expect(text, text).not.toMatch(
        /\b(?:is|are|be|was|well|fully|perfectly|always|properly) calibrated\b/i,
      );
    }
  });

  it('presents calibration as a design goal to check with the reliability chart', () => {
    const text = answerText('accuracy-and-calibration');
    expect(text).toMatch(/design goal/);
    expect(text).toMatch(/reliability chart/);
    expect(text).toMatch(/Check it/);
  });

  it('says about data only what the lab knows', () => {
    const text = answerText('where-does-data-go');
    expect(text).toContain('The lab server calls your own Foundry deployment');
    expect(text).toContain('The browser never holds a key');
    expect(text).toContain(
      'nothing is written to disk unless you turn on recording or export a run',
    );
    expect(text).toContain('Microsoft Foundry documentation');
    for (const shown of everyShownString) {
      expect(shown, shown).not.toMatch(
        /residen|retention|retain|GDPR|complian|certif|HIPAA|encrypt/i,
      );
    }
  });

  it('never claims the model beats a customer system', () => {
    for (const text of everyShownString) {
      expect(text, text).not.toMatch(
        /\b(?:beats|outperforms|better than|replaces) (?:your|the customer)/i,
      );
    }
    expect(answerText('own-fraud-model')).toMatch(/does not replace/);
  });
});

describe('responsible use', () => {
  it('covers each point the lab promises', () => {
    const text = [...RESPONSIBLE_OWN_USE, ...RESPONSIBLE_IN_LAB]
      .map((item) => item.text)
      .join('\n');
    for (const point of [
      /protected attributes/i,
      /slices/i,
      /audit log/i,
      /when AI contributed/i,
      /appeal/i,
      /human review/i,
      /never rejects/i,
      /synthetic/i,
      /not an attack catalogue/i,
    ]) {
      expect(text).toMatch(point);
    }
  });

  it('names the three question types as code', () => {
    const code = WHAT_IT_DOES.flatMap((item) => splitInline(item.text))
      .filter((part) => part.kind === 'code')
      .map((part) => part.text);
    expect(code).toEqual(expect.arrayContaining(['noul', 'choice', 'score']));
  });
});

describe('writing', () => {
  it('has no exclamation marks, dashes, emoji or marketing words', () => {
    for (const text of everyShownString) {
      expect(text, text).not.toContain('!');
      expect(text, text).not.toMatch(/[\u2013\u2014]/);
      expect(text, text).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(text, text).not.toMatch(
        /\b(?:seamless(?:ly)?|powerful|revolutionary|cutting[- ]edge|best[- ]in[- ]class|game[- ]chang\w*|unlock\w*|supercharge\w*|leverag\w+|state[- ]of[- ]the[- ]art|world[- ]class|effortless(?:ly)?)\b/i,
      );
    }
  });

  it('gives no durations', () => {
    for (const text of everyShownString) {
      expect(text, text).not.toMatch(/\b\d+\s?(?:minutes?|mins?|seconds?|hours?)\b/i);
    }
  });

  it('pairs every backtick, and uses none where text is not rendered as inline code', () => {
    for (const text of [...contentText, ...talkTrackText()]) {
      expect((text.match(/`/g) ?? []).length % 2, text).toBe(0);
    }
    for (const text of exerciseText) expect(text, text).not.toContain('`');
  });
});

describe('resources', () => {
  it('name each link and say what it is for', () => {
    for (const resource of RESOURCES) {
      expect(resource.name.trim(), resource.href).not.toBe('');
      expect(resource.note.trim(), resource.href).not.toBe('');
      expect(resource.href, resource.name).toMatch(/^https:\/\//);
    }
  });

  it('list each link once', () => {
    const hrefs = RESOURCES.map((resource) => resource.href);
    const names = RESOURCES.map((resource) => resource.name);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('splitInline', () => {
  it('returns plain text as one part and nothing for an empty string', () => {
    expect(splitInline('No code here.')).toEqual([{ kind: 'text', text: 'No code here.' }]);
    expect(splitInline('')).toEqual([]);
  });

  it('separates code from the text around it', () => {
    expect(splitInline('Use `noul` for yes or no.')).toEqual([
      { kind: 'text', text: 'Use ' },
      { kind: 'code', text: 'noul' },
      { kind: 'text', text: ' for yes or no.' },
    ]);
  });

  it('handles code at the start of the text and several spans in a row', () => {
    expect(splitInline('`choice` or `score`')).toEqual([
      { kind: 'code', text: 'choice' },
      { kind: 'text', text: ' or ' },
      { kind: 'code', text: 'score' },
    ]);
  });

  it('keeps a backtick with no partner as text', () => {
    expect(splitInline('One ` mark')).toEqual([{ kind: 'text', text: 'One ` mark' }]);
  });

  it('loses nothing from the text the page shows', () => {
    for (const text of [...contentText, ...talkTrackText()]) {
      const rejoined = splitInline(text)
        .map((part) => (part.kind === 'code' ? `\`${part.text}\`` : part.text))
        .join('');
      expect(rejoined).toBe(text);
    }
  });
});
