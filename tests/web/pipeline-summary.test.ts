import { describe, expect, it } from 'vitest';
import { LlmRequestSchema } from '@shared/index';
import { screeningReadings } from '../../web/src/tabs/pipeline/chain';
import {
  SUMMARY_SYSTEM_PROMPT,
  bookingTextOf,
  buildSummaryRequest,
} from '../../web/src/tabs/pipeline/summaryPrompt';
import {
  EMPTY_LLM_PRICES,
  measureSummaries,
  parseLlmPrices,
  projectSummaries,
  type SummarySample,
} from '../../web/src/tabs/pipeline/summaryProjection';
import { defaultChainConfig, f10 } from './pipeline-fixtures';

describe('buildSummaryRequest', () => {
  const readings = screeningReadings(defaultChainConfig(), [
    { kind: 'route', signal: 0.12 },
    { kind: 'prioritize', signal: 2.2 },
    { kind: 'guard', signal: 0.81 },
  ]);
  const request = buildSummaryRequest({
    bookingText: bookingTextOf(f10.request.state),
    readings,
    orderId: 'ORD-000164',
  });

  it('is a request the lab accepts, with a short answer and no format or temperature', () => {
    expect(LlmRequestSchema.safeParse(request).success).toBe(true);
    expect(request.maxOutputTokens).toBe(400);
    expect(request.temperature).toBeUndefined();
    expect(request.format).toBeUndefined();
    expect(request.meta?.label).toBe('Investigator summary for ORD-000164');
  });

  it('tells the model to write from the booking text only and to leave the verdict to the investigator', () => {
    expect(request.messages.map((message) => message.role)).toEqual(['system', 'user']);
    const system = request.messages[0]?.content ?? '';
    expect(system).toBe(SUMMARY_SYSTEM_PROMPT);
    expect(system).toMatch(/short case summary/);
    expect(system).toMatch(/freight fraud investigator/);
    expect(system).toMatch(/booking text only/);
    expect(system).toMatch(/Add no facts/);
    expect(system).toMatch(/Do not say whether the order is fraud/);
    expect(system).toMatch(/at most five short bullets/);
    expect(system).toMatch(/check first/);
    expect(system).toMatch(/too thin/);
  });

  it('gives the booking text and the readings of the screening steps', () => {
    const user = request.messages[1]?.content ?? '';
    expect(user).toContain(bookingTextOf(f10.request.state).trim());
    expect(user).toContain('- route: approve 12%');
    expect(user).toContain('- priority: High');
    expect(user).toContain('- needs investigator: 81%');
  });

  it('says so when there are no readings or no text, and trims a very long text', () => {
    const bare = buildSummaryRequest({ bookingText: '   ', readings: [] });
    expect(bare.messages[1]?.content).toContain('(empty)');
    expect(bare.messages[1]?.content).toContain('none.');
    expect(bare.meta?.label).toBe('Investigator summary');

    const long = buildSummaryRequest({ bookingText: 'x'.repeat(30_000), readings: [] });
    expect(LlmRequestSchema.safeParse(long).success).toBe(true);
    expect(long.messages[1]?.content).toContain('[cut here]');
  });

  it('reads the booking text from a state that is not text', () => {
    expect(bookingTextOf('Order ORD-1')).toBe('Order ORD-1');
    expect(bookingTextOf({ order: 'ORD-1' })).toContain('"order": "ORD-1"');
  });
});

describe('summary projection', () => {
  const samples: SummarySample[] = [
    { inputTokens: 300, outputTokens: 100, ms: 2000 },
    { inputTokens: 500, outputTokens: 200, ms: 4000 },
  ];

  it('measures the mean tokens and time of the summaries that ran', () => {
    expect(measureSummaries(samples)).toEqual({
      count: 2,
      meanInputTokens: 400,
      meanOutputTokens: 150,
      meanMs: 3000,
    });
    expect(measureSummaries([])).toEqual({
      count: 0,
      meanInputTokens: null,
      meanOutputTokens: null,
      meanMs: null,
    });
  });

  it('leaves out a summary that reported no usage from the token means only', () => {
    const measure = measureSummaries([
      ...samples,
      { inputTokens: null, outputTokens: null, ms: 6000 },
    ]);
    expect(measure).toEqual({
      count: 3,
      meanInputTokens: 400,
      meanOutputTokens: 150,
      meanMs: 4000,
    });
  });

  it('projects tokens and time for the orders that reach the queue against every order', () => {
    const projection = projectSummaries(
      measureSummaries(samples),
      { needed: 12, orders: 100 },
      null,
    );
    expect(projection).toMatchObject({ measuredOn: 2, needed: 12, orders: 100, share: 0.12 });
    expect(projection?.tokens).toEqual({ queueOnly: 6600, everyOrder: 55_000, saved: 48_400 });
    expect(projection?.modelMs).toEqual({ queueOnly: 36_000, everyOrder: 300_000, saved: 264_000 });
    expect(projection?.usd).toBeNull();
  });

  it('projects dollars only from the prices the person typed', () => {
    const prices = parseLlmPrices({ input: '2.5', output: '10' });
    expect(prices).toEqual({ inputPerMillion: 2.5, outputPerMillion: 10 });
    const usd = projectSummaries(
      measureSummaries(samples),
      { needed: 10, orders: 100 },
      prices,
    )?.usd;
    expect(usd?.everyOrder).toBeCloseTo((100 * 400 * 2.5 + 100 * 150 * 10) / 1e6, 10);
    expect(usd?.queueOnly).toBeCloseTo((10 * 400 * 2.5 + 10 * 150 * 10) / 1e6, 10);
    expect(usd?.saved).toBeCloseTo((usd?.everyOrder ?? 0) - (usd?.queueOnly ?? 0), 10);
  });

  it('has no built-in prices, and ignores a half-typed or unreadable price', () => {
    expect(parseLlmPrices(EMPTY_LLM_PRICES)).toBeNull();
    expect(parseLlmPrices({ input: '2.5', output: '' })).toBeNull();
    expect(parseLlmPrices({ input: 'cheap', output: '1' })).toBeNull();
    expect(parseLlmPrices({ input: '$0,05', output: '0.2' })).toEqual({
      inputPerMillion: 0.05,
      outputPerMillion: 0.2,
    });
  });

  it('gives nothing before a summary was measured, and a zero share for an empty queue', () => {
    expect(projectSummaries(measureSummaries([]), { needed: 0, orders: 10 }, null)).toBeNull();
    const none = projectSummaries(measureSummaries(samples), { needed: 0, orders: 10 }, null);
    expect(none?.share).toBe(0);
    expect(none?.tokens?.queueOnly).toBe(0);
    expect(
      projectSummaries(measureSummaries(samples), { needed: 0, orders: 0 }, null)?.share,
    ).toBeNull();
  });

  it('projects no tokens or dollars when the service reported no usage', () => {
    const measure = measureSummaries([{ inputTokens: null, outputTokens: null, ms: 1500 }]);
    const projection = projectSummaries(
      measure,
      { needed: 5, orders: 50 },
      { inputPerMillion: 1, outputPerMillion: 1 },
    );
    expect(projection?.tokens).toBeNull();
    expect(projection?.usd).toBeNull();
    expect(projection?.modelMs).toEqual({ queueOnly: 7500, everyOrder: 75_000, saved: 67_500 });
  });
});
