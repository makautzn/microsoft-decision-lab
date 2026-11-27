import { describe, expect, it } from 'vitest';
import type { DatasetRecord } from '@shared/dataset';
import type { Answer, Usage } from '@shared/decision/parse';
import type {
  BinaryTarget,
  EvalTask,
  MulticlassTarget,
  MultilabelTarget,
  OrdinalTarget,
} from '@shared/eval';
import {
  auc,
  baselinePairs,
  clamp01,
  ece,
  matchesPositive,
  parseLabelList,
  pearson,
  summarizeRun,
  targetPoints,
  type EvalRow,
  type RunSummary,
  type TargetSummary,
} from '@shared/metrics';
import { createRng } from '@shared/rng';

const LEVELS = ['None', 'Low', 'Medium', 'High'];

const noul = (probability: number): Answer => ({ type: 'noul', probability });

const choice = (picked: string, approve: number, review: number, hold: number): Answer => ({
  type: 'choice',
  choice: picked,
  confidence: Math.max(approve, review, hold),
  probabilities: { approve, review, hold },
});

const score = (value: number): Answer => ({
  type: 'score',
  score: value,
  confidence: null,
  levels: LEVELS.map((label, index) => ({ index, label, probability: null })),
});

const usage = (input: number, output: number): Usage => ({
  inputTokens: input,
  outputTokens: output,
  totalTokens: input + output,
});

const fraudTarget: BinaryTarget = {
  kind: 'binary',
  question: 'is_fraud',
  labelColumn: 'fraud',
  positive: true,
};
const holdTarget: BinaryTarget = {
  kind: 'binary',
  name: 'Hold decision',
  question: 'action',
  positiveOption: 'hold',
  labelColumn: 'decision',
  positive: 'hold',
};
const actionTarget: MulticlassTarget = {
  kind: 'multiclass',
  question: 'action',
  labelColumn: 'decision',
  abstain: 'review',
};
const severityTarget: OrdinalTarget = {
  kind: 'ordinal',
  question: 'severity',
  labelColumn: 'severity_level',
};
const flagsTarget: MultilabelTarget = {
  kind: 'multilabel',
  labelColumn: 'flags',
  labels: [
    { question: 'tag_address', label: 'address_mismatch' },
    { question: 'tag_velocity', label: 'velocity' },
  ],
};

const task: EvalTask = {
  datasetId: 'logistics-fraud',
  stateMode: 'template',
  stateTemplate: 'Order {{order_id}} to {{region}}',
  stateFields: [],
  questions: {
    is_fraud: { type: 'noul' },
    action: { type: 'choice', criteria: { approve: null, review: null, hold: null } },
    severity: { type: 'score', criteria: LEVELS },
    tag_address: { type: 'noul' },
    tag_velocity: { type: 'noul' },
  },
  targets: [fraudTarget, holdTarget, actionTarget, severityTarget, flagsTarget],
  sliceColumns: ['region'],
  baselineColumn: 'legacy_score',
  idColumn: 'order_id',
};

interface Case {
  record: DatasetRecord;
  answers: Record<string, Answer>;
}

// o1..o9 are answered; each has a label column per target. o7 lacks the severity and tag answers,
// o8 has a blank severity level and no flags value, o9 has no fraud label and an invalid severity level.
const cases: Case[] = [
  {
    record: {
      fraud: true,
      decision: 'hold',
      severity_level: 3,
      flags: ['address_mismatch', 'velocity'],
      region: 'EU',
      legacy_score: 0.8,
    },
    answers: {
      is_fraud: noul(0.9),
      action: choice('hold', 0.05, 0.15, 0.8),
      severity: score(2.6),
      tag_address: noul(0.9),
      tag_velocity: noul(0.8),
    },
  },
  {
    record: {
      fraud: true,
      decision: 'Hold',
      severity_level: 2,
      flags: 'velocity',
      region: 'EU',
      legacy_score: 0.4,
    },
    answers: {
      is_fraud: noul(0.7),
      action: choice('review', 0.3, 0.45, 0.25),
      severity: score(2.2),
      tag_address: noul(0.3),
      tag_velocity: noul(0.6),
    },
  },
  {
    record: {
      fraud: true,
      decision: 'review',
      severity_level: 'Medium',
      flags: 'address_mismatch | velocity',
      region: 'US',
      legacy_score: 0.6,
    },
    answers: {
      is_fraud: noul(0.4),
      action: choice('review', 0.2, 0.6, 0.2),
      severity: score(1.4),
      tag_address: noul(0.7),
      tag_velocity: noul(0.4),
    },
  },
  {
    record: {
      fraud: false,
      decision: 'approve',
      severity_level: 1,
      flags: [],
      region: 'US',
      legacy_score: 0.7,
    },
    answers: {
      is_fraud: noul(0.6),
      action: choice('approve', 0.7, 0.2, 0.1),
      severity: score(1.0),
      tag_address: noul(0.1),
      tag_velocity: noul(0.2),
    },
  },
  {
    record: {
      fraud: false,
      decision: 'approve',
      severity_level: 0,
      flags: '',
      region: 'US',
      legacy_score: 0.2,
    },
    answers: {
      is_fraud: noul(0.3),
      action: choice('approve', 0.8, 0.15, 0.05),
      severity: score(0.4),
      tag_address: noul(0.2),
      tag_velocity: noul(0.1),
    },
  },
  {
    record: {
      fraud: false,
      decision: 'approve',
      severity_level: 0,
      flags: 'address_mismatch',
      region: 'EU',
      legacy_score: 0.1,
    },
    answers: {
      is_fraud: noul(0.2),
      action: choice('review', 0.3, 0.4, 0.3),
      severity: score(0.2),
      tag_address: noul(0.8),
      tag_velocity: noul(0.3),
    },
  },
  {
    record: {
      fraud: false,
      decision: 'approve',
      severity_level: 0,
      flags: 'velocity',
      region: 'EU',
      legacy_score: 0.3,
    },
    answers: { is_fraud: noul(0.1), action: choice('approve', 0.9, 0.05, 0.05) },
  },
  {
    record: {
      fraud: false,
      decision: 'review',
      severity_level: '',
      flags: null,
      region: 'US',
      legacy_score: 0.05,
    },
    answers: {
      is_fraud: noul(0.05),
      action: choice('approve', 0.5, 0.3, 0.2),
      severity: score(0.5),
      tag_address: noul(0.5),
      tag_velocity: noul(0.5),
    },
  },
  {
    record: {
      fraud: null,
      decision: 'approve',
      severity_level: 'bogus',
      flags: 'address_mismatch',
      region: 'EU',
      legacy_score: 0.5,
    },
    answers: {
      is_fraud: noul(0.5),
      action: choice('approve', 0.6, 0.3, 0.1),
      severity: score(1.0),
      tag_address: noul(0.6),
    },
  },
];

