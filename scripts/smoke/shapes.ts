import { checkAnswersAgainstRequest, parseDecisionResponse } from '@shared/index';
import type { QuestionKey } from '../../server/config';
import { isUsageWarning } from './baseline';
import {
  FRAUD_QUESTION,
  ROUTINE_ORDER,
  SUSPICIOUS_ORDER,
  allTypesBody,
  allTypesRequest,
  bodyOf,
  noulBody,
  questionBody,
} from './bodies';
import {
  clip,
  describeOutcome,
  errorLayout,
  isRecord,
  judgedLine,
  makeResult,
  plural,
  shapeOf,
  stopped,
  verdictOf,
  type Expectation,
} from './helpers';
import type { Outcome, ProbeContext, ProbeResult } from './types';

export const ALL_TYPES_ID = 'all-types';
export const ALL_TYPES_TITLE = 'Yes/no, choice and score in one request';
export const CRITERIA_ID = 'criteria';
export const CRITERIA_TITLE = 'Criteria rules';
export const ERRORS_ID = 'errors';
export const ERRORS_TITLE = 'Error answers';

type TypeName = 'fraud' | 'route' | 'priority';

const TYPE_NAMES: readonly TypeName[] = ['fraud', 'route', 'priority'];
const TYPE_LABELS: Record<TypeName, string> = {
  fraud: 'yes/no',
  route: 'choice',
  priority: 'score',
};

function kindOf(value: unknown): 'a map' | 'a list' | 'missing' {
  if (Array.isArray(value)) return 'a list';
  return isRecord(value) ? 'a map' : 'missing';
}

const hasNumber = (source: unknown, field: string): boolean =>
  isRecord(source) && typeof source[field] === 'number';

/** How the service lays out each kind of answer, read from the raw body so the report shows what is really sent. */
function describeRawAnswers(raw: unknown): { lines: string[]; data: Record<string, unknown> } {
  const answers = isRecord(raw) && isRecord(raw.answers) ? raw.answers : {};
  const fraud = answers.fraud;
  const route = answers.route;
  const priority = answers.priority;

  const probabilityField = !isRecord(fraud)
    ? null
    : 'noul' in fraud
      ? 'noul'
      : 'probability' in fraud
        ? 'probability'
        : null;
  const choice = {
    probabilities: isRecord(route) ? kindOf(route.probabilities) : 'missing',
    confidence: hasNumber(route, 'confidence'),
  };
  const score = {
    legend: isRecord(priority) ? kindOf(priority.legend) : 'missing',
    probabilities: isRecord(priority) ? kindOf(priority.probabilities) : 'missing',
    confidence: hasNumber(priority, 'confidence'),
  };
  const topLevel = isRecord(raw) ? Object.keys(raw) : [];
  const usage = isRecord(raw) && isRecord(raw.usage) ? Object.keys(raw.usage) : [];

  return {
    lines: [
      `Yes/no answer: ${shapeOf(fraud)}`,
      `Choice answer: ${shapeOf(route)}`,
      `Score answer: ${shapeOf(priority)}`,
      `Fields of the whole response: ${topLevel.join(', ') || 'none'}; usage: ${usage.join(', ') || 'none'}.`,
    ],
    data: {
      topLevelFields: topLevel,
      usageFields: usage,
      yesNoProbabilityField: probabilityField,
      choice,
      score,
    },
  };
}

