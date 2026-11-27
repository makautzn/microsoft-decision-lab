import type { CoverageNote, LabErrorCode, SavedRun, TargetSummary } from '@shared/index';
import { formatInteger, formatMs, formatNumber, formatPercent, plural } from '../../format';

type Mode = SavedRun['mode'];

/** Plain wording for why a call failed. Matches the titles the error notices use elsewhere in the lab. */
const FAILURE_WORDS: Readonly<Record<LabErrorCode | 'unknown', string>> = {
  bad_request: 'The service rejected the request shape',
  unauthorized: 'The credential was rejected',
  forbidden: 'This identity cannot call the deployment',
  not_found: 'Endpoint or deployment not found',
  unprocessable: 'The deployment name or a question was not accepted',
  rate_limited: 'Rate limit reached',
  upstream_error: 'The Decision service reported an error',
  invalid_response: 'The answer came back in an unexpected shape',
  timeout: 'The call timed out',
  network: 'The service could not be reached',
  credential_unavailable: 'No Azure credential is available',
  not_configured: 'No connection is configured',
  invalid_request: 'The request was not valid, so nothing was sent',
  endpoint_rejected: 'This endpoint is not allowed',
  payload_too_large: 'The request is too large',
  recording_miss: 'This request was not recorded',
  lab_session_invalid: 'The lab was restarted',
  lab_origin_rejected: 'The lab blocked a request from another origin',
  lab_host_rejected: 'The lab blocked a request to an unexpected host name',
  cancelled: 'Cancelled',
  internal: 'Something went wrong inside the lab',
  unknown: 'No reason was recorded',
};

/** The reason for an error code. A code this build does not know, from a newer export, is shown as it is. */
export function failureWords(code: string): string {
  return Object.hasOwn(FAILURE_WORDS, code)
    ? FAILURE_WORDS[code as keyof typeof FAILURE_WORDS]
    : code;
}

export const modeName = (mode: Mode): string =>
  mode === 'live' ? 'Live calls' : 'Recorded replay';

export const modeNote = (mode: Mode): string =>
  mode === 'live'
    ? 'Each answer came from a call made during the run.'
    : "A replayed run says nothing about today's model.";

/** Says where the latency numbers come from, because the two modes measure different things. */
export const latencyBasis = (mode: Mode): string =>
  mode === 'live'
    ? 'Measured by the lab server for each call.'
    : 'Recorded upstream latency, replayed with each answer. It is not the speed of this replay.';

