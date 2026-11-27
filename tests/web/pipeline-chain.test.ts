import { describe, expect, it } from 'vitest';
import type { SavedRunRow } from '@shared/index';
import {
  chainSignature,
  clampThreshold,
  defaultChain,
  defaultRule,
  describeRule,
  fraudLabel,
  joinStageRuns,
  levelTag,
  moveStage,
  nearestLevel,
  patchStageRule,
  readSignal,
  replayChain,
  screeningReadings,
  setLlmSummary,
  setStageEnabled,
  setStageSettles,
  settleDecision,
  signalWords,
  thresholdRange,
  type ChainConfig,
  type SettleRule,
} from '../../web/src/tabs/pipeline/chain';
import { presetById, type StageKind } from '../../web/src/tabs/pipeline/presets';
import {
  defaultChainConfig,
  failedReading,
  guardAnswer,
  priorityAnswer,
  reading,
  replayRow,
  routeAnswer,
} from './pipeline-fixtures';

const kindsOf = (chain: ChainConfig): StageKind[] => chain.stages.map((stage) => stage.kind);

describe('readSignal', () => {
  it('reads the probability of the chosen option from a choice answer', () => {
    expect(readSignal('route', routeAnswer(0.91), { option: 'approve' })).toBeCloseTo(0.91, 10);
    expect(readSignal('route', routeAnswer(0.91), { option: 'hold' })).toBeCloseTo(0.03, 10);
    expect(readSignal('route', routeAnswer(0.91))).toBeCloseTo(0.91, 10);
    expect(readSignal('route', routeAnswer(0.91), null)).toBeCloseTo(0.91, 10);
  });

  it('falls back to the confidence when the answer has no probability for the chosen option', () => {
    const answer = {
      type: 'choice',
      choice: 'approve',
      confidence: 0.64,
      probabilities: {},
    } as const;
    expect(readSignal('route', answer, { option: 'approve' })).toBe(0.64);
    expect(readSignal('route', answer, { option: 'hold' })).toBeNull();
    expect(readSignal('route', { ...answer, confidence: null }, { option: 'approve' })).toBeNull();
  });

  it('reads the expected level from a score answer and the probability from a noul answer', () => {
    expect(readSignal('prioritize', priorityAnswer(1.4))).toBe(1.4);
    expect(readSignal('guard', guardAnswer(0.81))).toBe(0.81);
  });

  it('reads nothing from a missing answer, one of the wrong type or a number that is not finite', () => {
    expect(readSignal('guard', null)).toBeNull();
    expect(readSignal('guard', undefined)).toBeNull();
    expect(readSignal('guard', routeAnswer(0.5))).toBeNull();
    expect(readSignal('route', guardAnswer(0.5))).toBeNull();
    expect(readSignal('prioritize', guardAnswer(0.5))).toBeNull();
    expect(readSignal('guard', guardAnswer(Number.NaN))).toBeNull();
    expect(readSignal('prioritize', priorityAnswer(Number.POSITIVE_INFINITY))).toBeNull();
  });
});

describe('priority levels', () => {
  const labels = ['Routine', 'Soon', 'High', 'Urgent'];

  it('names the level nearest to the expected level and stays inside the scale', () => {
    expect(nearestLevel(0.49, labels)).toEqual({ index: 0, label: 'Routine' });
    expect(nearestLevel(1.4, labels)).toEqual({ index: 1, label: 'Soon' });
    expect(nearestLevel(1.5, labels)).toEqual({ index: 2, label: 'High' });
    expect(nearestLevel(3.7, labels)).toEqual({ index: 3, label: 'Urgent' });
    expect(nearestLevel(-0.4, labels)).toEqual({ index: 0, label: 'Routine' });
    expect(nearestLevel(2, ['a'])).toEqual({ index: 0, label: 'a' });
  });

  it('tags only a score answer, and falls back to the answer own level names', () => {
    expect(levelTag(priorityAnswer(2.2), labels)).toEqual({ index: 2, label: 'High' });
    expect(levelTag(guardAnswer(0.4), labels)).toBeNull();
    expect(levelTag(null, labels)).toBeNull();
    expect(levelTag(priorityAnswer(1.2), [])).toEqual({ index: 1, label: 'Level 1' });
  });
});