const rows: EvalRow[] = cases.map(({ record, answers }, index) => ({
  id: `o${index + 1}`,
  record: { order_id: `o${index + 1}`, ...record },
  answers,
  latencyMs: 100 * (index + 1),
  usage: usage(1000, 100),
}));

// Failed calls carry a positive fraud label so that including them in any metric would show.
const failedRow = (number: number, extra: Partial<EvalRow> = {}): EvalRow => ({
  id: `o${number}`,
  record: {
    order_id: `o${number}`,
    fraud: true,
    decision: 'hold',
    severity_level: 3,
    flags: ['velocity'],
    region: 'EU',
    legacy_score: 0.9,
  },
  answers: null,
  ...extra,
});

const failedRows: EvalRow[] = [
  failedRow(10, { error: { code: 'timeout', message: 'Timed out.' }, latencyMs: 30_000 }),
  failedRow(11),
  failedRow(12, {
    error: { code: 'timeout', message: 'Timed out.' },
    latencyMs: 31_000,
    usage: usage(500, 0),
  }),
];

const allRows: EvalRow[] = [...rows, ...failedRows];

const prices = { inputPerMillion: 2, outputPerMillion: 8 };

const patchRecord = (list: readonly EvalRow[], id: string, patch: DatasetRecord): EvalRow[] =>
  list.map((row) => (row.id === id ? { ...row, record: { ...row.record, ...patch } } : row));

function targetOf<K extends TargetSummary['kind']>(
  summary: RunSummary,
  index: number,
  kind: K,
): Extract<TargetSummary, { kind: K }> {
  const found = summary.targets[index];
  if (found?.kind !== kind) throw new Error(`Target ${index} is not a ${kind} target.`);
  return found as Extract<TargetSummary, { kind: K }>;
}

describe('matchesPositive', () => {
  it('matches a boolean positive against booleans, 1 / 0 and the usual yes / no words', () => {
    for (const value of [true, 'true', 'TRUE', ' Yes ', 'y', 't', 1, '1', '1.0']) {
      expect(matchesPositive(value, true)).toBe(true);
    }
    for (const value of [false, 'false', 'No', 'n', 'f', 0, '0', '0.0', 2, 'fraud']) {
      expect(matchesPositive(value, true)).toBe(false);
    }
    for (const value of [false, 'False', 'no', 0, '0', '0.0']) {
      expect(matchesPositive(value, false)).toBe(true);
    }
    expect(matchesPositive('True', 'true')).toBe(true);
    expect(matchesPositive(1, 'true')).toBe(true);
  });

  it('compares strings whole, case-insensitively and trimmed', () => {
    expect(matchesPositive(' FRAUD ', 'fraud')).toBe(true);
    expect(matchesPositive('fraud', 'Fraud')).toBe(true);
    expect(matchesPositive('legit', 'fraud')).toBe(false);
    expect(matchesPositive('fraudulent', 'fraud')).toBe(false);
  });

  it('compares numeric positives numerically', () => {
    expect(matchesPositive(1, 1)).toBe(true);
    expect(matchesPositive('1.0', 1)).toBe(true);
    expect(matchesPositive(' 3 ', '3')).toBe(true);
    expect(matchesPositive(3, '3')).toBe(true);
    expect(matchesPositive(2, 1)).toBe(false);
    expect(matchesPositive(true, 1)).toBe(true);
    expect(matchesPositive(false, 0)).toBe(true);
    expect(matchesPositive('yes', 1)).toBe(true);
    expect(matchesPositive('no', 1)).toBe(false);
    expect(matchesPositive('yes', 2)).toBe(false);
  });

  it('never matches missing or blank values, and matches a list when any element does', () => {
    expect(matchesPositive(null, true)).toBe(false);
    expect(matchesPositive(undefined, 'fraud')).toBe(false);
    expect(matchesPositive('', false)).toBe(false);
    expect(matchesPositive('   ', 'fraud')).toBe(false);
    expect(matchesPositive(['a', 'Fraud'], 'fraud')).toBe(true);
    expect(matchesPositive(['a', 'b'], 'fraud')).toBe(false);
    expect(matchesPositive([], 'fraud')).toBe(false);
  });
});

