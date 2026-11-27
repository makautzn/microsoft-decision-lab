import { describe, expect, it } from 'vitest';
import {
  parseSavedRun,
  runFileName,
  serializeSavedRun,
  summarizeRun,
  type EvalRow,
} from '../../shared/index';
import { makeSavedRun } from '../helpers/savedRun';

describe('saved run file', () => {
  it('round-trips a run, including a failed row', () => {
    const run = makeSavedRun({ notes: 'Second wording' });
    const result = parseSavedRun(serializeSavedRun(run));
    expect(result).toEqual({ ok: true, run });
  });

  it('says what is wrong with text that is not a run', () => {
    expect(parseSavedRun('{nope')).toEqual({ ok: false, message: 'That file is not valid JSON.' });
    const other = parseSavedRun('{"kind":"something-else"}');
    expect(other.ok).toBe(false);
    expect(!other.ok && other.message).toMatch(/not a Decision Lab run/);
  });

  it('refuses a version it cannot read', () => {
    const result = parseSavedRun(JSON.stringify({ ...makeSavedRun(), version: 2 }));
    expect(!result.ok && result.message).toMatch(/version 2/);
  });

  it('points at the damaged part of the file', () => {
    const run = makeSavedRun();
    const damaged = JSON.parse(serializeSavedRun(run)) as {
      rows: { answers: { fraud: { probability: number } } }[];
    };
    const first = damaged.rows[0];
    if (!first) throw new Error('fixture has no rows');
    first.answers.fraud.probability = 2;
    const result = parseSavedRun(JSON.stringify(damaged));
    expect(!result.ok && result.message).toMatch(/rows\[0\]\.answers\.fraud/);
  });

  it('rejects fields it does not know, so a typo is not silently dropped', () => {
    const result = parseSavedRun(JSON.stringify({ ...makeSavedRun(), apiKey: 'x' }));
    expect(result.ok).toBe(false);
  });

  it('hands its rows straight to summarizeRun, and the summary survives a save', () => {
    const run = makeSavedRun();
    const rows: EvalRow[] = run.rows;
    const summary = summarizeRun(run.task, rows);
    expect(summary.counts).toEqual({
      total: 2,
      answered: 1,
      failed: 1,
      errorsByCode: { timeout: 1 },
    });
    const reread = parseSavedRun(serializeSavedRun(run));
    expect(reread.ok && summarizeRun(reread.run.task, reread.run.rows)).toEqual(summary);
  });

  it('names the file by dataset and time', () => {
    expect(runFileName(makeSavedRun())).toBe(
      'decision-lab-run-logistics-orders-at-booking-20260115-091500.json',
    );
  });
});