describe('settleDecision', () => {
  const rule = (direction: SettleRule['direction'], threshold: number): SettleRule => ({
    direction,
    threshold,
    outcome: 'Released',
  });
  const verdictFor = (direction: SettleRule['direction'], signal: number): string =>
    settleDecision('guard', guardAnswer(signal), rule(direction, 0.5)).verdict;

  it('settles at the threshold for at least and at most, but not for below and above', () => {
    expect(verdictFor('atLeast', 0.5)).toBe('settled');
    expect(verdictFor('atLeast', 0.4999)).toBe('passed');
    expect(verdictFor('atMost', 0.5)).toBe('settled');
    expect(verdictFor('atMost', 0.5001)).toBe('passed');
    expect(verdictFor('below', 0.5)).toBe('passed');
    expect(verdictFor('below', 0.4999)).toBe('settled');
    expect(verdictFor('above', 0.5)).toBe('passed');
    expect(verdictFor('above', 0.5001)).toBe('settled');
  });

  it('reports the number it read and the outcome of the rule', () => {
    expect(settleDecision('guard', guardAnswer(0.2), defaultRule('guard'))).toEqual({
      verdict: 'settled',
      signal: 0.2,
      outcome: 'Released after check',
    });
    expect(settleDecision('guard', guardAnswer(0.6), defaultRule('guard'))).toEqual({
      verdict: 'passed',
      signal: 0.6,
      outcome: null,
    });
  });

  it('passes every order on when the stage has no rule, and leaves an unreadable answer unresolved', () => {
    expect(settleDecision('prioritize', priorityAnswer(0), null)).toEqual({
      verdict: 'passed',
      signal: 0,
      outcome: null,
    });
    expect(settleDecision('prioritize', null, null)).toEqual({
      verdict: 'unresolved',
      signal: null,
      outcome: null,
    });
    expect(settleDecision('guard', routeAnswer(0.9), defaultRule('guard')).verdict).toBe(
      'unresolved',
    );
  });

  it('reads the chosen option of the Route stage', () => {
    const answer = routeAnswer(0.1);
    const hold: SettleRule = {
      option: 'hold',
      direction: 'atLeast',
      threshold: 0.5,
      outcome: 'Held',
    };
    expect(settleDecision('route', answer, hold).verdict).toBe('passed');

    const lower = settleDecision('route', answer, { ...hold, threshold: 0.25 });
    expect(lower.verdict).toBe('settled');
    expect(lower.signal).toBeCloseTo(0.3, 10);

    expect(
      settleDecision('route', answer, { ...hold, option: 'approve', threshold: 0.25 }).verdict,
    ).toBe('passed');
  });
});

describe('words', () => {
  it('writes each rule out in words', () => {
    expect(describeRule('route', defaultRule('route'))).toBe(
      'Settle as Released when approve is at least 70%',
    );
    expect(describeRule('guard', defaultRule('guard'))).toBe(
      'Settle as Released after check when needs investigator is below 30%',
    );
    expect(
      describeRule('prioritize', { direction: 'atMost', threshold: 0.5, outcome: 'Routine' }),
    ).toBe('Settle as Routine when the expected level is at most 0.5');
    expect(describeRule('prioritize', null)).toBe('No settle rule. Every order is passed on.');
  });

  it('writes a reading in words', () => {
    expect(signalWords('route', 0.91)).toBe('approve 91%');
    expect(signalWords('route', 0.07, { option: 'hold' })).toBe('hold 7%');
    expect(signalWords('prioritize', 1.4)).toBe('expected level 1.4, nearest Soon');
    expect(signalWords('guard', 0.81)).toBe('needs investigator 81%');
    expect(signalWords('guard', null)).toBe('No reading');
  });

  it('lists the readings of the steps for the chat model', () => {
    const readings = screeningReadings(defaultChainConfig(), [
      { kind: 'route', signal: 0.12 },
      { kind: 'prioritize', signal: 2.2 },
      { kind: 'guard', signal: 0.81 },
    ]);
    expect(readings).toEqual([
      { name: 'route', value: 'approve 12%' },
      { name: 'priority', value: 'High' },
      { name: 'needs investigator', value: '81%' },
    ]);
    expect(screeningReadings(defaultChainConfig(), [{ kind: 'route', signal: null }])).toEqual([]);
  });
});

