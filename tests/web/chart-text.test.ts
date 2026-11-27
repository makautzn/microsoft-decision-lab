import { describe, expect, it } from 'vitest';
import {
  describeExpectedCost,
  describeGains,
  describePrecisionRecall,
  describeReliability,
  describeRoc,
  joinList,
  NO_DATA_TEXT,
} from '../../web/src/ui/viz/chartText';

type Pt = { x: number; y: number };
const pts = (pairs: readonly (readonly [number, number])[]): Pt[] =>
  pairs.map(([x, y]) => ({ x, y }));
const usd = (n: number): string => `$${Math.round(n)}`;

describe('joinList', () => {
  it('joins one, two and many items', () => {
    expect(joinList([])).toBe('');
    expect(joinList(['a'])).toBe('a');
    expect(joinList(['a', 'b'])).toBe('a and b');
    expect(joinList(['a', 'b', 'c'])).toBe('a, b and c');
  });
});

describe('describePrecisionRecall', () => {
  const model = pts([
    [0, 1],
    [0.2, 0.97],
    [0.4, 0.93],
    [0.55, 0.88],
    [0.8, 0.6],
    [1, 0.31],
  ]);

  it('says where precision gives way and where it ends', () => {
    expect(describePrecisionRecall({ series: [{ label: 'Decision model', points: model }] })).toBe(
      'Precision (the share of flagged orders that are fraud) against recall (the share of fraud caught) for Decision model. ' +
        'Precision stays above 90% until recall reaches 55%, then falls to 31% at 100% recall.',
    );
  });

  it('moves down to the highest level the curve starts at or above', () => {
    const text = describePrecisionRecall({
      series: [
        {
          label: 'Decision model',
          points: pts([
            [0, 0.85],
            [0.3, 0.8],
            [0.6, 0.7],
            [1, 0.4],
          ]),
        },
      ],
    });
    expect(text).toContain(
      'Precision stays above 80% until recall reaches 60%, then falls to 40% at 100% recall.',
    );
  });

  it('handles a drop at the very last point', () => {
    const text = describePrecisionRecall({
      series: [
        {
          label: 'Decision model',
          points: pts([
            [0, 1],
            [0.5, 0.95],
            [1, 0.85],
          ]),
        },
      ],
    });
    expect(text).toContain(
      'Precision stays above 90% until recall reaches 100%, where it falls to 85%.',
    );
  });

  it('reports a curve that never falls, and one that starts low', () => {
    const steady = describePrecisionRecall({
      series: [
        {
          label: 'Decision model',
          points: pts([
            [0, 1],
            [0.5, 0.95],
            [1, 0.92],
          ]),
        },
      ],
    });
    expect(steady).toContain('Precision stays above 90% at every recall level up to 100%.');
    const low = describePrecisionRecall({
      series: [
        {
          label: 'Decision model',
          points: pts([
            [0.1, 0.4],
            [1, 0.2],
          ]),
        },
      ],
    });
    expect(low).toContain('Precision is 40% at 10% recall and 20% at 100% recall.');
  });

  it('compares series at 50% recall using the held step value', () => {
    const text = describePrecisionRecall({
      series: [
        {
          label: 'Decision model',
          points: pts([
            [0, 1],
            [0.5, 0.94],
            [0.7, 0.85],
            [1, 0.3],
          ]),
        },
        {
          label: 'Baseline score',
          points: pts([
            [0, 0.9],
            [0.5, 0.81],
            [1, 0.25],
          ]),
        },
      ],
    });
    expect(text).toContain('for Decision model and Baseline score.');
    expect(text).toContain(
      'For Decision model, precision stays above 90% until recall reaches 70%, then falls to 30% at 100% recall.',
    );
    expect(text).toContain(
      'At 50% recall, precision is 94% for Decision model and 81% for Baseline score.',
    );
  });

  it('adds the no-skill and operating point sentences', () => {
    const text = describePrecisionRecall({
      series: [{ label: 'Decision model', points: model }],
      prevalence: 0.02,
      operating: { recall: 0.62, precision: 0.91, label: 'Threshold 30%' },
    });
    expect(text).toContain(
      'A model that guessed would have precision of 2.0%, the share of orders that are fraud.',
    );
    expect(text).toContain('The marked point (Threshold 30%) is at 62% recall and 91% precision.');
  });

  it('falls back to the empty text when nothing can be plotted', () => {
    expect(describePrecisionRecall({ series: [] })).toBe(NO_DATA_TEXT);
    expect(
      describePrecisionRecall({ series: [{ label: 'x', points: [{ x: Number.NaN, y: 1 }] }] }),
    ).toBe(NO_DATA_TEXT);
  });
});

