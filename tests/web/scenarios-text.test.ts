import { describe, expect, it } from 'vitest';
import { EvalTaskSchema } from '@shared/eval';
import type { Scenario } from '@shared/scenario';
import { indexDatasets } from '../../web/src/tabs/scenarios/datasetBriefs';
import {
  datasetMeta,
  descriptionParagraphs,
  evaluationTarget,
  fixtureNote,
  questionKind,
  splitParagraphs,
  summariseQuestions,
  trackIntro,
} from '../../web/src/tabs/scenarios/text';

function makeScenario(overrides: Partial<Scenario> & Pick<Scenario, 'id'>): Scenario {
  return {
    title: `Title of ${overrides.id}`,
    summary: 'One sentence.',
    description: 'First paragraph.\n\nSecond paragraph.',
    track: 'fraud',
    pattern: 'route-work',
    tags: ['one', 'two', 'three'],
    whatToNotice: ['Look at this.'],
    request: { state: 'A case.', questions: { risky: { type: 'noul' } } },
    fixtures: [],
    ...overrides,
  };
}

const EVALUATION = EvalTaskSchema.parse({
  datasetId: 'logistics-orders-at-booking',
  stateMode: 'template',
  stateTemplate: 'Order {{order_id}}',
  questions: { risky: { type: 'noul' } },
  targets: [{ kind: 'binary', question: 'risky', labelColumn: 'is_fraud', positive: true }],
});

describe('splitParagraphs', () => {
  it('splits on blank lines', () => {
    expect(splitParagraphs('One.\n\nTwo.\n\nThree.')).toEqual(['One.', 'Two.', 'Three.']);
  });

  it('reads Windows line endings and lines that only hold spaces as blank', () => {
    expect(splitParagraphs('One.\r\n\r\nTwo.')).toEqual(['One.', 'Two.']);
    expect(splitParagraphs('One.\n  \t\nTwo.')).toEqual(['One.', 'Two.']);
  });

  it('treats a single line break as wrapping, not as a new paragraph', () => {
    expect(splitParagraphs('One\nstill one.\n\nTwo.')).toEqual(['One still one.', 'Two.']);
  });

  it('drops empty paragraphs and trims', () => {
    expect(splitParagraphs('  One.  \n\n\n\n  Two.  \n\n')).toEqual(['One.', 'Two.']);
  });

  it('gives nothing for missing or blank text', () => {
    expect(splitParagraphs(undefined)).toEqual([]);
    expect(splitParagraphs(null)).toEqual([]);
    expect(splitParagraphs('')).toEqual([]);
    expect(splitParagraphs('  \n\n  ')).toEqual([]);
  });
});

describe('descriptionParagraphs', () => {
  it('uses the description when there is one', () => {
    expect(descriptionParagraphs({ summary: 'Short.', description: 'A.\n\nB.' })).toEqual([
      'A.',
      'B.',
    ]);
  });

  it('falls back to the summary when the description is missing or blank', () => {
    expect(descriptionParagraphs({ summary: 'Short.', description: undefined })).toEqual([
      'Short.',
    ]);
    expect(descriptionParagraphs({ summary: 'Short.', description: '  ' })).toEqual(['Short.']);
  });
});

describe('summariseQuestions', () => {
  const summaries = summariseQuestions({
    questions: {
      risky: { type: 'noul', instructions: '  Is this order fraudulent?  ' },
      kind: {
        type: 'choice',
        instructions: 'Which kind?',
        criteria: { payment_fraud: 'A payment problem.', cannot_tell: null },
      },
      priority: { type: 'score', criteria: ['Low', 'Medium', 'High'] },
    },
  });

  it('keeps the question order and names', () => {
    expect(summaries.map((s) => s.name)).toEqual(['risky', 'kind', 'priority']);
  });

  it('names each type in plain words', () => {
    expect(summaries.map((s) => s.typeLabel)).toEqual(['Yes/no', 'Choice', 'Score']);
  });

  it('trims the instruction and uses null when there is none', () => {
    expect(summaries.map((s) => s.instruction)).toEqual([
      'Is this order fraudulent?',
      'Which kind?',
      null,
    ]);
  });

  it('lists the option names of a choice and the level count of a score', () => {
    expect(summaries.map((s) => s.options)).toEqual([[], ['payment_fraud', 'cannot_tell'], []]);
    expect(summaries.map((s) => s.levels)).toEqual([0, 0, 3]);
  });
});

