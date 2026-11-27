import { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { EvalTask, Price, SavedRun, SavedRunRow } from '@shared/index';
import { RunComparison, type RunComparisonProps } from '../../web/src/eval/results/RunComparison';
import { RunResults, type RunResultsProps } from '../../web/src/eval/results/RunResults';
import { formatUsd } from '../../web/src/format';
import { DEFAULT_PRICING, resolvePrice } from '../../web/src/ui/pricing';
import { makeSavedRun } from '../helpers/savedRun';

/*
 * The two views rendered to markup on the server, with no browser. This catches a view that throws on some
 * shape of run, a React warning, and the structure a screen reader depends on: heading levels, table
 * captions, and ids that the labels point at. How it looks and behaves is for the browser tests.
 */

type Cells = SavedRunRow['record'];
type Answers = NonNullable<SavedRunRow['answers']>;

const USAGE = { inputTokens: 100, outputTokens: 5, totalTokens: 105 };

const answered = (id: string, record: Cells, answers: Answers): SavedRunRow => ({
  id,
  record,
  answers,
  latencyMs: 100,
  usage: USAGE,
});

const failed = (id: string): SavedRunRow => ({
  id,
  record: { is_fraud: false },
  answers: null,
  error: { code: 'timeout', message: 'The request timed out.' },
  latencyMs: null,
  usage: null,
});

function runOf(
  rows: SavedRunRow[],
  task: Partial<EvalTask> = {},
  overrides: Partial<SavedRun> = {},
): SavedRun {
  return makeSavedRun({ rows, task: { ...makeSavedRun().task, ...task }, ...overrides });
}

/** One order in five is fraud. A clean run ranks every fraud above every other order; a noisy one ranks them at random. */
const cleanScore = (i: number, positive: boolean): number =>
  positive ? (60 + ((i * 7) % 40)) / 100 : ((i * 13) % 46) / 100;
const noisyScore = (i: number): number => ((i * 37) % 100) / 100;

function fraudRun(
  id: string,
  label: string,
  scoreOf: (i: number, positive: boolean) => number,
  task: Partial<EvalTask> = {},
): SavedRun {
  const rows: SavedRunRow[] = [];
  for (let i = 0; i < 200; i++) {
    const positive = i % 5 === 0;
    rows.push(
      answered(
        `o${i}`,
        {
          is_fraud: positive,
          region: i % 2 === 0 ? 'EU' : 'US',
          engine_score: positive ? 0.6 + (i % 4) / 10 : (i % 7) / 10,
        },
        { fraud: { type: 'noul', probability: scoreOf(i, positive) } },
      ),
    );
  }
  return runOf(rows, task, { id, label });
}

const withBaselineAndSlices: Partial<EvalTask> = {
  sliceColumns: ['region'],
  baselineColumn: 'engine_score',
};

const categoryRun = (): SavedRun =>
  runOf(
    ['a', 'b', 'c', 'a', 'b', 'c', 'a', 'b'].map((actual, i) =>
      answered(
        `r${i}`,
        { actual },
        {
          kind: {
            type: 'choice',
            choice: i === 3 ? 'unsure' : actual,
            confidence: null,
            probabilities: {},
          },
        },
      ),
    ),
    {
      questions: {
        kind: { type: 'choice', criteria: { a: null, b: null, c: null, unsure: null } },
      },
      targets: [{ kind: 'multiclass', question: 'kind', labelColumn: 'actual', abstain: 'unsure' }],
    },
  );

const scaleRun = (): SavedRun =>
  runOf(
    [0, 1, 2, 3, 2, 1].map((level, i) =>
      answered(
        `r${i}`,
        { level },
        {
          quality: {
            type: 'score',
            score: Math.min(3, level + (i % 2)),
            confidence: null,
            levels: [],
          },
        },
      ),
    ),
    {
      questions: { quality: { type: 'score', criteria: ['None', 'Low', 'Medium', 'High'] } },
      targets: [{ kind: 'ordinal', question: 'quality', labelColumn: 'level' }],
    },
  );

const tagRun = (): SavedRun =>
  runOf(
    [
      [['alpha'], 0.9, 0.1],
      [['alpha', 'beta'], 0.8, 0.7],
      [['beta'], 0.3, 0.9],
      [[], 0.2, 0.1],
    ].map(([tags, a, b], i) =>
      answered(
        `r${i}`,
        { tags: tags as string[] },
        {
          qa: { type: 'noul', probability: a as number },
          qb: { type: 'noul', probability: b as number },
        },
      ),
    ),
    {
      questions: { qa: { type: 'noul' }, qb: { type: 'noul' } },
      targets: [
        {
          kind: 'multilabel',
          labelColumn: 'tags',
          labels: [
            { question: 'qa', label: 'alpha' },
            { question: 'qb', label: 'beta' },
          ],
        },
      ],
    },
  );

function render(element: ReactElement): string {
  const warnings = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const html = renderToStaticMarkup(element);
    expect(warnings).not.toHaveBeenCalled();
    return html;
  } finally {
    warnings.mockRestore();
  }
}