describe('describeRoc', () => {
  const curve = pts([
    [0, 0],
    [0.02, 0.5],
    [0.1, 0.9],
    [1, 1],
  ]);

  it('reads the curve at a 5% false positive rate and gives the area', () => {
    expect(describeRoc({ series: [{ label: 'Decision model', points: curve }] })).toBe(
      'True positive rate (the share of fraud caught) against false positive rate (the share of genuine orders flagged) for Decision model. ' +
        'The diagonal is chance. ' +
        'At a 5% false positive rate, the share of fraud caught is 65% for Decision model. ' +
        'Area under the curve is 0.92 for Decision model.',
    );
  });

  it('skips the area and the 5% reading when the curve does not cover them', () => {
    const text = describeRoc({
      series: [
        {
          label: 'Decision model',
          points: pts([
            [0.1, 0.5],
            [0.5, 0.9],
          ]),
        },
      ],
    });
    expect(text).not.toContain('Area under');
    expect(text).not.toContain('At a 5%');
  });

  it('describes the operating point', () => {
    const text = describeRoc({
      series: [{ label: 'Decision model', points: curve }],
      operating: { fpr: 0.04, tpr: 0.62, label: 'Current threshold' },
    });
    expect(text).toContain(
      'The marked point (Current threshold) catches 62% of fraud and flags 4% of genuine orders.',
    );
  });
});

describe('describeReliability', () => {
  it('says so when the curve stays close to the diagonal', () => {
    const text = describeReliability({
      series: [
        {
          label: 'Decision model',
          points: pts([
            [0.1, 0.12],
            [0.5, 0.48],
            [0.9, 0.91],
          ]),
        },
      ],
    });
    expect(text).toContain('Decision model stays within 3 points of the diagonal throughout.');
  });

  it('names the largest gap and its direction', () => {
    const over = describeReliability({
      series: [
        {
          label: 'Decision model',
          points: pts([
            [0.1, 0.08],
            [0.5, 0.4],
            [0.9, 0.7],
          ]),
        },
      ],
    });
    expect(over).toContain(
      'Decision model is furthest from the diagonal at a predicted probability of 90%, where the observed frequency is 70%. It overestimates the probability there.',
    );
    const under = describeReliability({
      series: [{ label: 'Decision model', points: pts([[0.5, 0.65]]) }],
    });
    expect(under).toContain('It underestimates the probability there.');
  });

  it('compares the gap of each series and locates half of the orders', () => {
    const text = describeReliability({
      series: [
        {
          label: 'Decision model',
          points: pts([
            [0.1, 0.12],
            [0.5, 0.48],
            [0.9, 0.91],
          ]),
        },
        {
          label: 'Baseline score',
          points: pts([
            [0.1, 0.2],
            [0.5, 0.35],
            [0.9, 0.7],
          ]),
        },
      ],
      bins: [
        { predicted: 0.45, count: 90 },
        { predicted: 0.05, count: 600 },
        { predicted: 0.85, count: 10 },
        { predicted: 0.15, count: 300 },
      ],
    });
    expect(text).toContain(
      'Largest gap from the diagonal: 2 points for Decision model and 20 points for Baseline score.',
    );
    expect(text).toContain('Half of the 1,000 orders have a predicted probability of 5% or lower.');
  });
});

describe('describeGains', () => {
  const gains = pts([
    [0, 0],
    [0.1, 0.45],
    [0.2, 0.7],
    [0.5, 0.92],
    [1, 1],
  ]);

  it('uses the riskiest 10% when there is no capacity', () => {
    expect(describeGains({ series: [{ label: 'Decision model', points: gains }] })).toContain(
      'Reviewing the riskiest 10% of orders catches 45% of fraud with Decision model, against 10% in random order.',
    );
  });

  it('reads the curve at the review capacity', () => {
    const text = describeGains({
      series: [{ label: 'Decision model', points: gains }],
      capacity: { share: 0.35, label: 'Daily review capacity' },
    });
    expect(text).toContain('The marked line (Daily review capacity) is at 35% of orders.');
    expect(text).toContain(
      'Reviewing the riskiest 35% of orders catches 81% of fraud with Decision model, against 35% in random order.',
    );
  });
});

describe('describeExpectedCost', () => {
  const cost = pts([
    [0, 2000],
    [0.1, 1400],
    [0.3, 900],
    [0.5, 1100],
    [1, 3000],
  ]);

  it('finds the lowest cost and compares the current threshold with it', () => {
    const text = describeExpectedCost({
      series: [{ label: 'Decision model', points: cost }],
      current: { threshold: 0.5, label: 'Current threshold' },
      formatCost: usd,
    });
    expect(text).toContain(
      'The lowest expected cost is $900 at a threshold of 30% for Decision model.',
    );
    expect(text).toContain(
      'At the current threshold of 50% the expected cost is $1100, $200 above the lowest.',
    );
  });

  it('says when the current threshold is already the lowest', () => {
    const text = describeExpectedCost({
      series: [{ label: 'Decision model', points: cost }],
      optimum: { threshold: 0.3, cost: 900, label: 'Lowest cost' },
      current: { threshold: 0.3, label: 'Current threshold' },
      formatCost: usd,
    });
    expect(text).toContain(
      'At the current threshold of 30% the expected cost is $900, the lowest.',
    );
  });

  it('lists the lowest cost of every series and defaults to dollars', () => {
    const text = describeExpectedCost({
      series: [
        { label: 'Decision model', points: cost },
        {
          label: 'Baseline score',
          points: pts([
            [0, 2500],
            [0.4, 1300],
            [1, 3500],
          ]),
        },
      ],
    });
    expect(text).toContain(
      'The lowest expected cost is $900.00 at a threshold of 30% for Decision model and $1,300.00 at a threshold of 40% for Baseline score.',
    );
  });
});
