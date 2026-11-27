import { describe, expect, it } from 'vitest';
import { disparity, sliceReport, wilsonInterval, type SliceRow } from '@shared/metrics';

const entry = (slice: string, score: number, positive: boolean, weight?: number): SliceRow => ({
  slice,
  score,
  positive,
  weight,
});

const rows: SliceRow[] = [
  entry('north', 0.9, true),
  entry('north', 0.6, true),
  entry('north', 0.2, true),
  entry('north', 0.7, false),
  entry('north', 0.1, false),
  entry('north', 0.3, false),
  entry('south', 0.8, true),
  entry('south', 0.4, true),
  entry('south', 0.9, false),
  entry('south', 0.2, false),
  entry('west', 0.6, false),
];

const options = { threshold: 0.5, minCount: 3 };

describe('sliceReport', () => {
  it('computes the confusion rates of each slice by hand, largest slice first', () => {
    const report = sliceReport(rows, options);
    expect(report.map((slice) => slice.slice)).toEqual(['north', 'south', 'west']);

    const [north, south, west] = report;
    expect(north).toMatchObject({ n: 6, weight: 6, positives: 3, small: false });
    expect(north?.prevalence).toBeCloseTo(0.5, 12);
    expect(north?.flaggedRate).toBeCloseTo(0.5, 12);
    expect(north?.tpr).toBeCloseTo(2 / 3, 12);
    expect(north?.fnr).toBeCloseTo(1 / 3, 12);
    expect(north?.fpr).toBeCloseTo(1 / 3, 12);
    expect(north?.precision).toBeCloseTo(2 / 3, 12);
    expect(north?.meanScore).toBeCloseTo(2.8 / 6, 12);

    expect(south).toMatchObject({ n: 4, positives: 2, small: false });
    expect(south?.tpr).toBeCloseTo(0.5, 12);
    expect(south?.fpr).toBeCloseTo(0.5, 12);
    expect(south?.precision).toBeCloseTo(0.5, 12);
    expect(south?.meanScore).toBeCloseTo(0.575, 12);

    expect(west).toMatchObject({ n: 1, positives: 0, small: true });
    expect(west?.prevalence).toBe(0);
    expect(west?.flaggedRate).toBe(1);
    expect(west?.fpr).toBe(1);
    expect(west?.precision).toBe(0);
  });

  it('uses null, not NaN, for rates without a denominator', () => {
    const west = sliceReport(rows, options)[2];
    expect(west?.tpr).toBeNull();
    expect(west?.fnr).toBeNull();
    expect(west?.tprCi).toBeNull();
    const onlyPositives = sliceReport([entry('a', 0.2, true)], options)[0];
    expect(onlyPositives?.fpr).toBeNull();
    expect(onlyPositives?.fprCi).toBeNull();
    expect(onlyPositives?.precision).toBeNull();
    expect(onlyPositives?.flaggedRate).toBe(0);
  });

  it('gives Wilson intervals for the true and false positive rates', () => {
    const north = sliceReport(rows, options)[0];
    const tpr = wilsonInterval(2, 3);
    const fpr = wilsonInterval(1, 3);
    expect(north?.tprCi?.low).toBeCloseTo(tpr?.low ?? Number.NaN, 12);
    expect(north?.tprCi?.high).toBeCloseTo(tpr?.high ?? Number.NaN, 12);
    expect(north?.fprCi?.low).toBeCloseTo(fpr?.low ?? Number.NaN, 12);
    expect(north?.fprCi?.high).toBeCloseTo(fpr?.high ?? Number.NaN, 12);

    const tight = sliceReport(rows, { ...options, z: 1 })[0];
    expect((tight?.tprCi?.high ?? 0) - (tight?.tprCi?.low ?? 0)).toBeLessThan(
      (north?.tprCi?.high ?? 0) - (north?.tprCi?.low ?? 0),
    );
  });

  it('marks slices below the minimum count as small', () => {
    expect(sliceReport(rows, { threshold: 0.5 }).every((slice) => slice.small)).toBe(true);
    const bySize = (minCount: number) =>
      sliceReport(rows, { threshold: 0.5, minCount }).map((slice) => slice.small);
    expect(bySize(4)).toEqual([false, false, true]);
    expect(bySize(5)).toEqual([false, true, true]);
    expect(bySize(7)).toEqual([true, true, true]);
  });

  it('flags a case at exactly the threshold', () => {
    const [slice] = sliceReport([entry('a', 0.5, true), entry('a', 0.4999, false)], {
      threshold: 0.5,
    });
    expect(slice?.tpr).toBe(1);
    expect(slice?.fpr).toBe(0);
  });

  it('weights the rates and keeps the intervals when every weight is scaled', () => {
    const plain = sliceReport(rows, options);
    const doubled = sliceReport(
      rows.map((row) => ({ ...row, weight: 2 })),
      options,
    );
    doubled.forEach((slice, i) => {
      const base = plain[i];
      expect(slice.weight).toBeCloseTo((base?.n ?? 0) * 2, 12);
      expect(slice.n).toBe(base?.n);
      expect(slice.tpr).toEqual(base?.tpr);
      expect(slice.fpr).toEqual(base?.fpr);
      expect(slice.meanScore).toBeCloseTo(base?.meanScore ?? Number.NaN, 12);
      expect(slice.tprCi?.low ?? 0).toBeCloseTo(base?.tprCi?.low ?? 0, 12);
      expect(slice.fprCi?.high ?? 0).toBeCloseTo(base?.fprCi?.high ?? 0, 12);
    });

    const weighted = sliceReport([entry('a', 0.9, true, 3), entry('a', 0.1, true, 1)], options)[0];
    expect(weighted?.tpr).toBeCloseTo(0.75, 12);
    expect(weighted?.positives).toBe(2);
  });

  it('ignores rows with a non-finite score or a weight that is not above zero', () => {
    const report = sliceReport(
      [
        entry('a', 0.9, true),
        entry('a', Number.NaN, true),
        entry('a', 0.9, false, 0),
        entry('a', 0.9, false, -1),
        entry('ghost', Number.NaN, false),
      ],
      options,
    );
    expect(report).toHaveLength(1);
    expect(report[0]).toMatchObject({ slice: 'a', n: 1, positives: 1 });
  });

  it('orders equal-size slices by name and does not depend on the input order', () => {
    const shuffled = [...rows].reverse();
    expect(sliceReport(shuffled, options).map((slice) => slice.slice)).toEqual([
      'north',
      'south',
      'west',
    ]);
    const tie = sliceReport([entry('b', 0.1, false), entry('a', 0.1, false)], options);
    expect(tie.map((slice) => slice.slice)).toEqual(['a', 'b']);
  });

  it('returns an empty list for empty input and does not mutate it', () => {
    expect(sliceReport([], options)).toEqual([]);
    const frozen = Object.freeze(rows.map((row) => Object.freeze({ ...row })));
    expect(sliceReport(frozen, options)).toEqual(sliceReport(rows, options));
  });
});

