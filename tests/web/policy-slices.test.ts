import { describe, expect, it } from 'vitest';
import {
  evaluatePolicy,
  reweightPoints,
  targetPoints,
  type BandPolicy,
  type DatasetValue,
  type EvalRow,
  type PolicyCosts,
} from '@shared/index';
import { BAND_OFF } from '../../web/src/tabs/policy/defaults';
import {
  MISSING_SLICE,
  binaryTargetsOf,
  scoredRows,
  sliceColumnsOf,
  sliceLabelOf,
  type ScoredRow,
} from '../../web/src/tabs/policy/scored';
import {
  CHECK_BEFORE_SETTING,
  GAP_CAUSE_NOTE,
  MAX_SLICE_ROWS,
  classWeights,
  sliceTable,
  type SliceRow,
  type SliceTable,
} from '../../web/src/tabs/policy/sliceBands';
import { makeSavedRun } from '../helpers/savedRun';

const COSTS: PolicyCosts = { missedFraud: 100, reviewCase: 10, falseHold: 50, reviewerRecall: 0.5 };
const BANDS: BandPolicy = { reviewFrom: 0.3, holdFrom: 0.9 };

const TASK = makeSavedRun().task;
const TARGET = (() => {
  const target = binaryTargetsOf(TASK)[0];
  if (!target) throw new Error('The fixture run has no yes or no question.');
  return target;
})();

/** Scores that land in each band of BANDS. */
const HELD = 0.95;
const REVIEWED = 0.5;
const APPROVED = 0.1;

interface Mix {
  heldFraud?: number;
  reviewedFraud?: number;
  missedFraud?: number;
  heldLegit?: number;
  reviewedLegit?: number;
  approvedLegit?: number;
}

let serial = 0;

/** Orders of one group, each landing in the band its name says, in a column called "region". */
function group(region: DatasetValue | undefined, mix: Mix): EvalRow[] {
  const rows: EvalRow[] = [];
  const add = (count: number | undefined, fraud: boolean, score: number): void => {
    for (let i = 0; i < (count ?? 0); i++) {
      serial += 1;
      const record: Record<string, DatasetValue> = { order_id: `o${serial}`, is_fraud: fraud };
      if (region !== undefined) record.region = region;
      rows.push({
        id: `o${serial}`,
        record,
        answers: { fraud: { type: 'noul', probability: score } },
      });
    }
  };
  add(mix.heldFraud, true, HELD);
  add(mix.reviewedFraud, true, REVIEWED);
  add(mix.missedFraud, true, APPROVED);
  add(mix.heldLegit, false, HELD);
  add(mix.reviewedLegit, false, REVIEWED);
  add(mix.approvedLegit, false, APPROVED);
  return rows;
}

const scoredOf = (rows: EvalRow[]): ScoredRow[] => scoredRows(TARGET, TASK, rows);

/** The run's own fraud share, so that every order keeps a weight of 1 and the shares can be counted by hand. */
const ownShare = (scored: readonly ScoredRow[]): number =>
  scored.filter(({ point }) => point.positive).length / scored.length;

function tableOf(rows: EvalRow[], baseRate?: number, bands: BandPolicy = BANDS): SliceTable {
  const scored = scoredOf(rows);
  const table = sliceTable({
    scored,
    column: 'region',
    baseRate: baseRate ?? ownShare(scored),
    bands,
    costs: COSTS,
  });
  if (!table) throw new Error('Expected a table.');
  return table;
}

function rowOf(table: SliceTable, label: string): SliceRow {
  const found = table.rows.find((row) => row.label === label);
  if (!found) throw new Error(`No row for ${label}.`);
  return found;
}

/*
 * North and South are the two groups big enough to compare; East and the orders with no region are small.
 *   North  20: 6 fraud held, 4 fraud reviewed; 2 legitimate held, 4 reviewed, 4 approved
 *   South  20: 8 fraud held, 2 fraud missed;   1 legitimate held, 9 approved
 *   East    4: 2 fraud held, 2 legitimate approved
 *   (missing) 4, written four ways: 1 fraud reviewed, 1 legitimate held, 2 legitimate approved
 * With a fraud share equal to the run's own, every order weighs 1.
 */