describe('editing the chain', () => {
  it('starts from the preset, with the summary stage on only for the preset that has it', () => {
    const plain = defaultChain(presetById('fraud-gate'));
    expect(kindsOf(plain)).toEqual(['route', 'prioritize', 'guard']);
    expect(plain.stages.every((stage) => stage.enabled)).toBe(true);
    expect(plain.stages.map((stage) => stage.rule?.outcome ?? null)).toEqual([
      'Released',
      null,
      'Released after check',
    ]);
    expect(plain.llmSummary).toBe(false);
    expect(defaultChain(presetById('fraud-gate-llm')).llmSummary).toBe(true);
  });

  it('moves a stage one place and leaves the chain alone at either end', () => {
    const chain = defaultChainConfig();
    expect(kindsOf(moveStage(chain, 'guard', -1))).toEqual(['route', 'guard', 'prioritize']);
    expect(kindsOf(moveStage(chain, 'route', 1))).toEqual(['prioritize', 'route', 'guard']);
    expect(moveStage(chain, 'route', -1)).toBe(chain);
    expect(moveStage(chain, 'guard', 1)).toBe(chain);
    expect(kindsOf(chain)).toEqual(['route', 'prioritize', 'guard']);
  });

  it('switches a stage on and off, and its settle rule on and off', () => {
    const chain = defaultChainConfig();
    expect(setStageEnabled(chain, 'prioritize', false).stages[1]?.enabled).toBe(false);
    expect(chain.stages[1]?.enabled).toBe(true);

    const settling = setStageSettles(chain, 'prioritize', true);
    expect(settling.stages[1]?.rule).toEqual({
      direction: 'atMost',
      threshold: 0.5,
      outcome: 'Routine',
    });
    expect(setStageSettles(settling, 'prioritize', false).stages[1]?.rule).toBeNull();
    expect(setStageSettles(chain, 'route', false).stages[0]?.rule).toBeNull();
    expect(setLlmSummary(chain, true).llmSummary).toBe(true);
  });

  it('edits the rule of a stage that has one and ignores a stage that has none', () => {
    const chain = defaultChainConfig();
    const edited = patchStageRule(chain, 'route', {
      option: 'hold',
      direction: 'above',
      threshold: 0.4,
    });
    expect(edited.stages[0]?.rule).toEqual({
      option: 'hold',
      direction: 'above',
      threshold: 0.4,
      outcome: 'Released',
    });
    expect(patchStageRule(chain, 'prioritize', { threshold: 1 }).stages[1]?.rule).toBeNull();
  });

  it('keeps a threshold inside what the stage can read', () => {
    expect(thresholdRange('route')).toEqual({ min: 0, max: 1, step: 0.01 });
    expect(thresholdRange('prioritize', 4).max).toBe(3);
    expect(clampThreshold('guard', 1.7)).toBe(1);
    expect(clampThreshold('guard', -2)).toBe(0);
    expect(clampThreshold('guard', Number.NaN)).toBe(0);
    expect(clampThreshold('prioritize', 9, 4)).toBe(3);
    expect(clampThreshold('route', 0.123456)).toBe(0.1235);
  });

  it('changes the signature with anything that decides what the chain asks or settles', () => {
    const chain = defaultChainConfig();
    const same = chainSignature(defaultChainConfig());
    expect(chainSignature(chain)).toBe(same);
    expect(chainSignature(setStageEnabled(chain, 'guard', false))).not.toBe(same);
    expect(chainSignature(moveStage(chain, 'guard', -1))).not.toBe(same);
    expect(chainSignature(patchStageRule(chain, 'route', { threshold: 0.8 }))).not.toBe(same);
    expect(chainSignature(setLlmSummary(chain, true))).not.toBe(same);
  });
});

