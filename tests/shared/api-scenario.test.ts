import { describe, expect, it } from 'vitest';
import {
  ConnectionInputSchema,
  DecideBodySchema,
  ModeInputSchema,
  RecordingInputSchema,
  SCENARIO_PATTERNS,
  ScenarioSchema,
  groupByPattern,
  isApiFailure,
  labError,
  type Scenario,
} from '@shared/index';

const connection = {
  endpoint: 'https://contoso.services.ai.azure.com',
  deployment: 'decision-dev',
  auth: { kind: 'entra' },
};

describe('ConnectionInputSchema', () => {
  it('accepts Entra sign-in with or without a tenant', () => {
    expect(ConnectionInputSchema.safeParse(connection).success).toBe(true);
    expect(
      ConnectionInputSchema.safeParse({
        ...connection,
        auth: { kind: 'entra', tenantId: '72f988bf-86f1-41af-91ab-2d7cd011db47' },
      }).success,
    ).toBe(true);
    expect(
      ConnectionInputSchema.safeParse({
        ...connection,
        auth: { kind: 'entra', tenantId: 'contoso.onmicrosoft.com' },
      }).success,
    ).toBe(true);
  });

  it.each(['not a tenant', 'contoso', '72f988bf-86f1-41af-91ab', '-bad.com'])(
    'rejects the tenant %s',
    (tenantId) => {
      expect(
        ConnectionInputSchema.safeParse({ ...connection, auth: { kind: 'entra', tenantId } })
          .success,
      ).toBe(false);
    },
  );

  it('accepts an API key within limits and rejects an empty or huge one', () => {
    expect(
      ConnectionInputSchema.safeParse({
        ...connection,
        auth: { kind: 'apiKey', apiKey: 'k'.repeat(32) },
      }).success,
    ).toBe(true);
    expect(
      ConnectionInputSchema.safeParse({ ...connection, auth: { kind: 'apiKey', apiKey: '' } })
        .success,
    ).toBe(false);
    expect(
      ConnectionInputSchema.safeParse({
        ...connection,
        auth: { kind: 'apiKey', apiKey: 'k'.repeat(513) },
      }).success,
    ).toBe(false);
  });

  it('does not let an API key ride along with Entra sign-in', () => {
    expect(
      ConnectionInputSchema.safeParse({ ...connection, auth: { kind: 'entra', apiKey: 'secret' } })
        .success,
    ).toBe(false);
  });

  it.each(['decision-dev', 'Decision_1.1', 'a'])('accepts the deployment name %s', (deployment) => {
    expect(ConnectionInputSchema.safeParse({ ...connection, deployment }).success).toBe(true);
  });

  it.each(['my deployment', '-lead', '../x', 'a/b', '', 'x'.repeat(129)])(
    'rejects the deployment name "%s"',
    (deployment) => {
      expect(ConnectionInputSchema.safeParse({ ...connection, deployment }).success).toBe(false);
    },
  );

  it('rejects unknown fields', () => {
    expect(ConnectionInputSchema.safeParse({ ...connection, extra: 1 }).success).toBe(false);
  });
});

describe('mode and recording inputs', () => {
  it('accept only the documented values', () => {
    expect(ModeInputSchema.safeParse({ mode: 'live' }).success).toBe(true);
    expect(ModeInputSchema.safeParse({ mode: 'recorded' }).success).toBe(true);
    expect(ModeInputSchema.safeParse({ mode: 'offline' }).success).toBe(false);
    expect(RecordingInputSchema.safeParse({ enabled: true }).success).toBe(true);
    expect(RecordingInputSchema.safeParse({ enabled: 'yes' }).success).toBe(false);
  });
});

describe('DecideBodySchema', () => {
  const body = { state: 'x', questions: { q: { type: 'noul', instructions: 'Ok?' } } };

  it('treats the labels as optional', () => {
    expect(DecideBodySchema.safeParse(body).success).toBe(true);
    expect(
      DecideBodySchema.safeParse({ ...body, meta: { scenarioId: 'f1', label: 'First run' } })
        .success,
    ).toBe(true);
  });

  it('is strict about the labels so typos are not silently dropped', () => {
    expect(DecideBodySchema.safeParse({ ...body, meta: { scenario: 'f1' } }).success).toBe(false);
    expect(DecideBodySchema.safeParse({ ...body, meta: { label: 'x'.repeat(201) } }).success).toBe(
      false,
    );
  });
});

describe('isApiFailure', () => {
  it('recognises the failure envelope only', () => {
    expect(isApiFailure({ ok: false, error: labError('network', 'Down') })).toBe(true);
    expect(isApiFailure({ ok: false })).toBe(false);
    expect(isApiFailure({ ok: true, result: {} })).toBe(false);
    expect(isApiFailure(null)).toBe(false);
  });
});

describe('ScenarioSchema', () => {
  const minimal = {
    id: 'f1-order-screening',
    title: 'Order screening',
    summary: 'Screen an order at booking.',
    track: 'fraud',
    pattern: 'guard-actions',
    request: { state: 'x', questions: { risky: { type: 'noul', instructions: 'Is it risky?' } } },
  };

  it('fills in empty lists for the optional parts', () => {
    const scenario = ScenarioSchema.parse(minimal);
    expect(scenario).toMatchObject({ tags: [], whatToNotice: [], fixtures: [] });
    expect(scenario.evaluation).toBeUndefined();
  });

  it.each([
    ['an id with capitals', { id: 'F1 Order' }],
    ['an unknown pattern', { pattern: 'automate' }],
    ['an unknown track', { track: 'sales' }],
    ['an unknown key', { surprise: 1 }],
    ['review bands of 0', { suggestedBands: { review: 0, hold: 0.9 } }],
    ['hold bands of 1', { suggestedBands: { review: 0.5, hold: 1 } }],
  ])('rejects %s', (_label, change) => {
    expect(ScenarioSchema.safeParse({ ...minimal, ...change }).success).toBe(false);
  });

  it('validates a nested evaluation task', () => {
    const evaluation = {
      datasetId: 'orders-demo',
      stateMode: 'json',
      stateFields: ['notes'],
      questions: minimal.request.questions,
      targets: [{ kind: 'binary', question: 'risky', labelColumn: 'is_fraud', positive: true }],
    };
    expect(ScenarioSchema.safeParse({ ...minimal, evaluation }).success).toBe(true);
    expect(
      ScenarioSchema.safeParse({ ...minimal, evaluation: { ...evaluation, targets: [] } }).success,
    ).toBe(false);
  });
});

describe('groupByPattern', () => {
  const make = (id: string, pattern: Scenario['pattern']): Scenario =>
    ScenarioSchema.parse({
      id,
      title: id,
      summary: id,
      track: 'warmup',
      pattern,
      request: { state: 'x', questions: { q: { type: 'noul', instructions: 'Ok?' } } },
    });

  it('keeps the documented pattern order, groups members and leaves out empty patterns', () => {
    const groups = groupByPattern([
      make('c', 'verify-output'),
      make('a', 'route-work'),
      make('b', 'route-work'),
    ]);
    expect([...groups.keys()]).toEqual(['route-work', 'verify-output']);
    expect(groups.get('route-work')?.map((scenario) => scenario.id)).toEqual(['a', 'b']);
    expect(SCENARIO_PATTERNS.indexOf('route-work')).toBeLessThan(
      SCENARIO_PATTERNS.indexOf('verify-output'),
    );
  });
});