const RUN: EvalRow[] = [
  ...group('North', {
    heldFraud: 6,
    reviewedFraud: 4,
    heldLegit: 2,
    reviewedLegit: 4,
    approvedLegit: 4,
  }),
  ...group('South', { heldFraud: 8, missedFraud: 2, heldLegit: 1, approvedLegit: 9 }),
  ...group('East', { heldFraud: 2, approvedLegit: 2 }),
  ...group(undefined, { reviewedFraud: 1 }),
  ...group(null, { approvedLegit: 1 }),
  ...group('  ', { heldLegit: 1 }),
  ...group('', { approvedLegit: 1 }),
];

describe('which orders are scored', () => {
  it('keeps the orders that have a score and a label, in order, exactly as the metrics do', () => {
    const rows: EvalRow[] = [
      ...group('North', { heldFraud: 1, approvedLegit: 1 }),
      { id: 'failed', record: { order_id: 'failed', is_fraud: true }, answers: null },
      {
        id: 'no-label',
        record: { order_id: 'no-label' },
        answers: { fraud: { type: 'noul', probability: 0.5 } },
      },
      { id: 'no-answer', record: { order_id: 'no-answer', is_fraud: true }, answers: {} },
      ...group('South', { reviewedFraud: 1 }),
    ];
    const scored = scoredOf(rows);
    expect(scored.map(({ row }) => row.id)).toEqual([rows[0]?.id, rows[1]?.id, rows[5]?.id]);
    expect(scored.map(({ point }) => point)).toEqual(targetPoints(TARGET, TASK, rows));
  });

  it('names the groups of a column the way the Evaluate tab does', () => {
    expect(sliceLabelOf(' East ')).toBe('East');
    expect(sliceLabelOf(3)).toBe('3');
    expect(sliceLabelOf(0)).toBe('0');
    expect(sliceLabelOf(false)).toBe('false');
    expect(sliceLabelOf(['a', 'b'])).toBe('a | b');
    for (const empty of [undefined, null, '', '   ', []])
      expect(sliceLabelOf(empty)).toBe(MISSING_SLICE);
    expect(MISSING_SLICE).toBe('(missing)');
  });

  it('lists each slice column once', () => {
    expect(sliceColumnsOf({ ...TASK, sliceColumns: ['region', 'tier', 'region'] })).toEqual([
      'region',
      'tier',
    ]);
    expect(sliceColumnsOf(TASK)).toEqual([]);
  });
});

describe('the weight of each order', () => {
  it('makes fraud the chosen share of the whole run', () => {
    expect(classWeights(23, 23, 0.5)).toEqual({ positive: 1, negative: 1 });
    const weights = classWeights(4, 6, 0.04);
    expect(weights?.positive).toBeCloseTo(0.1, 12);
    expect(weights?.negative).toBeCloseTo(1.6, 12);
  });

  it('has no weights with one class, and keeps an extreme share inside what the model accepts', () => {
    expect(classWeights(0, 10, 0.01)).toBeNull();
    expect(classWeights(10, 0, 0.01)).toBeNull();
    expect(classWeights(5, 5, 5)).toEqual(classWeights(5, 5, 0.999));
    expect(classWeights(5, 5, NaN)).toEqual(classWeights(5, 5, 0.01));
  });
});