/** "1.50 s", "2 min 5 s" or "1 h 4 min". */
export function formatWallTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return 'Not recorded';
  if (ms < 60_000) return formatMs(ms);
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${formatInteger(hours)} h ${formatInteger(minutes)} min`;
  return `${formatInteger(minutes)} min ${formatInteger(seconds)} s`;
}

export interface Noun {
  one: string;
  many: string;
}

/** What one row is called in plain words. The dataset id is all a run records about it. */
export const entityNoun = (datasetId: string): Noun =>
  /order/i.test(datasetId) ? { one: 'order', many: 'orders' } : { one: 'row', many: 'rows' };

/** "1 order" or "1,240 orders". */
export const countOf = (count: number, noun: Noun): string => plural(count, noun.one, noun.many);

export const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "38 of 60". */
export const outOf = (part: number, whole: number): string =>
  `${formatInteger(part)} of ${formatInteger(whole)}`;

/** A share that someone chose, such as a review capacity: "5%", or "2.5%" when it needs a decimal. */
export function formatShare(share: number): string {
  const percent = share * 100;
  return formatPercent(share, Math.abs(percent - Math.round(percent)) < 1e-9 ? 0 : 1);
}

/** A number with a real minus sign, and a plus sign when it is above zero. */
export function formatSignedNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  const text = formatNumber(Math.abs(value));
  if (text === '0') return '0';
  return `${value < 0 ? '\u2212' : '+'}${text}`;
}

/** A non-negative number of points to one decimal, or two when one decimal would round a real difference to nothing. */
function roundedPoints(points: number): number {
  const tenths = Math.round(points * 10) / 10;
  return tenths === 0 ? points : tenths;
}

/** A share written as percentage points, for example "3.2 percentage points". */
export function formatPoints(share: number | null | undefined): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return '–';
  const text = formatNumber(roundedPoints(Math.abs(share * 100)));
  const sign = share < 0 && text !== '0' ? '\u2212' : '';
  return `${sign}${text} ${text === '1' ? 'percentage point' : 'percentage points'}`;
}

/** A difference between two shares, in percentage points, with a real minus sign. */
export function formatSignedPoints(difference: number | null | undefined): string {
  if (difference === null || difference === undefined || !Number.isFinite(difference)) return '–';
  const points = formatNumber(roundedPoints(Math.abs(difference * 100)));
  if (points === '0') return '0 points';
  const sign = difference < 0 ? '\u2212' : '+';
  return `${sign}${points} ${points === '1' ? 'point' : 'points'}`;
}

/** An interval of differences, such as "−0.4 to +4.6 points". */
export function formatPointsInterval(low: number, high: number): string {
  const part = (value: number): string => {
    const text = formatNumber(roundedPoints(Math.abs(value * 100)));
    if (text === '0') return '0';
    return `${value < 0 ? '\u2212' : '+'}${text}`;
  };
  return `${part(low)} to ${part(high)} points`;
}

/** How far `to` is from `from`, for a table column: "+12%", "−8%", "No change", or an en dash with nothing to compare. */
export function formatRelativeChange(
  from: number | null | undefined,
  to: number | null | undefined,
): string {
  if (from === null || from === undefined || to === null || to === undefined) return '–';
  if (!Number.isFinite(from) || !Number.isFinite(to)) return '–';
  if (from === to) return 'No change';
  if (from === 0) return '–';
  const change = (to - from) / Math.abs(from);
  const share = Math.abs(change);
  if (share < 0.0005) return 'No change';
  return `${change < 0 ? '\u2212' : '+'}${formatPercent(share, share < 0.1 ? 1 : 0)}`;
}

/** A probability threshold the way the slider reads it. */
export const formatThreshold = (threshold: number): string => formatPercent(threshold, 0);

/** A p-value written for a sentence. It never reads as a round zero. */
export const formatPValue = (p: number): string =>
  p < 0.01 ? 'p < 0.01' : `p = ${formatNumber(p)}`;

function subject(target: TargetSummary | undefined): string {
  return target ? `the results for "${target.label}"` : 'the results';
}

function answerSubject(target: TargetSummary | undefined): string {
  if (!target) return 'the question';
  return target.kind === 'multilabel'
    ? 'any of its label questions'
    : `the question "${target.question}"`;
}

/** One plain sentence for answered rows a target could not use. */
export function coverageSentence(
  note: CoverageNote,
  target: TargetSummary | undefined,
  baselineColumn: string | undefined,
): string {
  const rows = plural(note.rows, 'answered row');
  const have = note.rows === 1 ? 'has' : 'have';
  const it = note.rows === 1 ? 'it' : 'them';
  const column = target ? `"${target.labelColumn}"` : 'label';
  switch (note.code) {
    case 'label_missing':
      return `${rows} ${have} no value in the ${column} column, so ${subject(target)} leave ${it} out.`;
    case 'label_invalid':
      return `${rows} ${have} a value in the ${column} column that is not a level of the scale, so ${subject(target)} leave ${it} out.`;
    case 'answer_missing':
      return `${rows} came back without an answer to ${answerSubject(target)}, so ${subject(target)} leave ${it} out.`;
    case 'score_unavailable':
      return `${rows} ${have} an answer with no usable score, so ${subject(target)} leave ${it} out.`;
    case 'baseline_missing': {
      const baseline = baselineColumn ? `the "${baselineColumn}" column` : 'the baseline column';
      return `${plural(note.rows, 'row')} ${have} no number in ${baseline}, so the baseline comparison leaves ${it} out.`;
    }
  }
}
