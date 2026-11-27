import { describe, expect, it } from 'vitest';
import { createRng, hashSeed } from '@shared/index';

const sequence = (seed: number | string, count = 8): number[] => {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => rng.next());
};

describe('createRng', () => {
  it('repeats the same sequence for the same seed and differs between seeds', () => {
    expect(sequence(42)).toEqual(sequence(42));
    expect(sequence(42)).not.toEqual(sequence(43));
    expect(sequence('fraud-v1')).toEqual(sequence(hashSeed('fraud-v1')));
  });

  it('draws numbers in [0, 1)', () => {
    const rng = createRng(7);
    for (let i = 0; i < 5000; i++) {
      const value = rng.next();
      expect(value >= 0 && value < 1).toBe(true);
    }
  });

  it('returns integers that include both ends of the range', () => {
    const rng = createRng(1);
    const seen = new Set(Array.from({ length: 500 }, () => rng.int(3, 6)));
    expect([...seen].sort()).toEqual([3, 4, 5, 6]);
    expect(createRng(1).int(5, 5)).toBe(5);
  });

  it('picks members and refuses an empty list', () => {
    const rng = createRng(2);
    const items = ['a', 'b', 'c'];
    for (let i = 0; i < 50; i++) expect(items).toContain(rng.pick(items));
    expect(() => rng.pick([])).toThrow();
  });

  it('shuffles into a permutation without touching the input', () => {
    const input = Array.from({ length: 20 }, (_, index) => index);
    const copy = [...input];
    const shuffled = createRng('s').shuffle(input);
    expect(input).toEqual(copy);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(copy);
    expect(shuffled).not.toEqual(copy);
    expect(createRng('s').shuffle(input)).toEqual(shuffled);
  });

  it('honours chance of 0 and 1', () => {
    const rng = createRng(3);
    for (let i = 0; i < 200; i++) {
      expect(rng.chance(0)).toBe(false);
      expect(rng.chance(1)).toBe(true);
    }
  });

  it('draws weighted items in proportion and never picks a zero weight', () => {
    const rng = createRng(4);
    const counts = new Map<string, number>();
    for (let i = 0; i < 8000; i++) {
      const drawn = rng.weighted([
        ['low', 1],
        ['high', 3],
        ['never', 0],
      ]);
      counts.set(drawn, (counts.get(drawn) ?? 0) + 1);
    }
    const ratio = (counts.get('high') ?? 0) / (counts.get('low') ?? 1);
    expect(counts.has('never')).toBe(false);
    expect(ratio).toBeGreaterThan(2.6);
    expect(ratio).toBeLessThan(3.4);
  });

  it('refuses weights that do not add up to something positive', () => {
    const rng = createRng(5);
    expect(() => rng.weighted([['a', 0]])).toThrow();
    expect(() => rng.weighted([])).toThrow();
  });

  it('draws normal values around the requested mean and spread', () => {
    const rng = createRng(6);
    const values = Array.from({ length: 20_000 }, () => rng.normal(10, 2));
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const sd = Math.sqrt(
      values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length,
    );
    expect(Math.abs(mean - 10)).toBeLessThan(0.1);
    expect(Math.abs(sd - 2)).toBeLessThan(0.1);
  });
});