describe('what the bands do to each group', () => {
  it('counts each group by hand', () => {
    const table = tableOf(RUN);
    expect(table.column).toBe('region');
    expect(table.rows.map((row) => row.label)).toEqual(['North', 'South', '(missing)', 'East']);
    expect(table.rows.map((row) => row.scored)).toEqual([20, 20, 4, 4]);

    const north = rowOf(table, 'North');
    expect(north.reviewShare).toBeCloseTo(0.4, 12);
    expect(north.holdShare).toBeCloseTo(0.4, 12);
    // 6 held fraud and 4 reviewed fraud at a reviewer recall of one half
    expect(north.fraudCaught).toBeCloseTo(0.8, 12);
    expect(north.legitimateHeld).toBeCloseTo(0.2, 12);

    const south = rowOf(table, 'South');
    expect(south.reviewShare).toBeCloseTo(0, 12);
    expect(south.holdShare).toBeCloseTo(0.45, 12);
    expect(south.fraudCaught).toBeCloseTo(0.8, 12);
    expect(south.legitimateHeld).toBeCloseTo(0.1, 12);

    const east = rowOf(table, 'East');
    expect(east.reviewShare).toBeCloseTo(0, 12);
    expect(east.holdShare).toBeCloseTo(0.5, 12);
    expect(east.fraudCaught).toBeCloseTo(1, 12);
    expect(east.legitimateHeld).toBeCloseTo(0, 12);

    const missing = rowOf(table, '(missing)');
    expect(missing.reviewShare).toBeCloseTo(0.25, 12);
    expect(missing.holdShare).toBeCloseTo(0.25, 12);
    expect(missing.fraudCaught).toBeCloseTo(0.5, 12);
    expect(missing.legitimateHeld).toBeCloseTo(1 / 3, 12);
  });

  it('puts every way of leaving the column empty into one group', () => {
    const table = tableOf(RUN);
    expect(table.rows.filter((row) => row.label === MISSING_SLICE)).toHaveLength(1);
    expect(table.totalGroups).toBe(4);
    expect(table.hidden).toBe(0);
  });

  it('marks groups under 20 orders as small, and 20 orders is not small', () => {
    const table = tableOf(RUN);
    expect(table.smallGroups).toBe(2);
    expect(rowOf(table, 'North').small).toBe(false);
    expect(rowOf(table, 'South').small).toBe(false);
    expect(rowOf(table, 'East').small).toBe(true);
    expect(rowOf(table, '(missing)').small).toBe(true);
    expect(rowOf(table, 'East').notes).toContain('Small group');
    expect(rowOf(table, 'North').notes).not.toContain('Small group');
    const nineteen = tableOf([
      ...group('A', { heldFraud: 10, approvedLegit: 9 }),
      ...group('B', { heldFraud: 10, approvedLegit: 10 }),
    ]);
    expect(rowOf(nineteen, 'A').small).toBe(true);
    expect(rowOf(nineteen, 'B').small).toBe(false);
  });

  it('agrees with pricing each group on the re-weighted orders', () => {
    for (const baseRate of [0.5, 0.2, 0.01]) {
      const scored = scoredOf(RUN);
      const weighted = reweightPoints(
        scored.map(({ point }) => point),
        baseRate,
      );
      const table = tableOf(RUN, baseRate);
      for (const row of table.rows) {
        const members = weighted.filter(
          (_, i) => sliceLabelOf(scored[i]?.row.record.region) === row.label,
        );
        const outcome = evaluatePolicy(members, BANDS, COSTS);
        expect(outcome).not.toBeNull();
        expect(row.reviewShare).toBeCloseTo(outcome?.shares.review ?? NaN, 12);
        expect(row.holdShare).toBeCloseTo(outcome?.shares.hold ?? NaN, 12);
        expect(row.fraudCaught).toBeCloseTo(outcome?.recall ?? NaN, 12);
        expect(row.legitimateHeld).toBeCloseTo(outcome?.falseHoldRate ?? NaN, 12);
      }
    }
  });

  it('re-weights to the production fraud share before it splits the groups', () => {
    // at 1 percent fraud each fraud weighs 0.02 and each legitimate order 1.98 (23 of each in a run of 46)
    const rows = [
      ...group('North', {
        heldFraud: 6,
        reviewedFraud: 4,
        heldLegit: 2,
        reviewedLegit: 4,
        approvedLegit: 4,
      }),
      ...group('South', { heldFraud: 8, missedFraud: 2, heldLegit: 1, approvedLegit: 9 }),
      ...group('East', { heldFraud: 2, approvedLegit: 2 }),
      ...group('West', { reviewedFraud: 1, approvedLegit: 1 }),
    ];
    const table = tableOf(rows, 0.01);
    const north = rowOf(table, 'North');
    expect(north.holdShare).toBeCloseTo((6 * 0.02 + 2 * 1.98) / 20, 9);
    expect(north.reviewShare).toBeCloseTo((4 * 0.02 + 4 * 1.98) / 20, 9);
    expect(north.fraudCaught).toBeCloseTo(0.8, 9);
    const south = rowOf(table, 'South');
    expect(south.holdShare).toBeCloseTo((8 * 0.02 + 1 * 1.98) / 20, 9);
  });

  it('has nothing to report for a share of fraud or legitimate orders that a group lacks', () => {
    const table = tableOf([
      ...group('A', { heldFraud: 2, approvedLegit: 2 }),
      ...group('B', { approvedLegit: 3 }),
      ...group('C', { heldFraud: 3 }),
    ]);
    expect(rowOf(table, 'B').fraudCaught).toBeNull();
    expect(rowOf(table, 'B').legitimateHeld).toBe(0);
    expect(rowOf(table, 'C').legitimateHeld).toBeNull();
    expect(rowOf(table, 'C').fraudCaught).toBe(1);
  });

  it('has no table without both fraud and legitimate orders', () => {
    const fraudOnly = scoredOf(group('A', { heldFraud: 5 }));
    const legitOnly = scoredOf(group('A', { approvedLegit: 5 }));
    for (const scored of [fraudOnly, legitOnly, []]) {
      expect(
        sliceTable({ scored, column: 'region', baseRate: 0.01, bands: BANDS, costs: COSTS }),
      ).toBeNull();
    }
  });

  it('puts a column the records do not have into one group', () => {
    const scored = scoredOf(RUN);
    const table = sliceTable({
      scored,
      column: 'continent',
      baseRate: 0.5,
      bands: BANDS,
      costs: COSTS,
    });
    expect(table?.rows.map((row) => row.label)).toEqual([MISSING_SLICE]);
    expect(table?.findings).toEqual(['Too few groups with 20 or more scored orders to compare.']);
  });

  it('prices the empty review band, a band that is off, and both off', () => {
    const none = tableOf(RUN, undefined, { reviewFrom: BAND_OFF, holdFrom: BAND_OFF });
    for (const row of none.rows) {
      expect(row.reviewShare).toBe(0);
      expect(row.holdShare).toBe(0);
    }
    const emptyReview = tableOf(RUN, undefined, { reviewFrom: 0.9, holdFrom: 0.9 });
    for (const row of emptyReview.rows) expect(row.reviewShare).toBe(0);
    expect(rowOf(emptyReview, 'South').holdShare).toBeCloseTo(0.45, 12);
  });
});

