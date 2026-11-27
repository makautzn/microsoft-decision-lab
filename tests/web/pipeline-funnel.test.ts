import { describe, expect, it } from 'vitest';
import type { Price } from '@shared/index';
import {
  replayChain,
  summarizeFunnel,
  type ChainConfig,
  type ReplayRow,
} from '../../web/src/tabs/pipeline/chain';
import {
  defaultChainConfig,
  failedReading,
  full,
  reading,
  replayRow,
  routeAnswer,
  tenOrders,
} from './pipeline-fixtures';

const summary = (
  chain: ChainConfig = defaultChainConfig(),
  rows: ReplayRow[] = tenOrders(),
  price?: Price,
) =>
  summarizeFunnel(replayChain(chain, rows), undefined, {
    stages: chain.stages.filter((stage) => stage.enabled).map((stage) => stage.kind),
    price: price ?? null,
  });

describe('summarizeFunnel', () => {
  it('counts what each stage was asked, settled, passed on and could not resolve', () => {
    const { stages } = summary();
    expect(stages.map((stage) => stage.kind)).toEqual(['route', 'prioritize', 'guard']);
    const [route, prioritize, guard] = stages;
    expect(route).toMatchObject({ ordersIn: 10, settled: 3, passedOn: 6, unresolved: 1 });
    expect(prioritize).toMatchObject({ ordersIn: 6, settled: 0, passedOn: 5, unresolved: 1 });
    expect(guard).toMatchObject({ ordersIn: 5, settled: 1, passedOn: 4, unresolved: 0 });
  });

  it('counts the labelled fraud orders in each bucket of each stage', () => {
    const [route, prioritize, guard] = summary().stages;
    expect(route?.fraud).toEqual({ ordersIn: 4, settled: 1, passedOn: 2, unresolved: 1 });
    expect(prioritize?.fraud).toEqual({ ordersIn: 2, settled: 0, passedOn: 2, unresolved: 0 });
    expect(guard?.fraud).toEqual({ ordersIn: 2, settled: 0, passedOn: 2, unresolved: 0 });
  });

  it('totals the orders, keeping the ones that could not be followed apart', () => {
    const funnel = summary();
    expect(funnel).toMatchObject({ orders: 10, resolved: 8, unresolved: 2, settled: 4 });
    expect(funnel.queue).toMatchObject({ orders: 4, fraud: 2, share: 0.5 });
    expect(funnel.queue.untagged).toEqual({ orders: 0, fraud: 0 });
  });

  it('lists the queue by priority level, highest first', () => {
    expect(summary().queue.byTag).toEqual([
      { index: 3, label: 'Urgent', orders: 1, fraud: 1 },
      { index: 2, label: 'High', orders: 1, fraud: 1 },
      { index: 1, label: 'Soon', orders: 1, fraud: 0 },
      { index: 0, label: 'Routine', orders: 1, fraud: 0 },
    ]);
  });

  it('separates fraud caught from fraud released early, with the denominator', () => {
    const { fraud } = summary();
    expect(fraud).toMatchObject({
      labelled: 7,
      total: 3,
      caught: 2,
      releasedEarly: 1,
      unresolved: 1,
    });
    expect(fraud.releasedEarlyInterval?.low).toBeGreaterThan(0);
    expect(fraud.releasedEarlyInterval?.low).toBeLessThan(1 / 3);
    expect(fraud.releasedEarlyInterval?.high).toBeGreaterThan(1 / 3);
    expect(fraud.releasedEarlyInterval?.high).toBeLessThan(1);
  });

  it('counts the calls the chain made against asking every stage for every order', () => {
    const { calls } = summary();
    expect(calls).toEqual({ made: 18, allStages: 24, avoided: 6 });
  });

  it('measures the time of the chain from the stages each order was asked', () => {
    const { chainMs } = summary();
    expect(chainMs?.count).toBe(8);
    expect(chainMs?.min).toBe(100);
    expect(chainMs?.max).toBe(330);
    expect(chainMs?.mean).toBeCloseTo((3 * 100 + 5 * 330) / 8, 10);
    expect(chainMs?.p50).toBe(330);
  });

  it('interpolates the median and the 95th percentile of the chain time', () => {
    const rows = [100, 200, 300, 400, 500].map((ms, index) =>
      replayRow(`t${index}`, { route: reading(routeAnswer(0.9), { ms }) }),
    );
    const { chainMs } = summary(defaultChainConfig(), rows);
    expect(chainMs).toMatchObject({ count: 5, mean: 300, p50: 300, min: 100, max: 500 });
    expect(chainMs?.p95).toBeCloseTo(480, 10);
  });

  it('adds up the tokens of the calls made, and prices them only when there is a price', () => {
    const none = summary();
    expect(none.tokens).toMatchObject({ rows: 18, input: 3600, output: 54, total: 3654 });
    expect(none.costUsd).toBeNull();
    const priced = summary(defaultChainConfig(), tenOrders(), {
      inputPerMillionUsd: 1,
      outputPerMillionUsd: 2,
    });
    expect(priced.costUsd).toBeCloseTo(0.003708, 9);
  });

  it('does not ask a stage that is switched off, and says so in the calls it could have made', () => {
    const chain: ChainConfig = {
      ...defaultChainConfig(),
      stages: defaultChainConfig().stages.map((stage) =>
        stage.kind === 'prioritize' ? { ...stage, enabled: false } : stage,
      ),
    };
    const funnel = summary(chain);
    expect(funnel.stages.map((stage) => stage.kind)).toEqual(['route', 'guard']);
    expect(funnel.queue.untagged.orders).toBe(funnel.queue.orders);
    expect(funnel.queue.byTag).toEqual([]);
    expect(funnel.calls.allStages).toBe(2 * funnel.resolved);
  });

  it('counts the calls of an order that settles at the first stage as one, not as the later ones', () => {
    const rows = ['a', 'b', 'c'].map((id) => replayRow(id, full(0.95, 1, 0.9, false)));
    const funnel = summary(defaultChainConfig(), rows);
    expect(funnel.calls).toEqual({ made: 3, allStages: 9, avoided: 6 });
    expect(funnel.queue).toMatchObject({ orders: 0, share: 0 });
    expect(funnel.stages.map((stage) => stage.ordersIn)).toEqual([3, 0, 0]);
    expect(funnel.tokens.rows).toBe(3);
  });

  it('is empty without orders, and when nothing could be followed to the end', () => {
    const empty = summary(defaultChainConfig(), []);
    expect(empty).toMatchObject({
      orders: 0,
      resolved: 0,
      unresolved: 0,
      calls: { made: 0, allStages: 0, avoided: 0 },
    });
    expect(empty.queue.share).toBeNull();
    expect(empty.chainMs).toBeNull();
    expect(empty.fraud.releasedEarlyInterval).toBeNull();

    const failed = summary(defaultChainConfig(), [
      replayRow('x', { route: failedReading(), fraud: true }),
      replayRow('y', { route: failedReading() }),
    ]);
    expect(failed).toMatchObject({ orders: 2, resolved: 0, unresolved: 2 });
    expect(failed.queue).toMatchObject({ orders: 0, share: null });
    expect(failed.fraud).toMatchObject({ total: 0, caught: 0, releasedEarly: 0, unresolved: 1 });
    expect(failed.stages[0]).toMatchObject({ ordersIn: 2, unresolved: 2 });
  });

  it('reads the stages from the steps when it is not told which are on', () => {
    const funnel = summarizeFunnel(replayChain(defaultChainConfig(), tenOrders()));
    expect(funnel.stages.map((stage) => stage.kind)).toEqual(['route', 'prioritize', 'guard']);
  });

  it('sends every order to the queue with no rule that can settle', () => {
    const chain: ChainConfig = {
      ...defaultChainConfig(),
      stages: defaultChainConfig().stages.map((stage) => ({ ...stage, rule: null })),
    };
    const funnel = summary(chain);
    expect(funnel.settled).toBe(0);
    expect(funnel.queue.orders).toBe(funnel.resolved);
    expect(funnel.fraud.releasedEarly).toBe(0);
    expect(funnel.calls.avoided).toBe(0);
  });

  it('moves orders to the queue when the person raises the Route threshold', () => {
    const strict: ChainConfig = {
      ...defaultChainConfig(),
      stages: defaultChainConfig().stages.map((stage) =>
        stage.kind === 'route' && stage.rule
          ? { ...stage, rule: { ...stage.rule, threshold: 0.99 } }
          : stage,
      ),
    };
    const loose = summary();
    const tight = summary(strict);
    expect(tight.settled).toBeLessThan(loose.settled);
    expect(tight.fraud.releasedEarly).toBe(0);
    expect(tight.fraud.caught).toBe(3);
  });
});
