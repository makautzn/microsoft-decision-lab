import {
  LAB_LIMITS,
  LIMITS,
  checkAnswersAgainstRequest,
  createRng,
  type DecisionRequest,
} from '@shared/index';
import type { QuestionKey } from '../../server/config';
import type { BaselineReport } from './baseline';
import { FRAUD_QUESTION, SUSPICIOUS_ORDER, noulBody, wireBody } from './bodies';
import {
  clip,
  inputTokensOf,
  judgedLine,
  makeResult,
  parsedResult,
  plural,
  stopped,
  verdictOf,
  type Expectation,
  type Verdict,
} from './helpers';
import type { Outcome, ProbeContext, ProbeResult } from './types';

export const CONTEXT_ID = 'limits-context';
export const CONTEXT_TITLE = 'Context length';
export const QUESTIONS_ID = 'limits-questions';
export const QUESTIONS_TITLE = 'Questions per request';
export const OPTIONS_ID = 'limits-options';
export const OPTIONS_TITLE = 'Options in a choice question';
export const LEVELS_ID = 'limits-levels';
export const LEVELS_TITLE = 'Levels in a score question';

const LIMITS_FILE = 'shared/decision/limits.ts';

const number = (value: number): string => value.toLocaleString('en-US');

const FILLER_WORDS = [
  'pallet',
  'consignee',
  'manifest',
  'customs',
  'declaration',
  'carrier',
  'dispatch',
  'freight',
  'invoice',
  'warehouse',
  'depot',
  'tracking',
  'transit',
  'waybill',
  'shipment',
  'handover',
  'delivery',
  'booking',
  'container',
  'tariff',
  'pickup',
  'route',
  'weight',
  'volume',
  'reference',
  'signature',
  'exception',
  'delay',
  'reroute',
  'inspection',
] as const;

/** Logistics-flavoured text of the given length. The same every run, and with no image reference in it. */
function filler(chars: number): string {
  const rng = createRng('smoke-filler');
  let text = '';
  while (text.length < chars) {
    const sentence = Array.from({ length: rng.int(8, 14) }, () => rng.pick(FILLER_WORDS)).join(' ');
    text += `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}. `;
  }
  return text.slice(0, chars);
}

const PUBLISHED_CONTEXT = '32K';
const CALIBRATION_CHARS = 40_000;
const FALLBACK_TOKENS_PER_CHAR = 0.25;
const WITHIN_TOKENS = 28_000;
const OVER_TOKENS = 40_000;

/**
 * Microsoft's published material gives the context as 32K tokens. A state of about 28K tokens should be
 * taken and one of about 40K refused. The service's own token count for a first, smaller request sets how
 * many characters make a token, so the sizes do not rest on a guess.
 */
