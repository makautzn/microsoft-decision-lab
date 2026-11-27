import type { DecideSuccess } from '@shared/index';
import { formatDateTime, formatInteger, formatMs } from '../../format';

export interface Fact {
  term: string;
  primary: string;
  secondary?: string;
}

/** What produced an answer and what it cost: source, latency, tokens and the deployment that served it. */
export function describeResponse(
  response: DecideSuccess,
  redact: (value: string | null) => string,
): Fact[] {
  const { timing, result } = response;
  const recorded = response.source === 'recorded';

  const source: Fact = recorded
    ? {
        term: 'Source',
        primary: 'Recorded replay',
        secondary: `Captured ${formatDateTime(response.recordedAt)}`,
      }
    : { term: 'Source', primary: 'Live service', secondary: 'Answered by your deployment' };

  const latency: Fact = recorded
    ? {
        term: 'Latency',
        primary:
          response.recordedUpstreamMs == null
            ? 'Not recorded'
            : `${formatMs(response.recordedUpstreamMs)} when recorded`,
        secondary: `Replayed in ${formatMs(timing.totalMs)}`,
      }
    : {
        term: 'Latency',
        primary: `${formatMs(timing.upstreamMs)} model call`,
        secondary: [
          `${formatMs(timing.totalMs)} in total`,
          timing.attempts > 1 ? `${timing.attempts} attempts` : null,
          timing.queuedMs ? `${formatMs(timing.queuedMs)} queued` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      };

  const usage: Fact = result.usage
    ? {
        term: 'Tokens',
        primary: `${formatInteger(result.usage.inputTokens)} in · ${formatInteger(result.usage.outputTokens)} out`,
        secondary: `${formatInteger(result.usage.totalTokens)} total`,
      }
    : { term: 'Tokens', primary: 'Not reported' };

  const deployment: Fact = {
    term: 'Deployment',
    primary: redact(response.model.deployment) || '–',
    secondary: response.model.responseModel
      ? `Model ${response.model.responseModel}`
      : 'Model not reported',
  };

  return [source, latency, usage, deployment];
}

/** JSON as indented text. Strings pass through unchanged so already-formatted text is not quoted. */
export function toJsonText(value: unknown): string {
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2) ?? '';
}