describe('what the table says about gaps', () => {
  it('calls out a large gap in review share in words, and notes both groups', () => {
    const table = tableOf(RUN);
    expect(table.gaps.review).toMatchObject({
      measure: 'review',
      high: { label: 'North' },
      low: { label: 'South' },
      ratio: null,
      large: true,
    });
    expect(table.findings[0]).toBe(
      'Large gap in the share sent to review: 40 percent for North against 0 percent for South.',
    );
    expect(rowOf(table, 'North').notes).toEqual(['Highest review share']);
    expect(rowOf(table, 'South').notes).toEqual(['Lowest review share']);
  });

  it('says there is no large gap when the groups are close, and still gives the range', () => {
    const table = tableOf(RUN);
    expect(table.gaps.hold?.large).toBe(false);
    expect(table.findings[1]).toBe(
      'No large gap in the share held between groups of 20 or more orders (40 percent to 45 percent).',
    );
    expect(table.findings).toHaveLength(2);
  });

  it('says how many times as often when the quieter group is flagged at all', () => {
    const table = tableOf([
      ...group('A', { heldFraud: 4, reviewedLegit: 8, approvedLegit: 8 }),
      ...group('B', { heldFraud: 4, reviewedLegit: 2, approvedLegit: 14 }),
    ]);
    expect(table.gaps.review?.ratio).toBeCloseTo(4, 9);
    expect(table.findings[0]).toBe(
      'Large gap in the share sent to review: 40 percent for A against 10 percent for B, 4 times as often.',
    );
    expect(table.findings[1]).toBe(
      'No large gap in the share held between groups of 20 or more orders (20 percent to 20 percent).',
    );
  });

  it('does not call a gap of a fraction of a percentage point large, however many times as often', () => {
    const table = tableOf([
      ...group('A', { heldFraud: 20, reviewedLegit: 1, approvedLegit: 179 }),
      ...group('B', { heldFraud: 20, reviewedLegit: 4, approvedLegit: 176 }),
    ]);
    expect(table.gaps.review?.large).toBe(false);
    expect(table.gaps.review?.ratio).toBeCloseTo(4, 9);
    expect(table.findings[0]).toBe(
      'No large gap in the share sent to review between groups of 20 or more orders (0.5 percent to 2 percent).',
    );
    expect(rowOf(table, 'A').notes).toEqual([]);
  });

  it('calls a gap large at exactly twice as often and 2 points apart', () => {
    const table = tableOf([
      ...group('A', { heldFraud: 20, reviewedLegit: 2, approvedLegit: 78 }),
      ...group('B', { heldFraud: 20, reviewedLegit: 4, approvedLegit: 76 }),
    ]);
    expect(table.gaps.review?.large).toBe(true);
    expect(table.findings[0]).toBe(
      'Large gap in the share sent to review: 4 percent for B against 2 percent for A, 2 times as often.',
    );
  });

  it('calls a gap of 10 points or more large even at a small ratio', () => {
    const table = tableOf([
      ...group('A', { heldFraud: 20, reviewedLegit: 60, approvedLegit: 120 }),
      ...group('B', { heldFraud: 20, reviewedLegit: 40, approvedLegit: 140 }),
    ]);
    // 30 percent against 20 percent of 200 orders: 1.5 times as often, but 10 points apart
    expect(table.gaps.review?.large).toBe(true);
    expect(table.findings[0]).toBe(
      'Large gap in the share sent to review: 30 percent for A against 20 percent for B, 1.5 times as often.',
    );
  });

  it('leaves small groups out of every comparison', () => {
    const table = tableOf([
      ...group('Big', { heldFraud: 10, reviewedLegit: 5, approvedLegit: 5 }),
      ...group('Also big', { heldFraud: 10, reviewedLegit: 5, approvedLegit: 5 }),
      ...group('Tiny', { heldFraud: 1, approvedLegit: 1 }),
    ]);
    expect(table.gaps.review?.high.label).not.toBe('Tiny');
    expect(table.gaps.review?.low.label).not.toBe('Tiny');
    expect(table.gaps.hold?.large).toBe(false);
    expect(rowOf(table, 'Tiny').small).toBe(true);
  });

  it('says there is too little to compare when fewer than two groups have 20 orders', () => {
    const table = tableOf([
      ...group('Big', { heldFraud: 10, reviewedLegit: 5, approvedLegit: 5 }),
      ...group('Small', { heldFraud: 2, approvedLegit: 2 }),
    ]);
    expect(table.gaps).toEqual({ review: null, hold: null });
    expect(table.findings).toEqual(['Too few groups with 20 or more scored orders to compare.']);
  });

  it('carries the responsible-use sentence and the caveat about causes', () => {
    expect(CHECK_BEFORE_SETTING).toBe(
      'Check this before you set a threshold: the same thresholds can flag some groups far more often.',
    );
    expect(GAP_CAUSE_NOTE).toContain('This table cannot tell which.');
  });
});

describe('a column with very many groups', () => {
  it('shows the largest groups first, at most 30, and says how many it left out', () => {
    const rows: EvalRow[] = [...group('Big', { heldFraud: 10, approvedLegit: 10 })];
    for (let i = 1; i <= 35; i++) {
      rows.push(...group(`G${String(i).padStart(2, '0')}`, { heldFraud: 1, approvedLegit: 1 }));
    }
    const table = tableOf(rows);
    expect(MAX_SLICE_ROWS).toBe(30);
    expect(table.rows).toHaveLength(30);
    expect(table.totalGroups).toBe(36);
    expect(table.hidden).toBe(6);
    expect(table.smallGroups).toBe(35);
    expect(table.rows[0]?.label).toBe('Big');
    expect(table.rows[1]?.label).toBe('G01');
    expect(table.rows[29]?.label).toBe('G29');
  });
});