/** One question of each type in one request, as the lab sends it, and a look at exactly what comes back. */
export async function runAllTypes(ctx: ProbeContext, key: QuestionKey): Promise<ProbeResult> {
  const describe = (outcome: Outcome): string => describeOutcome(outcome, ctx.scrub);
  const request = allTypesRequest();
  const outcome = await ctx.send(allTypesBody(ctx.deployment, key));

  if (!outcome.ok) {
    if (verdictOf(outcome) !== 'rejected') {
      return makeResult(
        ALL_TYPES_ID,
        ALL_TYPES_TITLE,
        'failed',
        `The request did not work: ${describe(outcome)}`,
        {
          data: { httpStatus: outcome.status, labCode: outcome.error?.code ?? null },
        },
      );
    }
    // Asking for each type alone shows which one the service refuses.
    const details = [`All three together: ${describe(outcome)}`];
    const refused: string[] = [];
    for (const name of TYPE_NAMES) {
      if (stopped(ctx)) break;
      const single = await ctx.send(allTypesBody(ctx.deployment, key, [name]));
      details.push(`Only the ${TYPE_LABELS[name]} question: ${describe(single)}`);
      if (!single.ok) refused.push(TYPE_LABELS[name]);
    }
    return makeResult(
      ALL_TYPES_ID,
      ALL_TYPES_TITLE,
      'differs',
      refused.length > 0
        ? `The service refused the ${refused.join(' and ')} question.`
        : 'The service refused the three questions together, but each one alone.',
      { details, data: { refused, httpStatus: outcome.status } },
    );
  }

  const parsed = parseDecisionResponse(outcome.raw);
  const shapes = describeRawAnswers(outcome.raw);
  if (!parsed.ok) {
    return makeResult(
      ALL_TYPES_ID,
      ALL_TYPES_TITLE,
      'failed',
      'The service answered, but the lab cannot read the answers.',
      {
        details: [parsed.reason, ...shapes.lines],
        advice: [
          'Compare the answers with what shared/decision/parse.ts reads, and update the parser to match.',
        ],
        data: shapes.data,
      },
    );
  }

  const warnings = parsed.warnings.filter((warning) => !isUsageWarning(warning));
  const mismatches = checkAnswersAgainstRequest(request, parsed.result);
  const problems = [...warnings, ...mismatches];
  const details = [...shapes.lines, ...problems.map((problem) => `The lab reported: ${problem}`)];
  const ok = problems.length === 0;
  return makeResult(
    ALL_TYPES_ID,
    ALL_TYPES_TITLE,
    ok ? 'ok' : 'differs',
    ok
      ? 'One request with a yes/no, a choice and a score question gave three readable answers.'
      : `The answers came back, but ${plural(problems.length, 'thing')} did not match what the lab expects.`,
    { details, data: { ...shapes.data, warnings, mismatches } },
  );
}

interface CriteriaCase {
  label: string;
  expect: Expectation;
  question: Record<string, unknown>;
}

/**
 * Learn's examples give every choice and score question its options or levels and call `criteria` optional
 * for yes/no questions. Three small requests test whether the service agrees, so the lab's own validation is
 * known to match it.
 */
export async function runCriteria(ctx: ProbeContext, key: QuestionKey): Promise<ProbeResult> {
  const cases: CriteriaCase[] = [
    {
      label: 'A yes/no question with a description for true and false',
      expect: 'accepted',
      question: questionBody('noul', key, FRAUD_QUESTION, {
        criteria: { true: 'The order shows signs of fraud', false: 'The order looks legitimate' },
      }),
    },
    {
      label: 'A choice question without options',
      expect: 'rejected',
      question: questionBody('choice', key, 'What should happen to this order?'),
    },
    {
      label: 'A score question without levels',
      expect: 'rejected',
      question: questionBody('score', key, 'How urgent is an investigation of this order?'),
    },
  ];

  const details: string[] = [];
  const unexpected: string[] = [];
  let unavailable = 0;
  const data: Record<string, unknown> = {};
  for (const [index, entry] of cases.entries()) {
    if (stopped(ctx)) break;
    const outcome = await ctx.send(bodyOf(ctx.deployment, SUSPICIOUS_ORDER, { q: entry.question }));
    const verdict = verdictOf(outcome);
    data[`case${index + 1}`] = { expected: entry.expect, got: verdict, httpStatus: outcome.status };
    details.push(judgedLine(entry.label, outcome, entry.expect, ctx.scrub));
    if (verdict === 'unavailable') unavailable += 1;
    else if (verdict !== entry.expect) unexpected.push(entry.label);
  }

  if (unexpected.length > 0) {
    return makeResult(
      CRITERIA_ID,
      CRITERIA_TITLE,
      'differs',
      `${plural(unexpected.length, 'request')} got a different answer than the lab's validation assumes.`,
      { details, data },
    );
  }
  if (unavailable > 0) {
    return makeResult(
      CRITERIA_ID,
      CRITERIA_TITLE,
      'failed',
      'The check could not finish: a request got no usable answer.',
      {
        details,
        data,
      },
    );
  }
  return makeResult(
    CRITERIA_ID,
    CRITERIA_TITLE,
    'ok',
    'The service asks for options on a choice and levels on a score, and takes descriptions on a yes/no question.',
    { details, data },
  );
}