describe('replayChain', () => {
  const fullAnswers = (route: number, prioritize: number, guard: number) => ({
    route: reading(routeAnswer(route), { ms: 100 }),
    prioritize: reading(priorityAnswer(prioritize), { ms: 110 }),
    guard: reading(guardAnswer(guard), { ms: 120 }),
  });

  it('stops an order at the first stage that settles it and does not count the later calls', () => {
    const [outcome] = replayChain(defaultChainConfig(), [
      replayRow('o1', { ...fullAnswers(0.9, 2, 0.9), fraud: false }),
    ]);
    expect(outcome?.status).toBe('settled');
    expect(outcome?.settledAt).toBe('route');
    expect(outcome?.outcome).toBe('Released');
    expect(outcome?.steps.map((step) => step.kind)).toEqual(['route']);
    expect(outcome?.tag).toBeNull();
    expect(outcome?.chainMs).toBe(100);
  });

  it('sends an order that no stage settles to the investigator queue with its priority tag', () => {
    const [outcome] = replayChain(defaultChainConfig(), [
      replayRow('o2', fullAnswers(0.2, 2.2, 0.8)),
    ]);
    expect(outcome?.status).toBe('queue');
    expect(outcome?.outcome).toBe('Investigator queue');
    expect(outcome?.settledAt).toBeNull();
    expect(outcome?.steps.map((step) => step.verdict)).toEqual(['passed', 'passed', 'passed']);
    expect(outcome?.tag).toEqual({ index: 2, label: 'High' });
    expect(outcome?.chainMs).toBe(330);
  });

  it('settles at a later stage when the earlier ones pass the order on', () => {
    const [outcome] = replayChain(defaultChainConfig(), [
      replayRow('o3', fullAnswers(0.2, 0.4, 0.1)),
    ]);
    expect(outcome?.status).toBe('settled');
    expect(outcome?.settledAt).toBe('guard');
    expect(outcome?.outcome).toBe('Released after check');
    expect(outcome?.tag).toEqual({ index: 0, label: 'Routine' });
    expect(outcome?.steps.map((step) => step.signal)).toEqual([0.2, 0.4, 0.1]);
  });

  it('skips a stage that is switched off, with no call and no tag', () => {
    const chain = setStageEnabled(defaultChainConfig(), 'prioritize', false);
    const [outcome] = replayChain(chain, [replayRow('o4', fullAnswers(0.2, 3, 0.8))]);
    expect(outcome?.steps.map((step) => step.kind)).toEqual(['route', 'guard']);
    expect(outcome?.tag).toBeNull();
    expect(outcome?.status).toBe('queue');
    expect(outcome?.chainMs).toBe(220);
  });

  it('asks the stages in the order of the chain', () => {
    const chain = moveStage(moveStage(defaultChainConfig(), 'guard', -1), 'guard', -1);
    expect(kindsOf(chain)).toEqual(['guard', 'route', 'prioritize']);
    const outcomes = replayChain(chain, [
      replayRow('a', fullAnswers(0.2, 2, 0.1)),
      replayRow('b', fullAnswers(0.9, 2, 0.8)),
    ]);
    expect(outcomes[0]?.steps.map((step) => step.kind)).toEqual(['guard']);
    expect(outcomes[0]?.outcome).toBe('Released after check');
    expect(outcomes[1]?.steps.map((step) => step.kind)).toEqual(['guard', 'route']);
    expect(outcomes[1]?.settledAt).toBe('route');
  });

  it('never settles at a stage without a rule', () => {
    const chain = setStageSettles(defaultChainConfig(), 'route', false);
    const [outcome] = replayChain(chain, [replayRow('o5', fullAnswers(0.99, 1, 0.9))]);
    expect(outcome?.steps.map((step) => step.kind)).toEqual(['route', 'prioritize', 'guard']);
    expect(outcome?.status).toBe('queue');
  });

  it('settles on the Prioritize stage once the person gives it a rule', () => {
    const chain = patchStageRule(
      setStageSettles(defaultChainConfig(), 'prioritize', true),
      'prioritize',
      { threshold: 0.5 },
    );
    const [low, high] = replayChain(chain, [
      replayRow('low', fullAnswers(0.2, 0.5, 0.9)),
      replayRow('high', fullAnswers(0.2, 0.51, 0.9)),
    ]);
    expect(low?.settledAt).toBe('prioritize');
    expect(low?.outcome).toBe('Routine');
    expect(low?.tag).toEqual({ index: 1, label: 'Soon' });
    expect(high?.status).toBe('queue');
  });

  it('sends every order to the queue when no stage is on', () => {
    const chain = defaultChainConfig();
    const none: ChainConfig = {
      ...chain,
      stages: chain.stages.map((stage) => ({ ...stage, enabled: false })),
    };
    const [outcome] = replayChain(none, [replayRow('o6', fullAnswers(0.9, 0, 0.1))]);
    expect(outcome?.status).toBe('queue');
    expect(outcome?.steps).toEqual([]);
    expect(outcome?.chainMs).toBeNull();
  });

  it('leaves an order unresolved when a stage it needed has an error, and does not count it as passed or settled', () => {
    const [outcome] = replayChain(defaultChainConfig(), [
      replayRow('o7', { route: failedReading('timeout'), prioritize: reading(priorityAnswer(1)) }),
    ]);
    expect(outcome?.status).toBe('unresolved');
    expect(outcome?.unresolvedAt).toBe('route');
    expect(outcome?.outcome).toBeNull();
    expect(outcome?.steps).toHaveLength(1);
    expect(outcome?.steps[0]).toMatchObject({
      verdict: 'unresolved',
      reason: 'error',
      error: { code: 'timeout' },
    });
    expect(outcome?.chainMs).toBeNull();
  });

  it('leaves an order unresolved at a Prioritize stage that has no answer, even though that stage never settles', () => {
    const [outcome] = replayChain(defaultChainConfig(), [
      replayRow('o8', { route: reading(routeAnswer(0.1)), guard: reading(guardAnswer(0.9)) }),
    ]);
    expect(outcome?.status).toBe('unresolved');
    expect(outcome?.unresolvedAt).toBe('prioritize');
    expect(outcome?.steps.map((step) => step.reason)).toEqual([undefined, 'missing']);
  });

  it('does not need an answer from a stage that comes after the one that settled the order', () => {
    const [outcome] = replayChain(defaultChainConfig(), [
      replayRow('o9', { route: reading(routeAnswer(0.95)), prioritize: failedReading('http_500') }),
    ]);
    expect(outcome?.status).toBe('settled');
  });

  it('calls an answer of the wrong type unreadable', () => {
    const [outcome] = replayChain(defaultChainConfig(), [
      replayRow('o10', { route: reading(routeAnswer(0.1)), prioritize: reading(guardAnswer(0.1)) }),
    ]);
    expect(outcome?.status).toBe('unresolved');
    expect(outcome?.steps[1]).toMatchObject({ verdict: 'unresolved', reason: 'unreadable' });
  });

  it('carries the fraud label of the order', () => {
    const rows = [
      replayRow('t', { route: reading(routeAnswer(0.9)), fraud: true }),
      replayRow('f', { route: reading(routeAnswer(0.9)), fraud: false }),
      replayRow('n', { route: reading(routeAnswer(0.9)) }),
    ];
    expect(replayChain(defaultChainConfig(), rows).map((outcome) => outcome.fraud)).toEqual([
      true,
      false,
      null,
    ]);
    expect(fraudLabel({ is_fraud: 'true' })).toBe(true);
    expect(fraudLabel({ is_fraud: 'no' })).toBe(false);
    expect(fraudLabel({ is_fraud: 'maybe' })).toBeNull();
    expect(fraudLabel({})).toBeNull();
  });
});