export async function runContextLimit(
  ctx: ProbeContext,
  key: QuestionKey,
  baseline: Pick<BaselineReport, 'inputTokens'>,
): Promise<ProbeResult> {
  const sendState = (chars: number): Promise<Outcome> =>
    ctx.send(
      noulBody(
        ctx.deployment,
        key,
        { ...SUSPICIOUS_ORDER, history: filler(chars) },
        FRAUD_QUESTION,
      ),
    );

  const calibration = await sendState(CALIBRATION_CHARS);
  const calibrationVerdict = verdictOf(calibration);
  if (calibrationVerdict !== 'accepted') {
    const unavailable = calibrationVerdict === 'unavailable';
    return makeResult(
      CONTEXT_ID,
      CONTEXT_TITLE,
      unavailable ? 'failed' : 'differs',
      unavailable
        ? 'The check could not start: the first request got no usable answer.'
        : `A state of ${number(CALIBRATION_CHARS)} characters was refused, well below the ${PUBLISHED_CONTEXT} tokens in Microsoft's published material.`,
      {
        details: [
          judgedLine(
            `A state of ${number(CALIBRATION_CHARS)} characters`,
            calibration,
            'accepted',
            ctx.scrub,
          ),
        ],
      },
    );
  }

  const counted = inputTokensOf(calibration);
  const known = baseline.inputTokens;
  const measured =
    counted !== null && known !== null && counted > known
      ? (counted - known) / CALIBRATION_CHARS
      : null;
  const calibrated = measured !== null && measured >= 0.02 && measured <= 2;
  const perChar = calibrated ? measured : FALLBACK_TOKENS_PER_CHAR;
  const details = [
    calibrated
      ? `Calibration: ${number(CALIBRATION_CHARS)} characters of filler added about ${number(Math.round(perChar * 1000))} input tokens per 1,000 characters.`
      : 'Calibration: the service gave no usable token counts, so the sizes assume 4 characters per token.',
  ];

  const withinChars = Math.round(WITHIN_TOKENS / perChar);
  const overChars = Math.round(OVER_TOKENS / perChar);
  const within = await sendState(withinChars);
  const over = stopped(ctx) ? null : await sendState(overChars);
  const withinVerdict = verdictOf(within);
  const overVerdict: Verdict = over ? verdictOf(over) : 'unavailable';
  const withinCounted = inputTokensOf(within);
  const overCounted = over ? inputTokensOf(over) : null;

  const line = (
    label: string,
    outcome: Outcome,
    expect: Expectation,
    tokens: number | null,
  ): string =>
    `${judgedLine(label, outcome, expect, ctx.scrub)}${outcome.ok && tokens !== null ? ` The service counted ${number(tokens)} input tokens.` : ''}`;
  details.push(
    line(
      `A state of about ${number(WITHIN_TOKENS)} tokens (${number(withinChars)} characters)`,
      within,
      'accepted',
      withinCounted,
    ),
  );
  if (over) {
    details.push(
      line(
        `A state of about ${number(OVER_TOKENS)} tokens (${number(overChars)} characters)`,
        over,
        'rejected',
        overCounted,
      ),
    );
  }

  const findings: string[] = [];
  if (withinVerdict === 'rejected') {
    findings.push(
      `The service refused a state of about ${number(WITHIN_TOKENS)} tokens, below the ${PUBLISHED_CONTEXT} in Microsoft's published material.`,
    );
  }
  if (overVerdict === 'accepted') {
    findings.push(
      `The service took a state of about ${number(OVER_TOKENS)} tokens, above the ${PUBLISHED_CONTEXT} in Microsoft's published material.`,
    );
    if (calibrated && overCounted !== null && overCounted < 0.9 * OVER_TOKENS) {
      details.push(
        `It counted only ${number(overCounted)} input tokens for about ${number(OVER_TOKENS)} sent, so long input may be cut without a warning.`,
      );
    }
  }

  const data = {
    tokensPer1000Characters: calibrated ? Math.round(perChar * 1000) : null,
    within: {
      targetTokens: WITHIN_TOKENS,
      got: withinVerdict,
      httpStatus: within.status,
      inputTokens: withinCounted,
    },
    over: over
      ? {
          targetTokens: OVER_TOKENS,
          got: overVerdict,
          httpStatus: over.status,
          inputTokens: overCounted,
        }
      : null,
  };

  if (findings.length > 0) {
    return makeResult(CONTEXT_ID, CONTEXT_TITLE, 'differs', findings.join(' '), {
      details,
      advice: [
        'Quote the context length from this check, as the behaviour of this deployment, rather than the published figure.',
      ],
      data,
    });
  }
  if (withinVerdict === 'unavailable' || overVerdict === 'unavailable') {
    return makeResult(
      CONTEXT_ID,
      CONTEXT_TITLE,
      'failed',
      'The check could not finish: a request got no usable answer.',
      {
        details,
        data,
      },
    );
  }
  return makeResult(
    CONTEXT_ID,
    CONTEXT_TITLE,
    'ok',
    `The service takes a state of about ${number(WITHIN_TOKENS)} tokens and refuses one of about ${number(OVER_TOKENS)}, in line with the ${PUBLISHED_CONTEXT} context in Microsoft's published material.`,
    { details, data },
  );
}

