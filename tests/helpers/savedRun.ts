import type { SavedRun } from '../../shared/index';

/** A small valid run, for tests that need one. */
export function makeSavedRun(overrides: Partial<SavedRun> = {}): SavedRun {
  return {
    kind: 'decision-lab-run',
    version: 1,
    id: 'run-1',
    label: 'Baseline',
    createdAt: '2026-01-15T09:15:00.000Z',
    mode: 'recorded',
    task: {
      datasetId: 'logistics-orders-at-booking',
      stateMode: 'template',
      stateTemplate: 'Order {{order_id}}',
      stateFields: [],
      questions: { fraud: { type: 'noul', instructions: 'Is this order fraudulent?' } },
      targets: [{ kind: 'binary', question: 'fraud', labelColumn: 'is_fraud', positive: true }],
      sliceColumns: [],
    },
    rows: [
      {
        id: 'o1',
        record: { order_id: 'o1', is_fraud: true, tags: ['a', 'b'] },
        answers: { fraud: { type: 'noul', probability: 0.8 } },
        latencyMs: 120,
        usage: { inputTokens: 100, outputTokens: 4, totalTokens: 104 },
      },
      {
        id: 'o2',
        record: { order_id: 'o2', is_fraud: false },
        answers: null,
        error: { code: 'timeout', message: 'The request timed out.' },
        latencyMs: null,
        usage: null,
      },
    ],
    config: { concurrency: 4, requestsPerMinute: null, sampleSize: null, seed: null, wallMs: 1500 },
    ...overrides,
  };
}
