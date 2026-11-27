import { parseDecisionResponse, type DecisionResult } from '@shared/index';
import type { Outcome, ProbeContext, ProbeResult, ProbeStatus } from './types';

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Shortens text for one console line. Plain dots, because the output has to survive any terminal. */
export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, Math.max(0, max - 3))}...`;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

export const round = (value: number, digits = 3): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** What the service did with a request: took it, refused it, or gave no usable answer. */
export type Verdict = 'accepted' | 'rejected' | 'unavailable';

/** A refusal is HTTP 400 or 422, which Learn lists, or 413 for a body that is too large. */
export function verdictOf(outcome: Outcome): Verdict {
  if (outcome.ok) return 'accepted';
  return outcome.status === 400 || outcome.status === 413 || outcome.status === 422
    ? 'rejected'
    : 'unavailable';
}

/**
 * One phrase for what happened to a request: the status and the service's own words, shortened. The words are
 * scrubbed before they are cut, so a cut can never leave half of a key behind.
 */
export function describeOutcome(outcome: Outcome, scrub: (text: string) => string): string {
  if (outcome.ok) return `accepted (HTTP ${outcome.status ?? 200})`;
  const where =
    outcome.status === null ? (outcome.error?.code ?? 'no answer') : `HTTP ${outcome.status}`;
  const message = outcome.error?.detail ?? outcome.error?.message ?? '';
  return message ? `${where}: ${clip(scrub(message), 140)}` : where;
}

/** What the lab assumes a request will do. `null` means the result is only reported, not judged. */
export type Expectation = 'accepted' | 'rejected' | null;

/** One line saying what a request did, and whether that is what the lab assumes. */
export function judgedLine(
  label: string,
  outcome: Outcome,
  expect: Expectation,
  scrub: (text: string) => string,
): string {
  const verdict = verdictOf(outcome);
  const said = describeOutcome(outcome, scrub);
  if (verdict === 'unavailable') return `${label}: no answer (${said}).`;
  const what = verdict === 'accepted' ? 'accepted' : `refused (${said})`;
  if (expect === null) return `${label}: ${what}.`;
  return verdict === expect
    ? `${label}: ${what}, as expected.`
    : `${label}: ${what}, but the lab expects it to be ${expect}.`;
}

export function parsedResult(outcome: Outcome): DecisionResult | null {
  if (!outcome.ok) return null;
  const parsed = parseDecisionResponse(outcome.raw);
  return parsed.ok ? parsed.result : null;
}

/** The yes probability of the answer called `name`, when the answer is readable. */
export function noulProbability(outcome: Outcome, name = 'q'): number | null {
  const answer = parsedResult(outcome)?.answers[name];
  return answer?.type === 'noul' ? answer.probability : null;
}

export function inputTokensOf(outcome: Outcome): number | null {
  return parsedResult(outcome)?.usage?.inputTokens ?? null;
}

/** The kind of every field of a value and nothing else, so a report can show a shape without showing data. */
export function shapeOf(value: unknown, depth = 0): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    return value.length === 0
      ? 'list of 0'
      : `list of ${value.length} (${shapeOf(value[0], depth + 1)})`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    if (depth >= 2) return `object with ${plural(entries.length, 'field')}`;
    if (entries.length > 4) {
      return `object with ${entries.length} fields, such as ${entries
        .slice(0, 3)
        .map(([key]) => key)
        .join(', ')}`;
    }
    return `{ ${entries.map(([key, item]) => `${key}: ${shapeOf(item, depth + 1)}`).join(', ')} }`;
  }
  return typeof value;
}

/** The top-level field names of an error body, and which of the two common error layouts it follows. */
export function errorLayout(bodyText: string | undefined): { layout: string; fields: string[] } {
  if (!bodyText) return { layout: 'no body', fields: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return { layout: 'not JSON', fields: [] };
  }
  if (!isRecord(parsed)) return { layout: 'not an object', fields: [] };
  const fields = Object.keys(parsed);
  if (Array.isArray(parsed.detail)) return { layout: 'detail list (FastAPI style)', fields };
  if (typeof parsed.detail === 'string') return { layout: 'detail text', fields };
  if (isRecord(parsed.error)) return { layout: 'error object (Azure style)', fields };
  return { layout: 'other', fields };
}

export function makeResult(
  id: string,
  title: string,
  status: ProbeStatus,
  summary: string,
  extra: Partial<Pick<ProbeResult, 'details' | 'advice' | 'data'>> = {},
): ProbeResult {
  return {
    id,
    title,
    status,
    summary,
    details: extra.details ?? [],
    advice: extra.advice ?? [],
    requests: 0,
    data: extra.data ?? {},
  };
}

export const skippedResult = (id: string, title: string, reason: string): ProbeResult =>
  makeResult(id, title, 'skipped', reason);

/** Wraps `send` so the check that uses it can report how many requests it sent. */
export function counting(ctx: ProbeContext): { ctx: ProbeContext; count: () => number } {
  let sent = 0;
  return {
    ctx: {
      ...ctx,
      send: (body, options) => {
        sent += 1;
        return ctx.send(body, options);
      },
    },
    count: () => sent,
  };
}

export const stopped = (ctx: ProbeContext): boolean => ctx.signal?.aborted === true;
