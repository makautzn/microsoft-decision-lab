import type { RunSummary, SavedRun } from '@shared/index';
import { formatDateTime, formatInteger, plural } from '../../format';
import { coverageSentence, failureWords, formatWallTime, modeName, modeNote } from './text';
import type { Fact, RunSummaryView, TableView } from './types';

const fact = (term: string, value: string, note?: string): Fact =>
  note === undefined ? { term, value } : { term, value, note };

function failureTable(summary: RunSummary): TableView | null {
  const entries = Object.entries(summary.counts.errorsByCode).filter(([, rows]) => rows > 0);
  if (entries.length === 0) return null;
  entries.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return {
    caption: 'Why rows failed, with the number of rows for each reason',
    columns: [{ header: 'Reason' }, { header: 'Code' }, { header: 'Rows', numeric: true }],
    rows: entries.map(([code, rows]) => ({
      key: `failure-${code}`,
      cells: [failureWords(code), code === 'unknown' ? '–' : code, formatInteger(rows)],
    })),
  };
}

function sampleFact(config: SavedRun['config']): Fact {
  if (config.sampleSize === null) return fact('Sample', 'Every row');
  const seed =
    config.seed === null
      ? 'No seed was set, so a rerun may pick other rows'
      : `Seed ${config.seed}`;
  return fact('Sample', plural(config.sampleSize, 'row'), seed);
}

function paceFact(config: SavedRun['config']): Fact {
  const cap =
    config.requestsPerMinute === null
      ? 'No cap on requests per minute'
      : `Capped at ${plural(config.requestsPerMinute, 'request')} a minute`;
  return fact('Pace', `${formatInteger(config.concurrency)} at a time`, cap);
}

/** The run header: what was run, how it went, and the rows no target could use. */
export function buildRunSummaryView(run: SavedRun, summary: RunSummary): RunSummaryView {
  const { counts } = summary;
  const state = counts.total === 0 ? 'empty' : counts.answered === 0 ? 'unanswered' : 'ready';
  const message =
    state === 'empty'
      ? 'This run has no rows, so there are no results to show.'
      : state === 'unanswered'
        ? `${plural(counts.total, 'row')} ${counts.total === 1 ? 'was' : 'were'} planned and none was answered, so there are no scores to show. The reasons are below.`
        : null;
  const name = run.label.trim() === '' ? run.id : run.label;
  const facts: Fact[] = [
    fact('Run', name, `Saved ${formatDateTime(run.createdAt)}`),
    fact('Dataset', run.task.datasetId),
    fact('Answers from', modeName(run.mode), modeNote(run.mode)),
    fact('Rows planned', formatInteger(counts.total)),
    fact('Answered', formatInteger(counts.answered)),
    fact('Failed', formatInteger(counts.failed)),
    sampleFact(run.config),
    fact('Wall time', formatWallTime(run.config.wallMs)),
    paceFact(run.config),
  ];
  return {
    state,
    message,
    facts,
    failures: failureTable(summary),
    notes: summary.coverage.map((note) =>
      coverageSentence(note, summary.targets[note.target], run.task.baselineColumn),
    ),
  };
}