const resultsOf = (run: SavedRun, props: Omit<RunResultsProps, 'run'> = {}): string =>
  render(createElement(RunResults, { run, ...props }));
const comparisonOf = (
  a: SavedRun,
  b: SavedRun,
  props: Omit<RunComparisonProps, 'a' | 'b'> = {},
): string => render(createElement(RunComparison, { a, b, ...props }));

/** The text a reader gets: no tags, no entities, single spaces. */
const textOf = (html: string): string =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

const countOf = (html: string, pattern: RegExp): number => [...html.matchAll(pattern)].length;

function expectAccessibleStructure(html: string): void {
  const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map((match) => Number(match[1]));
  expect(levels.length).toBeGreaterThan(0);
  let previous = 2;
  for (const level of levels) {
    expect(level).toBeGreaterThanOrEqual(3);
    expect(level - previous).toBeLessThanOrEqual(1);
    previous = level;
  }
  expect(countOf(html, /<table[\s>]/g)).toBe(countOf(html, /<caption[\s>]/g));
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  expect(new Set(ids).size).toBe(ids.length);
  for (const match of html.matchAll(/\s(?:aria-labelledby|aria-describedby|for)="([^"]+)"/g)) {
    for (const id of (match[1] ?? '').split(/\s+/)) expect(ids).toContain(id);
  }
}

