import { describe, expect, it } from 'vitest';
import { bandStats, multilabelReport, type BinaryPoint, type MultilabelRow } from '@shared/metrics';

const row = (actual: string[], damaged: number, late: number): MultilabelRow => ({
  actual,
  probabilities: { damaged, late },
});

const labels = ['damaged', 'late'];

const rows: MultilabelRow[] = [
  row(['damaged'], 0.9, 0.2),
  row(['damaged', 'late'], 0.8, 0.7),
  row(['late'], 0.6, 0.9),
  row([], 0.3, 0.1),
  row([], 0.4, 0.6),
  row(['late'], 0.1, 0.4),
];

describe('multilabelReport', () => {
  it('computes per-label ranking quality and threshold metrics by hand', () => {
    const report = multilabelReport(rows, { labels });
    expect(report).not.toBeNull();
    if (!report) return;
    expect(report.rows).toBe(6);
    expect(report.threshold).toBe(0.5);
    expect(report.labels.map((entry) => entry.label)).toEqual(labels);

    const [damaged, late] = report.labels;
    expect(damaged).toMatchObject({ n: 6, support: 2 });
    expect(damaged?.prevalence).toBeCloseTo(1 / 3, 12);
    expect(damaged?.auc).toBeCloseTo(1, 12);
    expect(damaged?.averagePrecision).toBeCloseTo(1, 12);
    expect(damaged?.precision).toBeCloseTo(2 / 3, 12);
    expect(damaged?.recall).toBeCloseTo(1, 12);
    expect(damaged?.f1).toBeCloseTo(0.8, 12);
    expect(damaged?.bestF1?.threshold).toBe(0.8);
    expect(damaged?.bestF1?.f1).toBeCloseTo(1, 12);

    expect(late).toMatchObject({ n: 6, support: 3 });
    expect(late?.prevalence).toBeCloseTo(0.5, 12);
    expect(late?.auc).toBeCloseTo(8 / 9, 12);
    expect(late?.averagePrecision).toBeCloseTo(11 / 12, 12);
    expect(late?.precision).toBeCloseTo(2 / 3, 12);
    expect(late?.recall).toBeCloseTo(2 / 3, 12);
    expect(late?.f1).toBeCloseTo(2 / 3, 12);
    expect(late?.bestF1?.threshold).toBe(0.4);
    expect(late?.bestF1?.f1).toBeCloseTo(6 / 7, 12);
  });

  it('averages over labels and pools every decision for the micro figures', () => {
    const report = multilabelReport(rows, { labels });
    expect(report?.macroAuc).toBeCloseTo(17 / 18, 12);
    expect(report?.macroAveragePrecision).toBeCloseTo(23 / 24, 12);
    expect(report?.macroF1).toBeCloseTo(11 / 15, 12);
    expect(report?.microPrecision).toBeCloseTo(4 / 6, 12);
    expect(report?.microRecall).toBeCloseTo(4 / 5, 12);
    expect(report?.microF1).toBeCloseTo(8 / 11, 12);
  });

  it('counts exact label-set matches and wrong decisions on complete cases', () => {
    const report = multilabelReport(rows, { labels });
    expect(report?.completeRows).toBe(6);
    expect(report?.subsetAccuracy).toBeCloseTo(0.5, 12);
    expect(report?.hammingLoss).toBeCloseTo(3 / 12, 12);
  });

  it('predicts a label from the threshold option', () => {
    const report = multilabelReport(rows, { labels, threshold: 0.75 });
    expect(report?.threshold).toBe(0.75);
    const [damaged, late] = report?.labels ?? [];
    expect(damaged?.f1).toBeCloseTo(1, 12);
    expect(late?.precision).toBeCloseTo(1, 12);
    expect(late?.recall).toBeCloseTo(1 / 3, 12);
    expect(late?.f1).toBeCloseTo(0.5, 12);
    expect(report?.macroF1).toBeCloseTo(0.75, 12);
  });

  it('predicts at exactly the threshold', () => {
    const report = multilabelReport([row(['damaged'], 0.5, 0.5), row([], 0.1, 0.1)], { labels });
    expect(report?.labels[0]?.recall).toBe(1);
    expect(report?.subsetAccuracy).toBeCloseTo(0.5, 12);
  });

  it('skips a label with no probability for a case and keeps incomplete cases out of the set metrics', () => {
    const report = multilabelReport([...rows, { actual: ['late'], probabilities: { late: 0.8 } }], {
      labels,
    });
    expect(report?.rows).toBe(7);
    expect(report?.labels[0]?.n).toBe(6);
    expect(report?.labels[1]?.n).toBe(7);
    expect(report?.labels[1]?.support).toBe(4);
    expect(report?.completeRows).toBe(6);
    expect(report?.subsetAccuracy).toBeCloseTo(0.5, 12);

    const nan = multilabelReport([...rows, row(['late'], Number.NaN, 0.8)], { labels });
    expect(nan?.labels[0]?.n).toBe(6);
    expect(nan?.completeRows).toBe(6);
  });

  it('ignores actual labels that are not being reported', () => {
    const withOther = rows.map((entry, i) => (i === 3 ? { ...entry, actual: ['other'] } : entry));
    expect(multilabelReport(withOther, { labels })).toEqual(multilabelReport(rows, { labels }));
  });

  it('uses null for a label that never applies and leaves it out of the macro averages', () => {
    const withGhost = rows.map((entry) => ({
      ...entry,
      probabilities: { ...entry.probabilities, ghost: 0.05 },
    }));
    const report = multilabelReport(withGhost, { labels: [...labels, 'ghost'] });
    const ghost = report?.labels[2];
    expect(ghost).toEqual({
      label: 'ghost',
      n: 6,
      support: 0,
      prevalence: 0,
      auc: null,
      averagePrecision: null,
      precision: null,
      recall: null,
      f1: null,
      bestF1: null,
    });
    expect(report?.macroAuc).toBeCloseTo(17 / 18, 12);
    expect(report?.macroF1).toBeCloseTo(11 / 15, 12);
    expect(report?.hammingLoss).toBeCloseTo(3 / 18, 12);
  });

  it('has no macro or set metrics when nothing is defined', () => {
    const report = multilabelReport([{ actual: [], probabilities: {} }], { labels });
    expect(report).toMatchObject({
      rows: 1,
      macroAuc: null,
      macroAveragePrecision: null,
      macroF1: null,
      microPrecision: null,
      microRecall: null,
      microF1: null,
      completeRows: 0,
      subsetAccuracy: null,
      hammingLoss: null,
    });
    expect(report?.labels.every((entry) => entry.n === 0 && entry.prevalence === null)).toBe(true);
  });

  it('returns null without rows or labels and ignores a repeated label', () => {
    expect(multilabelReport([], { labels })).toBeNull();
    expect(multilabelReport(rows, { labels: [] })).toBeNull();
    expect(multilabelReport(rows, { labels: ['late', 'late'] })?.labels).toHaveLength(1);
  });

  it('does not mutate its input', () => {
    const frozen = Object.freeze(
      rows.map((entry) =>
        Object.freeze({
          actual: Object.freeze([...entry.actual]),
          probabilities: entry.probabilities,
        }),
      ),
    );
    expect(multilabelReport(frozen, { labels })).toEqual(multilabelReport(rows, { labels }));
  });
});