const QUESTION_TOPICS = [
  'declared value',
  'sender account',
  'delivery address',
  'goods description',
  'payment method',
  'route',
  'contact details',
  'invoice',
] as const;

interface CountCheck {
  id: string;
  title: string;
  /** What is counted, in the singular. */
  unit: string;
  /** Where the counted things sit, to finish a phrase such as "255 options in a choice question". */
  where: string;
  /** The largest count the lab allows. The service has to take it. */
  allowed: number;
  /** One more than the limit in Microsoft's Azure Databricks reference. The service is expected to refuse it. Absent when the limit is only the lab's. */
  over?: number;
  /** Smaller counts to try, largest first, when the service refuses `allowed`. */
  fallback: readonly number[];
  /** The setting in the lab that holds the limit. */
  setting: string;
  ok: string;
  request: (count: number) => DecisionRequest;
}

const QUESTION_CHECK: CountCheck = {
  id: QUESTIONS_ID,
  title: QUESTIONS_TITLE,
  unit: 'question',
  where: 'in one request',
  allowed: LAB_LIMITS.maxQuestionsPerRequest,
  fallback: [32, 16],
  setting: 'LAB_LIMITS.maxQuestionsPerRequest',
  ok: `The service takes ${LAB_LIMITS.maxQuestionsPerRequest} questions in one request, the most the lab allows.`,
  request: (count) => ({
    state: SUSPICIOUS_ORDER,
    questions: Object.fromEntries(
      Array.from({ length: count }, (_, index) => [
        `q${index + 1}`,
        {
          type: 'noul' as const,
          instructions: `Question ${index + 1}: does the ${QUESTION_TOPICS[index % QUESTION_TOPICS.length] ?? 'order'} of this order show signs of fraud?`,
        },
      ]),
    ),
  }),
};

const OPTION_CHECK: CountCheck = {
  id: OPTIONS_ID,
  title: OPTIONS_TITLE,
  unit: 'option',
  where: 'in a choice question',
  allowed: LIMITS.choiceOptions.max,
  over: LIMITS.choiceOptions.max + 1,
  fallback: [128, 64],
  setting: 'LIMITS.choiceOptions.max',
  ok: `A choice question takes ${LIMITS.choiceOptions.max} options and refuses ${LIMITS.choiceOptions.max + 1}, matching the limit in Microsoft's Azure Databricks reference.`,
  request: (count) => ({
    state: SUSPICIOUS_ORDER,
    questions: {
      q: {
        type: 'choice',
        instructions: 'Which handling option fits this order best?',
        criteria: Object.fromEntries(
          Array.from({ length: count }, (_, index) => [
            `option_${String(index + 1).padStart(3, '0')}`,
            `Handling option ${index + 1}`,
          ]),
        ),
      },
    },
  }),
};

const LEVEL_CHECK: CountCheck = {
  id: LEVELS_ID,
  title: LEVELS_TITLE,
  unit: 'level',
  where: 'in a score question',
  allowed: LIMITS.scoreLevels.max,
  over: LIMITS.scoreLevels.max + 1,
  fallback: [8, 5],
  setting: 'LIMITS.scoreLevels.max',
  ok: `A score question takes ${LIMITS.scoreLevels.max} levels and refuses ${LIMITS.scoreLevels.max + 1}, matching the limit in Microsoft's Azure Databricks reference.`,
  request: (count) => ({
    state: SUSPICIOUS_ORDER,
    questions: {
      q: {
        type: 'score',
        instructions: 'How urgent is an investigation of this order?',
        criteria: Array.from({ length: count }, (_, index) => `Level ${index + 1}`),
      },
    },
  }),
};