describe('RunResults on a fraud run with a baseline and a slice column', () => {
  const html = resultsOf(fraudRun('run-a', 'Prompt v1', cleanScore, withBaselineAndSlices));
  const text = textOf(html);

  it('has the structure a screen reader needs', () => {
    expectAccessibleStructure(html);
    expect(countOf(html, /<table[\s>]/g)).toBeGreaterThan(0);
  });

  it('leads with the run, then the target, the slices and the cost', () => {
    const order = ['Run summary', 'fraud', 'Results by slice', 'Speed and cost'].map((title) =>
      text.indexOf(title),
    );
    expect(order.every((position) => position >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
  });

  it('shows the precision-recall view, the threshold control and the baseline', () => {
    for (const phrase of [
      'Flag when the probability is at least',
      'Precision and recall',
      'Average precision',
      'At this threshold',
      'Review capacity',
      'Compared with the baseline',
      'a simulated engine',
      'Calibration',
      'ROC curve',
      'Break down by',
    ]) {
      expect(text).toContain(phrase);
    }
    expect(html).toContain('type="range"');
    expect(text).toContain('Precision against recall for fraud');
    expect(text).toContain('Observed frequency against predicted probability for fraud');
  });

  it('keeps the ROC chart closed until it is opened', () => {
    expect(html).toMatch(/<details[\s>]/);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    expect(text).not.toContain('True positive rate against false positive rate');
  });
});

describe('RunResults on other kinds of target', () => {
  it('shows a category target with its per-class table', () => {
    const html = resultsOf(categoryRun());
    expectAccessibleStructure(html);
    const text = textOf(html);
    for (const phrase of ['Confusion matrix', 'Each class', 'Abstained'])
      expect(text).toContain(phrase);
    expect(html).not.toContain('type="range"');
  });

  it('shows a scale target with its average miss', () => {
    const html = resultsOf(scaleRun());
    expectAccessibleStructure(html);
    expect(textOf(html)).toContain('Within one level');
  });

  it('shows a multi-label target with its pooled and averaged rows', () => {
    const html = resultsOf(tagRun());
    expectAccessibleStructure(html);
    const text = textOf(html);
    for (const phrase of ['Each label', 'Micro average', 'Macro average'])
      expect(text).toContain(phrase);
  });
});

describe('RunResults when there is little to show', () => {
  it('says so for a run with no rows', () => {
    const html = resultsOf(runOf([]));
    expectAccessibleStructure(html);
    const text = textOf(html);
    expect(text).toContain('This run has no rows, so there are no results to show.');
    expect(text).not.toContain('Flag when the probability is at least');
  });

  it('lists why rows failed when none was answered', () => {
    const html = resultsOf(runOf([failed('f1'), failed('f2')]));
    expectAccessibleStructure(html);
    const text = textOf(html);
    expect(text).toContain('none was answered');
    expect(text).toContain('Why rows failed');
    expect(text).not.toContain('Speed and cost');
  });

  it('says there is nothing to score when no row has a label', () => {
    const html = resultsOf(
      runOf([answered('r0', { is_fraud: null }, { fraud: { type: 'noul', probability: 0.5 } })]),
    );
    expectAccessibleStructure(html);
    expect(textOf(html)).toContain('nothing to score here');
  });
});

describe('RunComparison', () => {
  const clean = fraudRun('run-a', 'Prompt v1', cleanScore);
  const noisy = fraudRun('run-b', 'Prompt v2', noisyScore);

  it('compares two runs of one dataset with the sample, the reading and the paired test', () => {
    const html = comparisonOf(clean, noisy);
    expectAccessibleStructure(html);
    const text = textOf(html);
    for (const phrase of [
      'Runs compared',
      'Comparison: fraud',
      'Compared on 200 orders',
      'Flag when the probability is at least',
      'Paired test and interval',
      'McNemar exact test',
      'Comparison: speed and cost',
    ]) {
      expect(text).toContain(phrase);
    }
    expect(text).not.toContain('significant');
  });

  it('explains instead of comparing when the datasets differ', () => {
    const other = fraudRun('run-c', 'Prompt v3', noisyScore);
    other.task = { ...other.task, datasetId: 'support-tickets' };
    const html = comparisonOf(clean, other);
    expectAccessibleStructure(html);
    const text = textOf(html);
    expect(text).toContain('These runs used different datasets');
    expect(text).not.toContain('Paired test and interval');
    expect(text).not.toContain('Flag when the probability is at least');
  });

  it('explains instead of comparing when both sides are the same run', () => {
    const html = comparisonOf(clean, clean);
    expectAccessibleStructure(html);
    expect(textOf(html)).toContain('These are the same run');
  });
});

describe('the price each run is costed at', () => {
  const clean = fraudRun('run-a', 'Prompt v1', cleanScore);
  const noisy = fraudRun('run-b', 'Prompt v2', noisyScore);
  const chosen = resolvePrice(DEFAULT_PRICING);
  const chat: Price = { inputPerMillionUsd: 3, outputPerMillionUsd: 15 };
  const rate = (price: Price): string =>
    `${formatUsd(price.inputPerMillionUsd)} in, ${formatUsd(price.outputPerMillionUsd)} out`;

  it('is the price chosen in the settings for a run that is not given one', () => {
    expect(resultsOf(clean)).toBe(resultsOf(clean, { price: chosen }));
    expect(comparisonOf(clean, noisy)).toBe(
      comparisonOf(clean, noisy, { priceA: chosen, priceB: chosen }),
    );
    expect(textOf(resultsOf(clean))).toContain(rate(chosen));
    expect(textOf(comparisonOf(clean, noisy))).toContain(
      `multiplied by the price you set (${rate(chosen)}, per million tokens)`,
    );
  });

  it('is the price a run is given, in place of the one chosen in the settings', () => {
    const html = resultsOf(clean, { price: chat });
    expectAccessibleStructure(html);
    const text = textOf(html);
    expect(text).toContain('Price used');
    expect(text).toContain(rate(chat));
    expect(text).toContain('$0.375');
  });

  it('is no price for a run given null, so no cost is estimated and the text says so', () => {
    const text = textOf(resultsOf(clean, { price: null }));
    expect(text).toContain('No price is set, so cost is not estimated.');
    expect(text).not.toContain('Price used');
  });

  it('costs each run of a comparison at its own price and names both', () => {
    const html = comparisonOf(clean, noisy, { priceB: chat });
    expectAccessibleStructure(html);
    const text = textOf(html);
    expect(text).toContain(
      `the price set for each run (Prompt v1 at ${rate(chosen)}; Prompt v2 at ${rate(chat)}; per million tokens)`,
    );
    expect(text).toContain('$0.375');
  });

  it('leaves a compared run given null without a cost and says which run it is', () => {
    const text = textOf(comparisonOf(clean, noisy, { priceB: null }));
    expect(text).toContain('No price is set for Prompt v2, so its cost is not estimated.');
    expect(text).toContain(`the price set for Prompt v1 (${rate(chosen)}, per million tokens)`);
    expect(textOf(comparisonOf(clean, noisy, { priceA: null, priceB: null }))).toContain(
      'No price is set, so cost is not estimated.',
    );
  });
});