describe('disparity', () => {
  it('compares the large slices and lists the small ones it ignored', () => {
    const result = disparity(sliceReport(rows, options));
    expect(result.compared).toBe(2);
    expect(result.ignoredSmall).toEqual(['west']);
    expect(result.fprGap).toBeCloseTo(1 / 6, 12);
    expect(result.fprRatio).toBeCloseTo(1.5, 12);
    expect(result.tprGap).toBeCloseTo(1 / 6, 12);
    expect(result.worstFprSlice).toBe('south');
    expect(result.worstTprSlice).toBe('south');
  });

  it('would have picked the small slice if it had not been ignored', () => {
    const everything = disparity(sliceReport(rows, { ...options, minCount: 1 }));
    expect(everything.ignoredSmall).toEqual([]);
    expect(everything.worstFprSlice).toBe('west');
    expect(everything.fprGap).toBeCloseTo(1 - 1 / 3, 12);
  });

  it('has no ratio when the lowest false positive rate is zero', () => {
    const result = disparity(
      sliceReport(
        [
          entry('a', 0.9, true),
          entry('a', 0.1, false),
          entry('a', 0.2, false),
          entry('a', 0.3, false),
          entry('b', 0.9, true),
          entry('b', 0.9, false),
          entry('b', 0.2, false),
          entry('b', 0.3, false),
        ],
        { threshold: 0.5, minCount: 3 },
      ),
    );
    expect(result.fprGap).toBeCloseTo(1 / 3, 12);
    expect(result.fprRatio).toBeNull();
    expect(result.worstFprSlice).toBe('b');
  });

  it('gives the larger slice on a tie', () => {
    const result = disparity(
      sliceReport(
        [
          entry('x', 0.9, false),
          entry('x', 0.1, false),
          entry('x', 0.9, true),
          entry('x', 0.1, true),
          entry('y', 0.9, false),
          entry('y', 0.1, false),
          entry('y', 0.9, true),
        ],
        { threshold: 0.5, minCount: 3 },
      ),
    );
    expect(result.fprGap).toBe(0);
    expect(result.worstFprSlice).toBe('x');
    expect(result.worstTprSlice).toBe('x');
  });

  it('has no gaps with fewer than two comparable slices', () => {
    const single = disparity(sliceReport(rows.slice(0, 6), options));
    expect(single).toEqual({
      compared: 1,
      ignoredSmall: [],
      fprGap: null,
      fprRatio: null,
      tprGap: null,
      worstFprSlice: null,
      worstTprSlice: null,
    });
    expect(disparity([])).toEqual({ ...single, compared: 0 });
    const allSmall = disparity(sliceReport(rows, { threshold: 0.5, minCount: 50 }));
    expect(allSmall.compared).toBe(0);
    expect(allSmall.ignoredSmall).toEqual(['north', 'south', 'west']);
    expect(allSmall.fprGap).toBeNull();
  });
});
