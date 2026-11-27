import { LAB_VERSION } from '@shared/index';
import type { QuestionKey } from '../../server/config';
import { plural } from './helpers';
import type { ProbeResult, ProbeStatus, SmokeFacts } from './types';

export type AuthMode = 'apiKey' | 'entra';

export interface ReportInput {
  ranAt: Date;
  /** The kind of host, never which one. See `hostClass`. */
  hostClass: string;
  auth: AuthMode | null;
  facts: SmokeFacts;
  configuredKey: QuestionKey;
  accepted: readonly QuestionKey[];
  read: readonly QuestionKey[];
  baselineWorks: boolean;
  requests: number;
  retried: number;
  results: readonly ProbeResult[];
}

/** What `npm run smoke:live` saves. It holds the kind of host and what each check found, and nothing that names the resource. */
export interface SmokeReport {
  kind: 'decision-lab-live-smoke';
  version: 1;
  ranAt: string;
  lab: string;
  service: SmokeFacts & { hostClass: string; auth: AuthMode | null };
  questionKey: { configured: QuestionKey; accepted: QuestionKey[]; read: QuestionKey[] };
  baselineWorks: boolean;
  requests: number;
  retried: number;
  results: ProbeResult[];
}

export function buildReport(input: ReportInput): SmokeReport {
  return {
    kind: 'decision-lab-live-smoke',
    version: 1,
    ranAt: input.ranAt.toISOString(),
    lab: LAB_VERSION,
    service: { hostClass: input.hostClass, auth: input.auth, ...input.facts },
    questionKey: {
      configured: input.configuredKey,
      accepted: [...input.accepted],
      read: [...input.read],
    },
    baselineWorks: input.baselineWorks,
    requests: input.requests,
    retried: input.retried,
    results: [...input.results],
  };
}

const STATUS_ORDER: readonly ProbeStatus[] = ['ok', 'differs', 'failed', 'skipped'];
const TAG_WIDTH = 10;
const INDENT = ' '.repeat(TAG_WIDTH + 1);

const tag = (status: ProbeStatus): string => `[${status}]`.padEnd(TAG_WIDTH);

const AUTH_LABELS: Record<AuthMode, string> = { apiKey: 'API key', entra: 'Microsoft Entra ID' };

export interface HeaderInput {
  endpoint: string;
  deployment: string;
  auth: AuthMode | null;
  configuredKey: QuestionKey;
  limits: boolean;
}

/** The console may name the endpoint and the deployment; the saved report never does. */
export function formatHeader(input: HeaderInput): string[] {
  return [
    `Checking the deployment "${input.deployment}" at ${input.endpoint}`,
    `  Sign-in:         ${input.auth === null ? 'unknown' : AUTH_LABELS[input.auth]}`,
    `  Question field:  ${input.configuredKey}`,
    `  Size limits:     ${input.limits ? 'checked' : 'not checked (add --limits)'}`,
  ];
}

export function countByStatus(results: readonly ProbeResult[]): Record<ProbeStatus, number> {
  const counts: Record<ProbeStatus, number> = { ok: 0, differs: 0, failed: 0, skipped: 0 };
  for (const result of results) counts[result.status] += 1;
  return counts;
}

/** The line printed when a check starts, so a slow check does not look like a hang. */
export const formatStart = (title: string): string => `...      ${title}`;

/** A finished check: its title and summary, then the lines that back the summary. */
export function formatResult(result: ProbeResult): string[] {
  const lines = [`${tag(result.status)} ${result.title}`, `${INDENT}${result.summary}`];
  for (const detail of result.details) lines.push(`${INDENT}  - ${detail}`);
  return lines;
}

/** What to change, once each, in the order the checks found it. */
export function formatNextSteps(results: readonly ProbeResult[]): string[] {
  const steps = [...new Set(results.flatMap((result) => result.advice))];
  if (steps.length === 0) {
    const clean = results.every((result) => result.status === 'ok');
    return clean ? ["Nothing to change: the lab's assumptions held for this deployment."] : [];
  }
  return ['What to do next', ...steps.map((step, index) => `  ${index + 1}. ${step}`)];
}

export function formatFooter(report: SmokeReport, reportPath: string | null): string[] {
  const counts = countByStatus(report.results);
  const parts = STATUS_ORDER.map((status) => `${counts[status]} ${status}`);
  const lines = [`Result: ${parts.join(', ')}.`];
  const retried =
    report.retried > 0 ? ` (${report.retried} sent again after a busy or failed answer)` : '';
  lines.push(`Sent ${plural(report.requests, 'request')}${retried}.`);
  if (reportPath !== null) lines.push(`Report: ${reportPath}`);
  return lines;
}
