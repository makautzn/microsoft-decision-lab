import { describe, expect, it } from 'vitest';
import { summarizeProblems } from '../../web/src/questions/labels';

const counts = (errors: number, warnings: number, infos = 0) => ({ errors, warnings, infos });

describe('summarizeProblems', () => {
  it('says nothing when there is nothing wrong', () => {
    expect(summarizeProblems(counts(0, 0))).toBe('');
  });

  it('counts errors and warnings, singular and plural', () => {
    expect(summarizeProblems(counts(1, 0))).toBe('1 error');
    expect(summarizeProblems(counts(2, 0))).toBe('2 errors');
    expect(summarizeProblems(counts(0, 1))).toBe('1 warning');
    expect(summarizeProblems(counts(0, 3))).toBe('3 warnings');
  });

  it('lists errors before warnings', () => {
    expect(summarizeProblems(counts(1, 2))).toBe('1 error, 2 warnings');
  });

  it('leaves suggestions out, because they are not problems', () => {
    expect(summarizeProblems(counts(0, 0, 4))).toBe('');
    expect(summarizeProblems(counts(2, 0, 4))).toBe('2 errors');
  });
});
