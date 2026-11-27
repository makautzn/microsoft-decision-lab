import { PRICE_PRESETS, estimateRequestInputTokens } from '@shared/index';
import type { CaptureFailure, CaptureWarning } from './capture';
import type { JobProblem, RecordJob } from './jobs';
import type { RecordRunResult } from './run';

const numberFormat = new Intl.NumberFormat('en-US');

export const formatCount = (value: number): string => numberFormat.format(Math.round(value));

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const seconds = ms / 1000;
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  const whole = Math.round(seconds);
  if (whole < 60) return `${whole}s`;
  const minutes = Math.floor(whole / 60);
  if (minutes < 60) return `${minutes}m ${whole % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** The noun for a count: `plural(1, 'request')` is "request", `plural(2, 'request')` is "requests". */
export const plural = (count: number, one: string, many = `${one}s`): string =>
  count === 1 ? one : many;

export interface PlanRow {
  scenarioId: string;
  requests: number;
  /** Requests that already have a recording. */
  recorded: number;
}

/** One row per scenario, in plan order. */
export function summarizePlan(
  jobs: readonly RecordJob[],
  recordedKeys: { has(key: string): boolean },
): PlanRow[] {
  const rows = new Map<string, PlanRow>();
  for (const job of jobs) {
    let row = rows.get(job.scenarioId);
    if (!row) {
      row = { scenarioId: job.scenarioId, requests: 0, recorded: 0 };
      rows.set(job.scenarioId, row);
    }
    row.requests += 1;
    if (recordedKeys.has(job.key)) row.recorded += 1;
  }
  return [...rows.values()];
}

export function formatPlanTable(rows: readonly PlanRow[]): string[] {
  if (rows.length === 0) return ['  Nothing to record.'];
  const width = Math.max('Scenario'.length, ...rows.map((row) => row.scenarioId.length));
  const cell = (value: number): string => formatCount(value).padStart(9);
  const lines = [
    `  ${'Scenario'.padEnd(width)}${'Requests'.padStart(10)}${'Recorded'.padStart(10)}${'To send'.padStart(9)}`,
  ];
  let requests = 0;
  let recorded = 0;
  for (const row of rows) {
    requests += row.requests;
    recorded += row.recorded;
    lines.push(
      `  ${row.scenarioId.padEnd(width)} ${cell(row.requests)} ${cell(row.recorded)}${cell(row.requests - row.recorded)}`,
    );
  }
  if (rows.length > 1) {
    lines.push(
      `  ${'Total'.padEnd(width)} ${cell(requests)} ${cell(recorded)}${cell(requests - recorded)}`,
    );
  }
  return lines;
}

export interface TokenEstimate {
  inputTokens: number;
  images: number;
}

export function estimateTokens(jobs: readonly RecordJob[]): TokenEstimate {
  let inputTokens = 0;
  let images = 0;
  for (const job of jobs) {
    const estimate = estimateRequestInputTokens(job.request);
    inputTokens += estimate.inputTokens;
    images += estimate.imageCount;
  }
  return { inputTokens, images };
}

/** A rough bill for the requests that would be sent. The price is a list price, so the line says so. */
export function formatCostLine(estimate: TokenEstimate): string {
  const price = PRICE_PRESETS[0];
  const usd = price ? (estimate.inputTokens / 1_000_000) * price.inputPerMillionUsd : 0;
  const money = usd < 0.01 ? 'under $0.01' : `about $${usd.toFixed(2)}`;
  const images =
    estimate.images > 0
      ? `, not counting ${formatCount(estimate.images)} ${plural(estimate.images, 'image')}`
      : '';
  return (
    `About ${formatCount(estimate.inputTokens)} input tokens${images}: ${money} at the ` +
    `${price?.label ?? 'list'} price of $${price?.inputPerMillionUsd ?? 0} per million. ` +
    'This is an estimate from list prices; your agreement may differ.'
  );
}

export function formatProblems(problems: readonly JobProblem[]): string[] {
  return problems.map((problem) => `  ${problem.scenarioId}: ${problem.message}`);
}

export function formatFailures(failures: readonly CaptureFailure[], limit = 5): string[] {
  if (failures.length === 0) return [];
  const byCode = new Map<string, number>();
  for (const failure of failures) byCode.set(failure.code, (byCode.get(failure.code) ?? 0) + 1);
  const codes = [...byCode].map(([code, count]) => `${code} x${count}`).join(', ');
  const lines = [
    `${formatCount(failures.length)} ${plural(failures.length, 'request')} failed (${codes}):`,
  ];
  for (const failure of failures.slice(0, limit)) {
    lines.push(`  ${failure.job.label} [${failure.code}] ${failure.message}`);
  }
  if (failures.length > limit)
    lines.push(`  ... and ${formatCount(failures.length - limit)} more.`);
  return lines;
}

export function formatWarnings(warnings: readonly CaptureWarning[], limit = 3): string[] {
  if (warnings.length === 0) return [];
  const lines = [
    `${formatCount(warnings.length)} ${plural(warnings.length, 'answer')} saved with a warning. Check the service still behaves as expected:`,
  ];
  for (const warning of warnings.slice(0, limit)) {
    lines.push(`  ${warning.job.label}: ${warning.messages.join(' ')}`);
  }
  if (warnings.length > limit)
    lines.push(`  ... and ${formatCount(warnings.length - limit)} more.`);
  return lines;
}

export function formatSummary(
  result: RecordRunResult,
  elapsedMs: number,
  folder: string,
): string[] {
  const written = result.files.filter((file) => file.status === 'written').length;
  const unchanged = result.files.filter((file) => file.status === 'unchanged').length;
  const removed = result.files.filter((file) => file.status === 'removed').length;
  const lines = [
    `Finished in ${formatDuration(elapsedMs)}.`,
    `  Recorded now      ${formatCount(result.recorded)}`,
    `  Already recorded  ${formatCount(result.alreadyRecorded)}`,
    `  Failed            ${formatCount(result.failures.length)}`,
    `  Still missing     ${formatCount(result.missing)}`,
    `  Files             ${formatCount(written)} written, ${formatCount(unchanged)} unchanged${removed > 0 ? `, ${formatCount(removed)} removed` : ''}`,
  ];
  lines.push('', ...formatFailures(result.failures), ...formatWarnings(result.warnings));
  if (result.stop === 'cancelled') {
    lines.push(
      '',
      'Stopped before the end. What was captured is saved; run the command again to continue.',
    );
  } else if (result.stop === 'fatal') {
    lines.push(
      '',
      'Stopped early because the same error kept coming back, so the rest was not sent. Fix the cause, then run the command again to continue.',
    );
  } else if (result.missing > 0) {
    lines.push('', 'Run the command again to retry only the requests that are still missing.');
  } else {
    lines.push(
      '',
      `Recordings are in ${folder}. Switch the lab to Recorded mode to replay them without a connection.`,
    );
  }
  return lines.filter((line, index, all) => !(line === '' && all[index - 1] === ''));
}