describe('bandStats', () => {
  const point = (score: number, positive: boolean, weight?: number): BinaryPoint => ({
    score,
    positive,
    weight,
  });
  const points: BinaryPoint[] = [
    point(0.05, false),
    point(0.1, false),
    point(0.2, true),
    point(0.3, false),
    point(0.5, true),
    point(0.5, false),
    point(0.6, true),
    point(0.85, false),
    point(0.9, true),
    point(0.95, true),
  ];

  it('splits the cases into reject, needs review and select', () => {
    const stats = bandStats(points, { rejectBelow: 0.3, selectFrom: 0.8 });
    expect(stats).not.toBeNull();
    if (!stats) return;
    expect(stats.reject).toMatchObject({ count: 3, weight: 3, positives: 1 });
    expect(stats.needsReview).toMatchObject({ count: 4, weight: 4, positives: 2 });
    expect(stats.select).toMatchObject({ count: 3, weight: 3, positives: 2 });
    expect(stats.reject.share).toBeCloseTo(0.3, 12);
    expect(stats.needsReview.share).toBeCloseTo(0.4, 12);
    expect(stats.select.share).toBeCloseTo(0.3, 12);
    expect(stats.reject.positiveRate).toBeCloseTo(1 / 3, 12);
    expect(stats.needsReview.positiveRate).toBeCloseTo(0.5, 12);
    expect(stats.decidedShare).toBeCloseTo(0.6, 12);
    expect(stats.decidedAccuracy).toBeCloseTo(4 / 6, 12);
    expect(stats.selectPrecision).toBeCloseTo(2 / 3, 12);
    expect(stats.rejectNpv).toBeCloseTo(2 / 3, 12);
  });

  it('rejects strictly below the lower cut and selects from the upper cut', () => {
    const stats = bandStats([point(0.3, false), point(0.8, true)], {
      rejectBelow: 0.3,
      selectFrom: 0.8,
    });
    expect(stats?.reject.count).toBe(0);
    expect(stats?.needsReview.count).toBe(1);
    expect(stats?.select.count).toBe(1);
  });

  it('has no review band when both cuts are equal', () => {
    const stats = bandStats(points, { rejectBelow: 0.5, selectFrom: 0.5 });
    expect(stats?.needsReview.count).toBe(0);
    expect(stats?.needsReview.positiveRate).toBeNull();
    expect(stats?.decidedShare).toBe(1);
    expect(stats?.reject.count).toBe(4);
    expect(stats?.select.count).toBe(6);
  });

  it('reports null decided figures when everything needs review', () => {
    const stats = bandStats([point(0.5, true), point(0.6, false)], {
      rejectBelow: 0.1,
      selectFrom: 0.9,
    });
    expect(stats?.decidedShare).toBe(0);
    expect(stats?.decidedAccuracy).toBeNull();
    expect(stats?.selectPrecision).toBeNull();
    expect(stats?.rejectNpv).toBeNull();
  });

  it('treats a weight as a repeat count', () => {
    const weighted = [point(0.9, true, 3), point(0.1, false, 2), point(0.5, true)];
    const repeated = [
      ...Array.from({ length: 3 }, () => point(0.9, true)),
      ...Array.from({ length: 2 }, () => point(0.1, false)),
      point(0.5, true),
    ];
    const options = { rejectBelow: 0.3, selectFrom: 0.8 };
    const a = bandStats(weighted, options);
    const b = bandStats(repeated, options);
    expect(a?.select.weight).toBe(3);
    expect(a?.select.count).toBe(1);
    expect(a?.select.share).toBeCloseTo(0.5, 12);
    expect(a?.decidedAccuracy).toBeCloseTo(b?.decidedAccuracy ?? Number.NaN, 12);
    expect(a?.decidedShare).toBeCloseTo(b?.decidedShare ?? Number.NaN, 12);
  });

  it('returns null for empty input, reversed cuts or non-finite cuts', () => {
    expect(bandStats([], { rejectBelow: 0.3, selectFrom: 0.8 })).toBeNull();
    expect(bandStats(points, { rejectBelow: 0.8, selectFrom: 0.3 })).toBeNull();
    expect(bandStats(points, { rejectBelow: Number.NaN, selectFrom: 0.8 })).toBeNull();
    expect(
      bandStats(points, { rejectBelow: 0.3, selectFrom: Number.POSITIVE_INFINITY }),
    ).toBeNull();
  });
});