describe('joinStageRuns', () => {
  const row = (
    id: string,
    answers: SavedRunRow['answers'],
    extra: Partial<SavedRunRow> = {},
  ): SavedRunRow => ({
    id,
    record: { order_id: id },
    answers,
    ...extra,
  });

  it('joins the saved runs of the stages by order id, in the order of the first run', () => {
    const joined = joinStageRuns([
      {
        stage: 'route',
        run: {
          rows: [
            row('a', { route: routeAnswer(0.5) }, { latencyMs: 90 }),
            row('b', { route: routeAnswer(0.6) }),
          ],
        },
      },
      {
        stage: 'guard',
        run: {
          rows: [
            row('b', { needs_investigator: guardAnswer(0.2) }),
            row('c', { needs_investigator: guardAnswer(0.3) }),
          ],
        },
      },
    ]);
    expect(joined.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
    expect(Object.keys(joined[0]?.stages ?? {})).toEqual(['route']);
    expect(Object.keys(joined[1]?.stages ?? {})).toEqual(['route', 'guard']);
    expect(joined[0]?.stages.route?.latencyMs).toBe(90);
    expect(joined[1]?.stages.guard?.answer).toEqual(guardAnswer(0.2));
    expect(joined[2]?.stages.route).toBeUndefined();
  });

  it('keeps the error of a row that failed, and reads only the question of the stage', () => {
    const joined = joinStageRuns([
      {
        stage: 'guard',
        run: { rows: [row('a', null, { error: { code: 'rate_limited', message: 'Slow down.' } })] },
      },
      { stage: 'route', run: { rows: [row('a', { needs_investigator: guardAnswer(0.4) })] } },
    ]);
    expect(joined[0]?.stages.guard).toMatchObject({
      answer: null,
      error: { code: 'rate_limited' },
    });
    expect(joined[0]?.stages.route?.answer).toBeNull();
  });
});