describe('parseLabelList', () => {
  it('reads lists, JSON arrays and delimited text, trimming and keeping the first of repeats', () => {
    expect(parseLabelList(['a', ' b ', 'a', ''])).toEqual(['a', 'b']);
    expect(parseLabelList('a|b')).toEqual(['a', 'b']);
    expect(parseLabelList('a, b ; c | a')).toEqual(['a', 'b', 'c']);
    expect(parseLabelList('["a", "b"]')).toEqual(['a', 'b']);
    expect(parseLabelList("['a', 'b']")).toEqual(['a', 'b']);
    expect(parseLabelList('[1, 2]')).toEqual(['1', '2']);
    expect(parseLabelList([1, 2, true])).toEqual(['1', '2', 'true']);
    expect(parseLabelList(7)).toEqual(['7']);
  });

  it('gives an empty list for missing, blank and empty values', () => {
    expect(parseLabelList(null)).toEqual([]);
    expect(parseLabelList(undefined)).toEqual([]);
    expect(parseLabelList('')).toEqual([]);
    expect(parseLabelList(' | ; ')).toEqual([]);
    expect(parseLabelList('[]')).toEqual([]);
    expect(parseLabelList([])).toEqual([]);
  });
});

describe('targetPoints', () => {
  it('pairs each answered, labelled row with its noul probability, in row order', () => {
    expect(targetPoints(fraudTarget, task, allRows)).toEqual([
      { score: 0.9, positive: true },
      { score: 0.7, positive: true },
      { score: 0.4, positive: true },
      { score: 0.6, positive: false },
      { score: 0.3, positive: false },
      { score: 0.2, positive: false },
      { score: 0.1, positive: false },
      { score: 0.05, positive: false },
    ]);
  });

  it('uses the probability of the positive option for a choice question, matching names case-insensitively', () => {
    const scoresOf = (target: BinaryTarget): number[] =>
      targetPoints(target, task, allRows).map((point) => point.score);
    expect(scoresOf(holdTarget)).toEqual([0.8, 0.25, 0.2, 0.1, 0.05, 0.3, 0.05, 0.2, 0.1]);
    expect(scoresOf({ ...holdTarget, positiveOption: 'HOLD' })).toEqual(scoresOf(holdTarget));
    expect(targetPoints(holdTarget, task, allRows).map((point) => point.positive)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it('rescales a score question to 0..1 and leaves out rows that cannot be scored', () => {
    const severity: BinaryTarget = {
      kind: 'binary',
      question: 'severity',
      labelColumn: 'fraud',
      positive: true,
    };
    const points = targetPoints(severity, task, allRows);
    expect(points).toHaveLength(7);
    expect(points[0]?.score).toBeCloseTo(2.6 / 3, 12);
    expect(points[6]?.score).toBeCloseTo(0.5 / 3, 12);

    const withoutOption: BinaryTarget = {
      kind: 'binary',
      question: 'action',
      labelColumn: 'decision',
      positive: 'hold',
    };
    expect(targetPoints(withoutOption, task, allRows)).toEqual([]);
  });
});

describe('baselinePairs', () => {
  it('pairs the model score with the baseline column on the same labelled rows', () => {
    const pairs = baselinePairs(task, allRows);
    expect(pairs).toHaveLength(8);
    expect(pairs[0]).toEqual({
      model: { score: 0.9, positive: true },
      baseline: { score: 0.8, positive: true },
    });
    expect(pairs[7]).toEqual({
      model: { score: 0.05, positive: false },
      baseline: { score: 0.05, positive: false },
    });
    expect(baselinePairs(task, allRows, holdTarget)).toHaveLength(9);
  });

  it('skips rows whose baseline is not a number and gives [] without a baseline or a binary target', () => {
    expect(baselinePairs(task, patchRecord(allRows, 'o2', { legacy_score: 'n/a' }))).toHaveLength(
      7,
    );
    expect(baselinePairs({ ...task, baselineColumn: undefined }, allRows)).toEqual([]);
    expect(baselinePairs({ ...task, targets: [actionTarget] }, allRows)).toEqual([]);
  });
});

describe('summarizeRun', () => {
  const summary = summarizeRun(task, allRows, {
    minSliceCount: 4,
    reviewRates: [0.25, 0.5],
    prices,
  });

  it('counts answered and failed rows, failures by code', () => {
    expect(summary.version).toBe(1);
    expect(summary.datasetId).toBe('logistics-fraud');
    expect(summary.counts).toEqual({
      total: 12,
      answered: 9,
      failed: 3,
      errorsByCode: { timeout: 2, unknown: 1 },
    });
    expect(Object.keys(summary.counts.errorsByCode)).toEqual(['timeout', 'unknown']);
    expect(summary.targets.map((target) => [target.kind, target.label, target.n])).toEqual([
      ['binary', 'is_fraud', 8],
      ['binary', 'Hold decision', 9],
      ['multiclass', 'action', 9],
      ['ordinal', 'severity', 6],
      ['multilabel', 'flags', 7],
    ]);
  });

  it('lists, per target, the answered rows it could not use and why', () => {
    expect(summary.coverage).toEqual([
      { target: 0, code: 'label_missing', rows: 1 },
      { target: 3, code: 'label_missing', rows: 1 },
      { target: 3, code: 'label_invalid', rows: 1 },
      { target: 3, code: 'answer_missing', rows: 1 },
      { target: 4, code: 'label_missing', rows: 1 },
      { target: 4, code: 'answer_missing', rows: 1 },
    ]);
  });

  it('summarises the first binary target: ranking, threshold metrics and the best F1', () => {
    const binary = targetOf(summary, 0, 'binary');
    expect(binary).toMatchObject({
      label: 'is_fraud',
      labelColumn: 'fraud',
      n: 8,
      question: 'is_fraud',
      source: 'noul',
      positive: true,
      positiveOption: null,
      positives: 3,
      negatives: 5,
      threshold: 0.5,
    });
    expect(binary.prevalence).toBeCloseTo(0.375, 12);
    expect(binary.auc).toBeCloseTo(14 / 15, 12);
    expect(binary.averagePrecision).toBeCloseTo(2.75 / 3, 12);

    expect(binary.atThreshold).toMatchObject({ threshold: 0.5, tp: 2, fp: 1, fn: 1, tn: 4 });
    expect(binary.atThreshold?.tpr).toBeCloseTo(2 / 3, 12);
    expect(binary.atThreshold?.fpr).toBeCloseTo(0.2, 12);

    expect(binary.bestF1).toMatchObject({
      threshold: 0.4,
      metrics: { tp: 3, fp: 1, fn: 0, tn: 4 },
    });
    expect(binary.bestF1?.value).toBeCloseTo(6 / 7, 12);
  });

  it('adds review-capacity points, curves and calibration to a binary target', () => {
    const binary = targetOf(summary, 0, 'binary');
    expect(binary.atReviewRate.map((point) => point.rate)).toEqual([0.25, 0.5]);
    const [quarter, half] = binary.atReviewRate;
    expect(quarter?.recall).toBeCloseTo(2 / 3, 12);
    expect(quarter?.precision).toBeCloseTo(1, 12);
    expect(quarter?.lift).toBeCloseTo(8 / 3, 12);
    expect(half?.recall).toBeCloseTo(1, 12);
    expect(half?.precision).toBeCloseTo(0.75, 12);
    expect(half?.lift).toBeCloseTo(2, 12);

    expect(binary.roc[0]).toMatchObject({ fpr: 0, tpr: 0, threshold: null });
    expect(binary.roc.at(-1)).toMatchObject({ fpr: 1, tpr: 1 });
    expect(binary.pr[0]).toMatchObject({ recall: 0, precision: 1, threshold: null });
    expect(binary.gains[0]).toMatchObject({ reviewed: 0, found: 0 });
    expect(binary.gains.at(-1)).toMatchObject({ reviewed: 1, found: 1 });

    expect(binary.reliability.reduce((total, bin) => total + bin.count, 0)).toBe(8);
    expect(binary.ece).toBe(ece(targetPoints(fraudTarget, task, allRows)));
    expect(binary.mce).not.toBeNull();
    expect(binary.brier).toBeCloseTo(0.1203125, 12);
    const logLossSum = [0.9, 0.7, 0.4, 0.4, 0.7, 0.8, 0.9, 0.95].reduce(
      (total, probability) => total + Math.log(probability),
      0,
    );
    expect(binary.logLoss).toBeCloseTo(-logLossSum / 8, 10);
    expect(binary.atBaseRate).toBeNull();
  });

  it('scores a choice-based binary target with the probability of its positive option', () => {
    const hold = targetOf(summary, 1, 'binary');
    expect(hold).toMatchObject({
      label: 'Hold decision',
      question: 'action',
      source: 'choice',
      positive: 'hold',
      positiveOption: 'hold',
      n: 9,
      positives: 2,
      negatives: 7,
    });
    expect(hold.auc).toBeCloseTo(13 / 14, 12);
    expect(hold.averagePrecision).toBeCloseTo(5 / 6, 12);
    expect(hold.atThreshold).toMatchObject({ tp: 1, fp: 0, fn: 1, tn: 7 });
    expect(hold.bestF1).toMatchObject({ threshold: 0.25 });
    expect(hold.bestF1?.value).toBeCloseTo(0.8, 12);
  });

  it('reports a multiclass target with abstention counted as a miss', () => {
    const action = targetOf(summary, 2, 'multiclass');
    expect(action).toMatchObject({ question: 'action', abstain: 'review', n: 9 });
    const report = action.report;
    expect(report).toMatchObject({ total: 9, answered: 6, abstained: 3, correct: 5 });
    expect(report?.coverage).toBeCloseTo(6 / 9, 12);
    expect(report?.accuracy).toBeCloseTo(5 / 9, 12);
    expect(report?.accuracyAnswered).toBeCloseTo(5 / 6, 12);
    expect(report?.confusion).toMatchObject({
      labels: ['approve', 'review', 'hold'],
      matrix: [
        [4, 0, 0],
        [1, 0, 0],
        [0, 0, 1],
      ],
      abstained: [1, 1, 1],
    });
    expect(action.reliability.reduce((total, bin) => total + bin.count, 0)).toBe(6);
    expect(action.ece).toBeGreaterThanOrEqual(0);
    expect(action.ece).toBeLessThanOrEqual(1);
  });

  it('reports an ordinal target on level indexes, accepting level names as labels', () => {
    const severity = targetOf(summary, 3, 'ordinal');
    expect(severity).toMatchObject({ question: 'severity', n: 6, levels: LEVELS });
    const report = severity.report;
    expect(report?.n).toBe(6);
    expect(report?.mae).toBeCloseTo(0.3, 12);
    expect(report?.bias).toBeCloseTo(-0.2 / 6, 12);
    expect(report?.rmse).toBeCloseTo(Math.sqrt(0.76 / 6), 12);
    expect(report?.exactAccuracy).toBeCloseTo(5 / 6, 12);
    expect(report?.within1Accuracy).toBeCloseTo(1, 12);
    expect(report?.spearman).toBeCloseTo(16.5 / Math.sqrt(16.5 * 17.5), 12);
    expect(report?.confusion).toEqual({
      levels: [0, 1, 2, 3],
      matrix: [
        [2, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 1, 1, 0],
        [0, 0, 0, 1],
      ],
      total: 6,
    });
  });

  it('reports a multilabel target, keeping rows with partial answers', () => {
    const flags = targetOf(summary, 4, 'multilabel');
    expect(flags).toMatchObject({
      label: 'flags',
      n: 7,
      questions: ['tag_address', 'tag_velocity'],
    });
    const report = flags.report;
    expect(report).toMatchObject({ rows: 7, threshold: 0.5, completeRows: 6 });
    expect(report?.labels.map((label) => label.label)).toEqual(['address_mismatch', 'velocity']);
    const [address, velocity] = report?.labels ?? [];
    expect(address).toMatchObject({ n: 7, support: 4 });
    expect(address?.auc).toBeCloseTo(1, 12);
    expect(address?.precision).toBeCloseTo(1, 12);
    expect(address?.recall).toBeCloseTo(1, 12);
    expect(velocity).toMatchObject({ n: 6, support: 3 });
    expect(velocity?.auc).toBeCloseTo(1, 12);
    expect(velocity?.precision).toBeCloseTo(1, 12);
    expect(velocity?.recall).toBeCloseTo(2 / 3, 12);
    expect(velocity?.f1).toBeCloseTo(0.8, 12);
    expect(velocity?.bestF1?.threshold).toBeCloseTo(0.4, 12);
    expect(velocity?.bestF1?.f1).toBeCloseTo(1, 12);
    expect(report?.macroF1).toBeCloseTo(0.9, 12);
    expect(report?.subsetAccuracy).toBeCloseTo(5 / 6, 12);
    expect(report?.hammingLoss).toBeCloseTo(1 / 12, 12);
  });

  it('slices the first binary target by each slice column and compares the slices', () => {
    expect(summary.slices).toHaveLength(1);
    const region = summary.slices[0];
    expect(region).toMatchObject({ column: 'region', threshold: 0.5, omittedSlices: 0 });
    expect(region?.slices.map((slice) => slice.slice)).toEqual(['EU', 'US']);
    const [eu, us] = region?.slices ?? [];
    expect(eu).toMatchObject({
      n: 4,
      positives: 2,
      small: false,
      flaggedRate: 0.5,
      tpr: 1,
      fpr: 0,
      precision: 1,
    });
    expect(us).toMatchObject({
      n: 4,
      positives: 1,
      small: false,
      flaggedRate: 0.25,
      tpr: 0,
      precision: 0,
    });
    expect(us?.fpr).toBeCloseTo(1 / 3, 12);
    expect(region?.disparity).toMatchObject({
      compared: 2,
      ignoredSmall: [],
      fprRatio: null,
      worstFprSlice: 'US',
      worstTprSlice: 'US',
    });
    expect(region?.disparity.fprGap).toBeCloseTo(1 / 3, 12);
    expect(region?.disparity.tprGap).toBeCloseTo(1, 12);
  });

  it('marks slices below the default minimum count as small and leaves them out of the disparity', () => {
    const region = summarizeRun(task, allRows).slices[0];
    expect(region?.slices.every((slice) => slice.small)).toBe(true);
    expect(region?.disparity).toMatchObject({
      compared: 0,
      ignoredSmall: ['EU', 'US'],
      fprGap: null,
      tprGap: null,
      worstFprSlice: null,
      worstTprSlice: null,
    });
  });

  it('gives a blank or missing slice value its own slice, largest slices first', () => {
    const result = summarizeRun(task, patchRecord(allRows, 'o1', { region: null }), {
      minSliceCount: 4,
    });
    expect(result.slices[0]?.slices.map((slice) => [slice.slice, slice.n])).toEqual([
      ['US', 4],
      ['EU', 3],
      ['(missing)', 1],
    ]);
  });

  it('compares the model with the baseline column on the rows both can score', () => {
    const baseline = summary.baseline;
    expect(baseline).toMatchObject({ column: 'legacy_score', n: 8 });
    expect(baseline?.model.auc).toBeCloseTo(14 / 15, 12);
    expect(baseline?.model.averagePrecision).toBeCloseTo(2.75 / 3, 12);
    expect(baseline?.baseline.auc).toBeCloseTo(13 / 15, 12);
    expect(baseline?.baseline.averagePrecision).toBeCloseTo((1 + 2 / 3 + 3 / 4) / 3, 12);
    expect(baseline?.spearman).toBeCloseTo(1 - 72 / 504, 12);
    expect(baseline?.pearson).toBeCloseTo(0.4928125 / Math.sqrt(0.6421875 * 0.5521875), 12);
    const pairs = baselinePairs(task, allRows);
    expect(baseline?.pearson).toBe(
      pearson(
        pairs.map((pair) => pair.model.score),
        pairs.map((pair) => pair.baseline.score),
      ),
    );

    const [quarter, half] = baseline?.baseline.atReviewRate ?? [];
    expect(quarter?.recall).toBeCloseTo(1 / 3, 12);
    expect(quarter?.precision).toBeCloseTo(0.5, 12);
    expect(half?.recall).toBeCloseTo(1, 12);
    expect(half?.precision).toBeCloseTo(0.75, 12);
  });

  it('reports rows the baseline could not score', () => {
    const partial = summarizeRun(task, patchRecord(allRows, 'o3', { legacy_score: null }));
    expect(partial.baseline?.n).toBe(7);
    expect(partial.coverage).toContainEqual({ target: 0, code: 'baseline_missing', rows: 1 });

    const none = summarizeRun(
      task,
      allRows.map((row) => ({ ...row, record: { ...row.record, legacy_score: null } })),
    );
    expect(none.baseline).toBeNull();
    expect(none.coverage).toContainEqual({ target: 0, code: 'baseline_missing', rows: 8 });

    expect(summarizeRun({ ...task, baselineColumn: undefined }, allRows).baseline).toBeNull();
  });

  it('measures latency over answered rows only, so timeouts do not skew it', () => {
    expect(summary.latency).toMatchObject({ count: 9, min: 100, max: 900 });
    expect(summary.latency?.mean).toBeCloseTo(500, 9);
    expect(summary.latency?.p50).toBeCloseTo(500, 9);
    expect(summary.latency?.p90).toBeCloseTo(820, 9);
    expect(summary.latency?.p95).toBeCloseTo(860, 9);
    expect(summary.latency?.p99).toBeCloseTo(892, 9);
  });

  it('totals tokens over every call that reported usage and prices them when asked', () => {
    expect(summary.tokens).toEqual({
      rows: 10,
      input: 9500,
      output: 900,
      total: 10400,
      meanInputPerRow: 950,
      meanOutputPerRow: 90,
    });
    expect(summary.cost).toMatchObject({ prices, rows: 10 });
    expect(summary.cost?.total).toBeCloseTo(0.0262, 12);
    expect(summary.cost?.perRow).toBeCloseTo(0.00262, 12);

    expect(summarizeRun(task, allRows).cost).toBeNull();
    const unmetered = allRows.map((row) => ({ ...row, usage: null }));
    expect(summarizeRun(task, unmetered, { prices }).cost).toBeNull();
  });

  it('applies the options to every target and slice', () => {
    const tuned = summarizeRun(task, allRows, {
      threshold: 0.25,
      curvePoints: 3,
      reliabilityBins: 2,
      reviewRates: [0.5, 0.25, 0, 2, Number.NaN, 0.25],
      maxSlicesPerColumn: 1,
      minSliceCount: 4,
    });
    const binary = targetOf(tuned, 0, 'binary');
    expect(binary.threshold).toBe(0.25);
    expect(binary.atThreshold).toMatchObject({ tp: 3, fp: 2, fn: 0, tn: 3 });
    expect(binary.roc.length).toBeLessThanOrEqual(3);
    expect(binary.pr.length).toBeLessThanOrEqual(3);
    expect(binary.gains.length).toBeLessThanOrEqual(3);
    expect(binary.reliability.length).toBeLessThanOrEqual(2);
    expect(binary.atReviewRate.map((point) => point.rate)).toEqual([0.25, 0.5]);
    expect(targetOf(tuned, 4, 'multilabel').report?.threshold).toBe(0.25);

    const region = tuned.slices[0];
    expect(region?.threshold).toBe(0.25);
    expect(region?.slices).toHaveLength(1);
    expect(region?.omittedSlices).toBe(1);
    expect(region?.disparity.compared).toBe(2);

    expect(targetOf(summary, 0, 'binary').roc.length).toBeGreaterThan(3);
  });

  it('can bin reliability by quantile and falls back to the defaults for unusable options', () => {
    const quantile = summarizeRun(task, allRows, {
      reliabilityBins: 2,
      reliabilityStrategy: 'quantile',
    });
    expect(targetOf(quantile, 0, 'binary').reliability.map((bin) => bin.count)).toEqual([4, 4]);

    const fallback = summarizeRun(task, allRows, {
      threshold: Number.NaN,
      curvePoints: 0,
      maxSlicesPerColumn: Number.NaN,
    });
    expect(targetOf(fallback, 0, 'binary').threshold).toBe(0.5);
    expect(fallback.slices[0]?.threshold).toBe(0.5);
    expect(targetOf(fallback, 0, 'binary').roc.length).toBeGreaterThan(2);
    expect(fallback.slices[0]?.slices).toHaveLength(2);
  });

  it('re-weights a binary target to a production base rate when asked', () => {
    const weighted = targetOf(summarizeRun(task, allRows, { baseRate: 0.01 }), 0, 'binary');
    const atBase = weighted.atBaseRate;
    expect(atBase?.baseRate).toBe(0.01);
    const tpr = 2 / 3;
    expect(atBase?.atThreshold?.precision).toBeCloseTo(
      (tpr * 0.01) / (tpr * 0.01 + 0.2 * 0.99),
      10,
    );
    expect(atBase?.atThreshold?.tpr).toBeCloseTo(2 / 3, 10);
    expect(atBase?.atThreshold?.fpr).toBeCloseTo(0.2, 10);
    expect(atBase?.averagePrecision).toBeCloseTo((2 + 0.08 / 1.664) / 3, 10);
    expect(atBase?.pr[0]).toMatchObject({ recall: 0, precision: 1 });
    expect(weighted.averagePrecision).toBeCloseTo(2.75 / 3, 12);

    for (const baseRate of [0, 1, -0.5, Number.NaN]) {
      expect(
        targetOf(summarizeRun(task, allRows, { baseRate }), 0, 'binary').atBaseRate,
      ).toBeNull();
    }
  });

  it('counts a row with no answer for a target as answered but unusable', () => {
    const empty: EvalRow = { id: 'o13', record: { order_id: 'o13', fraud: true }, answers: {} };
    const result = summarizeRun(task, [...rows, empty]);
    expect(result.counts).toMatchObject({ total: 10, answered: 10, failed: 0 });
    expect(result.coverage).toContainEqual({ target: 0, code: 'label_missing', rows: 1 });
    expect(result.coverage).toContainEqual({ target: 0, code: 'answer_missing', rows: 1 });
    expect(targetOf(result, 0, 'binary').n).toBe(8);
    expect(result.latency?.count).toBe(9);
  });

  it('never lets a non-finite answer leak into the metrics', () => {
    const bad: EvalRow = {
      id: 'o14',
      record: { order_id: 'o14', fraud: true, legacy_score: 0.5 },
      answers: { is_fraud: noul(Number.NaN) },
      latencyMs: Number.NaN,
      usage: usage(Number.NaN, 10),
    };
    const result = summarizeRun(task, [...rows, bad]);
    expect(result.coverage).toContainEqual({ target: 0, code: 'score_unavailable', rows: 1 });
    expect(targetOf(result, 0, 'binary').n).toBe(8);
    expect(result.tokens.rows).toBe(9);
    expect(JSON.parse(JSON.stringify(result))).toStrictEqual(result);
  });

  it('reports every row as unscorable for a choice target without a positive option', () => {
    const unscorable: EvalTask = {
      ...task,
      targets: [{ kind: 'binary', question: 'action', labelColumn: 'decision', positive: 'hold' }],
    };
    const result = summarizeRun(unscorable, rows);
    expect(result.coverage).toEqual([{ target: 0, code: 'score_unavailable', rows: 9 }]);
    expect(targetOf(result, 0, 'binary')).toMatchObject({
      n: 0,
      prevalence: null,
      auc: null,
      bestF1: null,
    });
    expect(result.baseline).toBeNull();
  });

  it('leaves calibration out for a binary target on a score question', () => {
    const severityTask: EvalTask = {
      ...task,
      targets: [{ kind: 'binary', question: 'severity', labelColumn: 'fraud', positive: true }],
    };
    const target = targetOf(summarizeRun(severityTask, allRows), 0, 'binary');
    expect(target).toMatchObject({
      source: 'score',
      n: 7,
      positives: 3,
      reliability: [],
      ece: null,
      mce: null,
      brier: null,
      logLoss: null,
    });
    expect(target.auc).toBeCloseTo(1, 12);
  });

  it('returns nulls and empty curves when only one class is present', () => {
    const negatives = allRows.filter((row) => row.record.fraud === false);
    const result = summarizeRun(task, negatives);
    expect(targetOf(result, 0, 'binary')).toMatchObject({
      n: 5,
      positives: 0,
      negatives: 5,
      prevalence: 0,
      auc: null,
      averagePrecision: null,
      bestF1: null,
      roc: [],
      pr: [],
      gains: [],
    });
    expect(result.baseline).toMatchObject({ n: 5 });
    expect(result.baseline?.model.auc).toBeNull();
    expect(result.baseline?.baseline.auc).toBeNull();
    expect(JSON.parse(JSON.stringify(result))).toStrictEqual(result);
  });

  it('skips slices and the baseline when the task has no binary target', () => {
    const result = summarizeRun({ ...task, targets: [actionTarget] }, allRows);
    expect(result.targets).toHaveLength(1);
    expect(result.slices).toEqual([]);
    expect(result.baseline).toBeNull();
  });

  it('summarises a run in which every call failed', () => {
    const result = summarizeRun(task, failedRows, { prices });
    expect(result.counts).toEqual({
      total: 3,
      answered: 0,
      failed: 3,
      errorsByCode: { timeout: 2, unknown: 1 },
    });
    expect(result.targets.every((target) => target.n === 0)).toBe(true);
    expect(result.coverage).toEqual([]);
    expect(result.latency).toBeNull();
    expect(result.tokens).toEqual({
      rows: 1,
      input: 500,
      output: 0,
      total: 500,
      meanInputPerRow: 500,
      meanOutputPerRow: 0,
    });
    expect(result.cost?.rows).toBe(1);
    expect(result.cost?.total).toBeCloseTo(0.001, 12);
  });

  it('summarises an empty run without throwing', () => {
    const result = summarizeRun(task, [], { prices });
    expect(result.counts).toEqual({ total: 0, answered: 0, failed: 0, errorsByCode: {} });
    expect(result.latency).toBeNull();
    expect(result.tokens).toEqual({
      rows: 0,
      input: 0,
      output: 0,
      total: 0,
      meanInputPerRow: null,
      meanOutputPerRow: null,
    });
    expect(result.cost).toBeNull();
    expect(result.baseline).toBeNull();
    expect(result.coverage).toEqual([]);
    expect(targetOf(result, 0, 'binary')).toMatchObject({
      n: 0,
      prevalence: null,
      auc: null,
      averagePrecision: null,
      atThreshold: null,
      bestF1: null,
      roc: [],
      pr: [],
      gains: [],
      atReviewRate: [],
      reliability: [],
      ece: null,
      brier: null,
      logLoss: null,
    });
    expect(targetOf(result, 2, 'multiclass')).toMatchObject({ n: 0, report: null, ece: null });
    expect(targetOf(result, 3, 'ordinal').report).toBeNull();
    expect(targetOf(result, 4, 'multilabel').report).toBeNull();
    expect(JSON.parse(JSON.stringify(result))).toStrictEqual(result);
  });

  it('does not mutate its inputs and is deterministic', () => {
    const before = JSON.stringify({ task, allRows });
    const options = { baseRate: 0.01, prices, minSliceCount: 4 };
    const first = summarizeRun(task, allRows, options);
    expect(JSON.stringify({ task, allRows })).toBe(before);
    expect(summarizeRun(task, allRows, options)).toStrictEqual(first);
  });

  it('survives a JSON round trip unchanged', () => {
    const everything = summarizeRun(task, allRows, { baseRate: 0.05, prices, minSliceCount: 4 });
    expect(JSON.parse(JSON.stringify(everything))).toStrictEqual(everything);
    expect(JSON.parse(JSON.stringify(summary))).toStrictEqual(summary);
  });
});

describe('summarizeRun on a larger synthetic run', () => {
  const rng = createRng('evaluate-synthetic-run');
  const regions = ['EU', 'US', 'APAC'];
  const syntheticTarget: BinaryTarget = {
    kind: 'binary',
    question: 'is_fraud',
    labelColumn: 'fraud',
    positive: true,
  };
  const syntheticTask: EvalTask = {
    datasetId: 'synthetic',
    stateMode: 'json',
    stateTemplate: '',
    stateFields: ['region'],
    questions: { is_fraud: { type: 'noul' } },
    targets: [syntheticTarget],
    sliceColumns: ['region'],
    baselineColumn: 'legacy_score',
  };
  const syntheticRows: EvalRow[] = Array.from({ length: 400 }, (_, index) => {
    const fraud = rng.chance(0.1);
    return {
      id: `s${index}`,
      record: {
        fraud,
        region: regions[rng.int(0, regions.length - 1)] ?? 'EU',
        legacy_score: clamp01(rng.normal(fraud ? 0.55 : 0.3, 0.25)),
      },
      answers: { is_fraud: noul(clamp01(rng.normal(fraud ? 0.75 : 0.2, 0.2))) },
      latencyMs: rng.int(40, 400),
      usage: usage(900, 60),
    };
  });

  it('agrees with the underlying metrics and keeps exports small', () => {
    const result = summarizeRun(syntheticTask, syntheticRows, { curvePoints: 25 });
    const binary = targetOf(result, 0, 'binary');
    const points = targetPoints(syntheticTarget, syntheticTask, syntheticRows);
    expect(binary.n).toBe(400);
    expect(binary.positives + binary.negatives).toBe(400);
    expect(binary.positives).toBeGreaterThan(10);
    expect(binary.auc).toBe(auc(points));
    expect(binary.auc).toBeGreaterThan(0.9);
    expect(binary.roc.length).toBeLessThanOrEqual(25);
    expect(binary.pr.length).toBeLessThanOrEqual(25);
    expect(binary.gains.length).toBeLessThanOrEqual(25);

    const sliced = result.slices[0]?.slices ?? [];
    expect(sliced.reduce((total, slice) => total + slice.n, 0)).toBe(400);
    expect(sliced.map((slice) => slice.slice).sort()).toEqual(['APAC', 'EU', 'US']);

    expect(result.baseline?.n).toBe(400);
    expect(result.baseline?.model.auc).toBe(binary.auc);
    expect(result.baseline?.spearman).toBeGreaterThan(0);
    expect(result.latency?.count).toBe(400);
    expect(result.tokens).toMatchObject({ rows: 400, input: 360_000, output: 24_000 });

    expect(summarizeRun(syntheticTask, syntheticRows, { curvePoints: 25 })).toStrictEqual(result);
    expect(JSON.parse(JSON.stringify(result))).toStrictEqual(result);
  });
});
