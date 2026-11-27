import { describe, expect, it } from 'vitest';
import type { DecideSuccess } from '@shared/index';
import { formatDateTime, formatMs, formatPercent, formatUsd, plural } from '../../web/src/format';
import {
  barPercent,
  clamp01,
  describeScorePosition,
  labelAlignment,
  percentAlong,
  scoreRowFraction,
  thresholdLabelAlignment,
} from '../../web/src/ui/viz/geometry';
import { describeResponse, toJsonText } from '../../web/src/ui/viz/resultText';

describe('geometry', () => {
  it('places a value along a scale and keeps it inside', () => {
    expect(percentAlong(0.25, 0, 1)).toBe(25);
    expect(percentAlong(2, 0, 1)).toBe(100);
    expect(percentAlong(-1, 0, 1)).toBe(0);
    expect(percentAlong(30, 20, 60)).toBe(25);
    expect(percentAlong(Number.NaN, 0, 1)).toBe(0);
    expect(percentAlong(5, 1, 1)).toBe(0);
    expect(clamp01(1.5)).toBe(1);
  });

  it('keeps labels inside the rail near its ends', () => {
    expect(labelAlignment(0)).toBe('start');
    expect(labelAlignment(12)).toBe('start');
    expect(labelAlignment(50)).toBe('center');
    expect(labelAlignment(88)).toBe('end');
    expect(labelAlignment(100)).toBe('end');
  });

  it('moves the threshold label away from a marker that sits close to it', () => {
    expect(thresholdLabelAlignment(50, null)).toBe('center');
    expect(thresholdLabelAlignment(50, 90)).toBe('center');
    expect(thresholdLabelAlignment(50, 44.5)).toBe('start');
    expect(thresholdLabelAlignment(50, 53)).toBe('end');
    // No room on that side: the usual alignment stays.
    expect(thresholdLabelAlignment(80, 76)).toBe('center');
    expect(thresholdLabelAlignment(20, 24)).toBe('center');
  });

  it('describes where a score falls among the levels', () => {
    const labels = ['Low', 'Medium', 'High'];
    expect(describeScorePosition(1.02, labels)).toBe('At Medium (1)');
    expect(describeScorePosition(1.7, labels)).toBe(
      'Between Medium (1) and High (2), closer to High',
    );
    expect(describeScorePosition(1.3, labels)).toBe(
      'Between Medium (1) and High (2), closer to Medium',
    );
    expect(describeScorePosition(0.5, [null, null])).toBe(
      'Between Level 0 and Level 1, closer to Level 1',
    );
  });

  it('clamps scores outside the levels and ignores an empty scale', () => {
    expect(describeScorePosition(9, ['a', 'b'])).toBe('At b (1)');
    expect(describeScorePosition(-3, ['a', 'b'])).toBe('At a (0)');
    expect(describeScorePosition(1, [])).toBe('');
  });

  it('puts a score between rows when it is between levels', () => {
    expect(scoreRowFraction(0, 3)).toBeCloseTo(0.5 / 3);
    expect(scoreRowFraction(1.5, 4)).toBeCloseTo(0.5);
    expect(scoreRowFraction(2, 3)).toBeCloseTo(2.5 / 3);
    expect(scoreRowFraction(9, 3)).toBe(1);
    expect(scoreRowFraction(1, 0)).toBe(0);
  });

  it('keeps tiny probabilities visible and zero empty', () => {
    expect(barPercent(0)).toBe(0);
    expect(barPercent(0.001)).toBe(0.6);
    expect(barPercent(0.5)).toBe(50);
    expect(barPercent(1.2)).toBe(100);
    expect(barPercent(Number.NaN)).toBe(0);
  });
});

