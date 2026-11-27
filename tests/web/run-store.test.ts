import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addRun,
  clearRuns,
  exportRun,
  getRunStore,
  importRun,
  MAX_STORED_RUNS,
  removeRun,
  resetRunStore,
  selectedRunOf,
  selectRun,
  subscribeRunStore,
} from '../../web/src/eval/runStore';
import { makeSavedRun } from '../helpers/savedRun';

const run = (id: string) => makeSavedRun({ id, label: `Run ${id}` });
const ids = () => getRunStore().runs.map((stored) => stored.id);

beforeEach(resetRunStore);

describe('run store', () => {
  it('lists the newest run first and selects it', () => {
    addRun(run('a'));
    addRun(run('b'));
    expect(ids()).toEqual(['b', 'a']);
    expect(selectedRunOf(getRunStore())?.id).toBe('b');
  });

  it('replaces a run that has the same id instead of listing it twice', () => {
    addRun(run('a'));
    addRun(run('b'));
    addRun(makeSavedRun({ id: 'a', label: 'Renamed' }));
    expect(ids()).toEqual(['a', 'b']);
    expect(getRunStore().runs[0]?.label).toBe('Renamed');
  });

  it('drops the oldest run beyond the cap', () => {
    for (let i = 0; i < MAX_STORED_RUNS + 2; i += 1) addRun(run(`r${i}`));
    expect(getRunStore().runs).toHaveLength(MAX_STORED_RUNS);
    expect(ids()).not.toContain('r0');
    expect(ids()[0]).toBe(`r${MAX_STORED_RUNS + 1}`);
  });

  it('selects the newest remaining run when the selected one is removed', () => {
    addRun(run('a'));
    addRun(run('b'));
    addRun(run('c'));
    selectRun('b');
    removeRun('b');
    expect(getRunStore().selectedId).toBe('c');
    removeRun('c');
    removeRun('a');
    expect(getRunStore()).toEqual({ runs: [], selectedId: null });
  });

  it('keeps the selection when another run is removed, and ignores unknown ids', () => {
    addRun(run('a'));
    addRun(run('b'));
    selectRun('a');
    removeRun('b');
    selectRun('missing');
    removeRun('missing');
    expect(getRunStore().selectedId).toBe('a');
  });

  it('exports a run and imports it back', () => {
    addRun(run('a'));
    const saved = exportRun('a');
    expect(saved?.fileName).toMatch(/^decision-lab-run-logistics-orders-at-booking-.*\.json$/);
    clearRuns();
    const result = importRun(saved?.text ?? '');
    expect(result.ok).toBe(true);
    expect(ids()).toEqual(['a']);
    expect(exportRun('missing')).toBeNull();
  });

  it('leaves the store alone when a file cannot be read', () => {
    addRun(run('a'));
    const before = getRunStore();
    const result = importRun('{"kind":"decision-lab-run","version":1}');
    expect(result.ok).toBe(false);
    expect(getRunStore()).toBe(before);
  });

  it('tells subscribers about changes', () => {
    const listener = vi.fn();
    const stop = subscribeRunStore(listener);
    addRun(run('a'));
    selectRun('a');
    removeRun('a');
    stop();
    addRun(run('b'));
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