describe('questionKind', () => {
  it('describes each type with its size', () => {
    const [risky, kind, priority] = summariseQuestions({
      questions: {
        risky: { type: 'noul' },
        kind: { type: 'choice', criteria: { a: 'A', b: 'B', c: 'C' } },
        priority: { type: 'score', criteria: ['Minor', 'Moderate', 'Major', 'Critical'] },
      },
    });
    expect(risky && questionKind(risky)).toBe('Yes/no');
    expect(kind && questionKind(kind)).toBe('Choice, 3 options');
    expect(priority && questionKind(priority)).toBe('Score, 4 levels, lowest first');
  });

  it('uses the singular for one option or level', () => {
    const [kind, priority] = summariseQuestions({
      questions: {
        kind: { type: 'choice', criteria: { only: 'Only.' } },
        priority: { type: 'score', criteria: ['One'] },
      },
    });
    expect(kind && questionKind(kind)).toBe('Choice, 1 option');
    expect(priority && questionKind(priority)).toBe('Score, 1 level, lowest first');
  });
});

describe('evaluationTarget', () => {
  const withEvaluation = makeScenario({ id: 'f1-a', evaluation: EVALUATION });
  const briefs = indexDatasets([
    { id: 'logistics-orders-at-booking', title: 'Logistics orders at booking', recordCount: 1200 },
  ]);

  it('is null for a scenario without an evaluation', () => {
    expect(evaluationTarget(makeScenario({ id: 'f5-a' }), briefs)).toBeNull();
  });

  it('falls back to the id while the datasets are not known', () => {
    expect(evaluationTarget(withEvaluation, null)).toEqual({
      datasetId: 'logistics-orders-at-booking',
      title: 'logistics-orders-at-booking',
      recordCount: null,
      available: null,
    });
  });

  it('takes the title and size from the dataset list', () => {
    expect(evaluationTarget(withEvaluation, briefs)).toEqual({
      datasetId: 'logistics-orders-at-booking',
      title: 'Logistics orders at booking',
      recordCount: 1200,
      available: true,
    });
  });

  it('marks a dataset the lab does not list as not available', () => {
    expect(evaluationTarget(withEvaluation, indexDatasets([]))).toMatchObject({
      available: false,
      title: 'logistics-orders-at-booking',
    });
  });
});

describe('datasetMeta', () => {
  it('shows the id and the size when the title is something else', () => {
    expect(
      datasetMeta({
        datasetId: 'damage-claims',
        title: 'Damage claims',
        recordCount: 1234,
        available: true,
      }),
    ).toBe('damage-claims · 1,234 records');
  });

  it('leaves out the id when the title is the id, and says record for one', () => {
    expect(
      datasetMeta({
        datasetId: 'damage-claims',
        title: 'damage-claims',
        recordCount: 1,
        available: true,
      }),
    ).toBe('1 record');
  });

  it('is null when there is nothing to add to the title', () => {
    expect(
      datasetMeta({
        datasetId: 'damage-claims',
        title: 'damage-claims',
        recordCount: null,
        available: null,
      }),
    ).toBeNull();
  });
});

describe('fixtureNote', () => {
  it('is null without sample images', () => {
    expect(fixtureNote(0)).toBeNull();
  });

  it('says the images are synthetic, for one and for several', () => {
    expect(fixtureNote(1)).toContain('synthetic');
    expect(fixtureNote(2)).toContain('2 sample images');
    expect(fixtureNote(2)).toContain('synthetic');
  });
});

describe('trackIntro', () => {
  const catalog = [
    makeScenario({ id: 'f10-b' }),
    makeScenario({ id: 'f2-a' }),
    makeScenario({ id: 'w1-c', track: 'warmup' }),
  ];

  it('names the track and starts with its first scenario in id order', () => {
    const fraud = trackIntro('fraud', catalog);
    expect(fraud.heading).toBe('Logistics fraud scenarios');
    expect(fraud.start?.id).toBe('f2-a');
    expect(fraud.paragraphs.length).toBeGreaterThan(0);

    const warmup = trackIntro('warmup', catalog);
    expect(warmup.heading).toBe('Warm-up scenarios');
    expect(warmup.start?.id).toBe('w1-c');
  });

  it('has no starting point for a track without scenarios', () => {
    expect(trackIntro('warmup', catalog.slice(0, 2)).start).toBeNull();
  });
});