interface ErrorCase {
  id: string;
  label: string;
  body: unknown;
  headers?: Record<string, string>;
  expect: readonly number[];
}

/** A name no deployment has, written so it cannot contain the real one. */
const UNKNOWN_DEPLOYMENT = 'smoke-unknown-deployment';
const WRONG_KEY = 'invalid-smoke-test-key';

type CaseVerdict = 'expected' | 'unexpected' | 'unavailable';

function judge(outcome: Outcome, expect: readonly number[]): CaseVerdict {
  if (outcome.ok) return 'unexpected';
  if (outcome.status === null || outcome.status === 429 || outcome.status >= 500)
    return 'unavailable';
  return expect.includes(outcome.status) ? 'expected' : 'unexpected';
}

/**
 * Four requests that must fail, to see how the service words a failure: which status, which layout, whether it
 * names a request id. The lab's troubleshooting guide matches on these statuses.
 */
export async function runErrorShapes(ctx: ProbeContext, key: QuestionKey): Promise<ProbeResult> {
  const cases: ErrorCase[] = [
    {
      id: 'unknown-deployment',
      label: 'Unknown deployment',
      body: noulBody(UNKNOWN_DEPLOYMENT, key, ROUTINE_ORDER, FRAUD_QUESTION),
      expect: [400, 404, 422],
    },
    {
      id: 'no-questions',
      label: 'No questions',
      body: bodyOf(ctx.deployment, ROUTINE_ORDER, {}),
      expect: [400, 422],
    },
    {
      id: 'no-state',
      label: 'No state',
      body: { model: ctx.deployment, questions: { q: questionBody('noul', key, FRAUD_QUESTION) } },
      expect: [400, 422],
    },
    {
      id: 'wrong-key',
      label: 'Wrong key',
      body: noulBody(ctx.deployment, key, ROUTINE_ORDER, FRAUD_QUESTION),
      headers: { 'api-key': WRONG_KEY },
      expect: [401, 403],
    },
  ];

  const details: string[] = [];
  const data: Record<string, unknown> = {};
  let unexpected = 0;
  let unavailable = 0;
  for (const entry of cases) {
    if (stopped(ctx)) break;
    const outcome = await ctx.send(
      entry.body,
      entry.headers ? { headers: entry.headers } : undefined,
    );
    const verdict = judge(outcome, entry.expect);
    if (verdict === 'unexpected') unexpected += 1;
    if (verdict === 'unavailable') unavailable += 1;

    const layout = errorLayout(outcome.bodyText);
    const wanted = entry.expect.join(' or ');
    const status = outcome.ok
      ? `HTTP ${outcome.status ?? 200}, accepted`
      : outcome.status === null
        ? 'no answer'
        : `HTTP ${outcome.status}`;
    const message = outcome.ok ? '' : (outcome.error?.detail ?? outcome.error?.message ?? '');
    const parts = [
      `${entry.label}: ${status}${verdict === 'expected' ? '' : ` (expected ${wanted})`}`,
      layout.fields.length > 0
        ? `${layout.layout}, fields ${layout.fields.join(', ')}`
        : layout.layout,
      outcome.requestId ? 'request id header present' : 'no request id header',
      outcome.error ? `the lab reports "${outcome.error.code}"` : '',
    ].filter(Boolean);
    details.push(`${parts.join('; ')}.`);
    if (message) details.push(`  Message: ${clip(ctx.scrub(message), 160)}`);

    data[entry.id] = {
      expected: entry.expect,
      httpStatus: outcome.status,
      layout: layout.layout,
      fields: layout.fields,
      requestIdHeader: outcome.requestId !== undefined,
      labCode: outcome.error?.code ?? null,
    };
  }

  const summary =
    unexpected === 0 && unavailable === 0
      ? "Each of the four bad requests failed with the status the lab's troubleshooting guide expects."
      : [
          unexpected > 0
            ? `${plural(unexpected, 'bad request')} got a status the lab does not expect.`
            : '',
          unavailable > 0 ? `${plural(unavailable, 'request')} got no usable answer.` : '',
        ]
          .filter(Boolean)
          .join(' ');
  const status = unexpected > 0 ? 'differs' : unavailable > 0 ? 'failed' : 'ok';
  return makeResult(ERRORS_ID, ERRORS_TITLE, status, summary, { details, data });
}