describe('formatting', () => {
  it('shows probabilities without rounding extremes to certainty', () => {
    expect(formatPercent(0.873)).toBe('87.3%');
    expect(formatPercent(0)).toBe('0.0%');
    expect(formatPercent(1)).toBe('100.0%');
    expect(formatPercent(0.0001)).toBe('<0.1%');
    expect(formatPercent(0.9999)).toBe('>99.9%');
    expect(formatPercent(0.5, 0)).toBe('50%');
    expect(formatPercent(0.003, 0)).toBe('<1%');
    expect(formatPercent(null)).toBe('–');
    expect(formatPercent(Number.NaN)).toBe('–');
  });

  it('shows durations in the unit that reads best', () => {
    expect(formatMs(312.4)).toBe('312 ms');
    expect(formatMs(1500)).toBe('1.50 s');
    expect(formatMs(null)).toBe('–');
  });

  it('keeps enough precision for very small amounts of money', () => {
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(12.5)).toBe('$12.50');
    expect(formatUsd(0.042)).toBe('$0.042');
    expect(formatUsd(0.00042)).toBe('$0.00042');
    expect(formatUsd(0.00000042)).toBe('$0.00000042');
    expect(formatUsd(0.0099)).toBe('$0.0099');
    expect(formatUsd(-0.00042)).toBe('-$0.00042');
    expect(formatUsd(1e-12)).toBe('~$0');
    expect(formatUsd(null)).toBe('–');
  });

  it('formats timestamps and refuses invalid ones', () => {
    expect(formatDateTime('2026-03-12T14:03:00Z')).toMatch(/2026/);
    expect(formatDateTime('not a date')).toBe('–');
    expect(formatDateTime(undefined)).toBe('–');
  });

  it('pluralises counts', () => {
    expect(plural(1, 'run')).toBe('1 run');
    expect(plural(2, 'run')).toBe('2 runs');
    expect(plural(1200, 'row')).toBe('1,200 rows');
    expect(plural(2, 'index', 'indices')).toBe('2 indices');
  });
});

const live: DecideSuccess = {
  ok: true,
  result: {
    model: 'microsoft-decision-1.1',
    answers: {},
    usage: { inputTokens: 1200, outputTokens: 0, totalTokens: 1200 },
  },
  raw: {},
  timing: { upstreamMs: 312, totalMs: 340, attempts: 1 },
  model: { deployment: 'decision-prod', responseModel: 'Microsoft-Decision-1.1' },
  warnings: [],
  source: 'live',
};

const keep = (value: string | null): string => value ?? '';

describe('describeResponse', () => {
  it('reports a live call with its source, latency, tokens and deployment', () => {
    const [source, latency, usage, deployment] = describeResponse(live, keep);
    expect(source).toMatchObject({ term: 'Source', primary: 'Live service' });
    expect(latency).toEqual({
      term: 'Latency',
      primary: '312 ms model call',
      secondary: '340 ms in total',
    });
    expect(usage).toEqual({
      term: 'Tokens',
      primary: '1,200 in · 0 out',
      secondary: '1,200 total',
    });
    expect(deployment).toEqual({
      term: 'Deployment',
      primary: 'decision-prod',
      secondary: 'Model Microsoft-Decision-1.1',
    });
  });

  it('adds retries and queueing only when they happened', () => {
    const busy = {
      ...live,
      timing: { upstreamMs: 900, totalMs: 1400, attempts: 3, queuedMs: 250 },
    };
    expect(describeResponse(busy, keep)[1]?.secondary).toBe(
      '1.40 s in total · 3 attempts · 250 ms queued',
    );
  });

  it('labels a replay as recorded and never presents its latency as live', () => {
    const replay: DecideSuccess = {
      ...live,
      source: 'recorded',
      recordedAt: '2026-03-12T14:03:00Z',
      recordedUpstreamMs: 290,
      timing: { upstreamMs: null, totalMs: 4, attempts: 0 },
    };
    const [source, latency] = describeResponse(replay, keep);
    expect(source?.primary).toBe('Recorded replay');
    expect(source?.secondary).toMatch(/^Captured .*2026/);
    expect(latency).toEqual({
      term: 'Latency',
      primary: '290 ms when recorded',
      secondary: 'Replayed in 4 ms',
    });
    expect(describeResponse({ ...replay, recordedUpstreamMs: null }, keep)[1]?.primary).toBe(
      'Not recorded',
    );
  });

  it('copes with missing usage and response model, and redacts the deployment', () => {
    const sparse = {
      ...live,
      result: { ...live.result, usage: null },
      model: { deployment: 'secret-name', responseModel: null },
    };
    const [, , usage, deployment] = describeResponse(sparse, () => '••••');
    expect(usage).toEqual({ term: 'Tokens', primary: 'Not reported' });
    expect(deployment).toEqual({
      term: 'Deployment',
      primary: '••••',
      secondary: 'Model not reported',
    });
    expect(describeResponse(sparse, () => '')[3]?.primary).toBe('–');
  });
});

describe('toJsonText', () => {
  it('indents objects and leaves strings alone', () => {
    expect(toJsonText({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(toJsonText('already formatted')).toBe('already formatted');
    expect(toJsonText(undefined)).toBe('');
  });
});