/** Whether the answers to an accepted request fit the questions, as one sentence part, or null when they do. */
function answerProblem(outcome: Outcome, request: DecisionRequest): string | null {
  const result = parsedResult(outcome);
  if (!result) return 'the lab cannot read the answers.';
  const mismatches = checkAnswersAgainstRequest(request, result);
  const [first] = mismatches;
  if (first === undefined) return null;
  return `the answers do not fit the questions (${plural(mismatches.length, 'mismatch', 'mismatches')}), for example: ${clip(first, 120)}`;
}

async function runCountCheck(
  ctx: ProbeContext,
  key: QuestionKey,
  check: CountCheck,
): Promise<ProbeResult> {
  const details: string[] = [];
  const data: Record<string, unknown> = {};
  const findings: string[] = [];
  const advice: string[] = [];
  let unavailable = 0;
  const label = (count: number): string => `${plural(count, check.unit)} ${check.where}`;

  const attempt = async (count: number, expect: Expectation) => {
    const request = check.request(count);
    const outcome = await ctx.send(wireBody(request, ctx.deployment, key));
    const verdict = verdictOf(outcome);
    details.push(judgedLine(label(count), outcome, expect, ctx.scrub));
    data[`count${count}`] = { expected: expect, got: verdict, httpStatus: outcome.status };
    if (verdict === 'unavailable') unavailable += 1;
    return { outcome, verdict, request };
  };

  const top = await attempt(check.allowed, 'accepted');
  if (top.verdict === 'accepted') {
    const problem = answerProblem(top.outcome, top.request);
    if (problem) findings.push(`The service took ${label(check.allowed)}, but ${problem}`);
    if (check.over !== undefined && !stopped(ctx)) {
      const over = await attempt(check.over, 'rejected');
      if (over.verdict === 'accepted') {
        findings.push(
          `The service took ${label(check.over)}, more than the ${check.allowed} in Microsoft's Azure Databricks reference.`,
        );
        advice.push(
          `The lab keeps to ${check.allowed}, the figure in that reference. To allow more, raise ${check.setting} in ${LIMITS_FILE}.`,
        );
      }
    }
  } else if (top.verdict === 'rejected') {
    findings.push(`The service refused ${label(check.allowed)}, which the lab allows.`);
    let working: number | null = null;
    for (const count of check.fallback) {
      if (stopped(ctx)) break;
      const next = await attempt(count, null);
      if (next.verdict === 'accepted') {
        working = count;
        break;
      }
      if (next.verdict === 'unavailable') break;
    }
    findings.push(
      working === null
        ? 'No smaller count that was tried worked either.'
        : `The largest count that worked here was ${working}.`,
    );
    advice.push(
      `Lower ${check.setting} in ${LIMITS_FILE}${working === null ? '' : ` to ${working}`}, then run this check again.`,
    );
  }

  if (findings.length > 0) {
    return makeResult(check.id, check.title, 'differs', findings.join(' '), {
      details,
      advice,
      data,
    });
  }
  if (unavailable > 0) {
    return makeResult(
      check.id,
      check.title,
      'failed',
      'The check could not finish: a request got no usable answer.',
      {
        details,
        data,
      },
    );
  }
  return makeResult(check.id, check.title, 'ok', check.ok, { details, data });
}

/** One request with as many questions as the lab allows. */
export const runQuestionLimit = (ctx: ProbeContext, key: QuestionKey): Promise<ProbeResult> =>
  runCountCheck(ctx, key, QUESTION_CHECK);

/** A choice question with the most options the lab expects the service to take, and one more. */
export const runOptionLimit = (ctx: ProbeContext, key: QuestionKey): Promise<ProbeResult> =>
  runCountCheck(ctx, key, OPTION_CHECK);

/** A score question with the most levels the lab expects the service to take, and one more. */
export const runLevelLimit = (ctx: ProbeContext, key: QuestionKey): Promise<ProbeResult> =>
  runCountCheck(ctx, key, LEVEL_CHECK);
