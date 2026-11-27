import { parseDecisionResponse } from '@shared/index';
import type { QuestionKey } from '../../server/config';
import {
  FRAUD_QUESTION,
  LEGIT_QUESTION,
  ROUTINE_ORDER,
  SUSPICIOUS_ORDER,
  noulBody,
  otherKey,
} from './bodies';
import {
  describeOutcome,
  makeResult,
  median,
  noulProbability,
  plural,
  round,
  shapeOf,
  stopped,
  verdictOf,
} from './helpers';
import type { Outcome, ProbeContext, ProbeResult, SmokeFacts } from './types';

export const BASELINE_ID = 'baseline';
export const BASELINE_TITLE = 'Basic request';
export const QUESTION_KEY_ID = 'question-key';
export const QUESTION_KEY_TITLE = 'Question field';

/** How many times the same request is sent, to see how much an answer moves when nothing changes. */
const REPEATS = 5;

export const keyAdvice = (key: QuestionKey): string =>
  `Set DECISION_QUESTION_KEY=${key} in .env (or in your environment) and restart the lab.`;

/** Missing usage changes what the lab can show, not whether an answer can be read, so it gets its own line. */
export const isUsageWarning = (warning: string): boolean =>
  /token usage|input token count/i.test(warning);

export const NO_FACTS: SmokeFacts = {
  responseModel: null,
  responseModelIsDeployment: null,
  usageReported: null,
  requestIdHeader: null,
};

export interface BaselineReport {
  result: ProbeResult;
  /** The question field the service accepted, or null when it accepted neither. */
  workingKey: QuestionKey | null;
  /** The widest gap between repeats of one request: how far an answer moves with nothing changed. */
  spread: number;
  facts: SmokeFacts;
  /** Input tokens of the request without images, when the service reports usage. */
  inputTokens: number | null;
  /** Question fields the service refused with HTTP 400 or 422. */
  rejectedKeys: QuestionKey[];
  /** The service answered and the lab could read the answer, so later checks have something to compare. */
  readable: boolean;
  /** The request that stopped the baseline, for the hint about what to fix. */
  failure: Outcome | null;
}

function failedBaseline(
  ctx: ProbeContext,
  failure: Outcome,
  rejectedKeys: QuestionKey[],
  details: string[],
): BaselineReport {
  const refusedBoth = rejectedKeys.length === 2;
  return {
    result: makeResult(
      BASELINE_ID,
      BASELINE_TITLE,
      'failed',
      refusedBoth
        ? 'The service refused the request with both names for the question field.'
        : `The first request did not work: ${describeOutcome(failure, ctx.scrub)}`,
      {
        details,
        data: {
          configuredKey: ctx.configuredKey,
          rejectedKeys,
          httpStatus: failure.status,
          labCode: failure.error?.code ?? null,
        },
      },
    ),
    workingKey: null,
    spread: 0,
    facts: NO_FACTS,
    inputTokens: null,
    rejectedKeys,
    readable: false,
    failure,
  };
}

/**
 * One yes/no question about an order that has several warning signs, sent five times. It answers: does the
 * request work at all, with which field for the question, how fast, how steady, and what the service reports.
 */
export async function runBaseline(ctx: ProbeContext): Promise<BaselineReport> {
  const describe = (outcome: Outcome): string => describeOutcome(outcome, ctx.scrub);
  const send = (key: QuestionKey): Promise<Outcome> =>
    ctx.send(noulBody(ctx.deployment, key, SUSPICIOUS_ORDER, FRAUD_QUESTION));
  const rejectedKeys: QuestionKey[] = [];

  let key = ctx.configuredKey;
  let first = await send(key);
  if (!first.ok) {
    if (verdictOf(first) !== 'rejected' || stopped(ctx)) {
      return failedBaseline(ctx, first, rejectedKeys, [describe(first)]);
    }
    // A validation error may mean the service wants the other name for the question field.
    rejectedKeys.push(key);
    const alternate = otherKey(key);
    const second = await send(alternate);
    if (!second.ok) {
      if (verdictOf(second) === 'rejected') rejectedKeys.push(alternate);
      return failedBaseline(ctx, first, rejectedKeys, [
        `With "${key}": ${describe(first)}`,
        `With "${alternate}": ${describe(second)}`,
      ]);
    }
    key = alternate;
    first = second;
  }

  const outcomes: Outcome[] = [first];
  for (let index = 1; index < REPEATS && !stopped(ctx); index += 1) outcomes.push(await send(key));

  const answered = outcomes.filter((outcome) => outcome.ok);
  const failedRepeats = outcomes.filter((outcome) => !outcome.ok);
  const probabilities: number[] = [];
  const warnings = new Set<string>();
  let model: string | null = null;
  let usageReported = false;
  let requestIdHeader = false;
  let inputTokens: number | null = null;
  let unreadable: { reason: string; shape: string } | null = null;

  for (const outcome of answered) {
    if (outcome.requestId) requestIdHeader = true;
    const parsed = parseDecisionResponse(outcome.raw);
    if (!parsed.ok) {
      unreadable ??= { reason: parsed.reason, shape: shapeOf(outcome.raw) };
      continue;
    }
    for (const warning of parsed.warnings) warnings.add(warning);
    const answer = parsed.result.answers.q;
    if (answer?.type === 'noul') probabilities.push(answer.probability);
    else warnings.add('The answer named "q" is not a yes/no answer.');
    model ??= parsed.result.model;
    if (parsed.result.usage) {
      usageReported = true;
      inputTokens ??= parsed.result.usage.inputTokens;
    }
  }

  const latencies = answered.map((outcome) => outcome.ms);
  const spread =
    probabilities.length > 1 ? Math.max(...probabilities) - Math.min(...probabilities) : 0;
  const sameAsDeployment =
    model === null ? null : model.toLowerCase() === ctx.deployment.toLowerCase();
  const shownModel =
    model === null || sameAsDeployment ? null : ctx.scrub(model) === model ? model : '[redacted]';
  const facts: SmokeFacts = {
    responseModel: shownModel,
    responseModelIsDeployment: sameAsDeployment,
    usageReported,
    requestIdHeader,
  };

  if (probabilities.length === 0) {
    return {
      result: makeResult(
        BASELINE_ID,
        BASELINE_TITLE,
        'failed',
        'The service answered, but the lab cannot read the answer.',
        {
          details: [
            unreadable ? unreadable.reason : 'The answer named "q" is not a yes/no answer.',
            ...(unreadable ? [`Shape of the answer: ${unreadable.shape}`] : []),
          ],
          advice: [
            'Compare the answer with what shared/decision/parse.ts reads, and update the parser to match.',
          ],
          data: { questionKey: key, shape: unreadable?.shape ?? null },
        },
      ),
      workingKey: key,
      spread: 0,
      facts,
      inputTokens,
      rejectedKeys,
      readable: false,
      failure: null,
    };
  }

  const timing = `median ${Math.round(median(latencies))} ms (${Math.round(Math.min(...latencies))} to ${Math.round(Math.max(...latencies))})`;
  const steadiness =
    probabilities.length < 2
      ? ''
      : spread === 0
        ? ' The same request gave the same answer every time.'
        : ` The same request moved by up to ${round(spread, 3)} between repeats.`;
  const details: string[] = [
    `Latency per request: ${latencies.map((ms) => Math.round(ms)).join(', ')} ms.`,
  ];
  if (model !== null) {
    details.push(
      sameAsDeployment
        ? 'The answer names the deployment as its model.'
        : `The answer names the model "${shownModel ?? ''}", which is not the deployment name.`,
    );
  }
  details.push(
    usageReported
      ? 'The response reports token usage, so the lab shows measured token counts.'
      : "The response reports no token usage, so the lab's token counts and costs are estimates.",
  );
  details.push(
    requestIdHeader
      ? 'The response carries a request id header.'
      : 'The response carries no request id header, so errors show no id to quote to support.',
  );
  const lines = [...warnings].filter((warning) => !isUsageWarning(warning));
  for (const warning of lines) details.push(`The lab reported: ${warning}`);
  if (failedRepeats.length > 0) {
    details.push(
      `${plural(failedRepeats.length, 'request')} did not answer: ${describe(failedRepeats[0] ?? first)}`,
    );
  }

  const advice: string[] = [];
  const differences: string[] = [];
  if (key !== ctx.configuredKey) {
    differences.push(
      `The service refused "${ctx.configuredKey}" and accepted "${key}" for the question field.`,
    );
    advice.push(keyAdvice(key));
  }
  if (lines.length > 0) differences.push('The lab had to adjust to the answer.');
  if (!usageReported) differences.push('No token usage was reported.');
  if (failedRepeats.length > 0)
    differences.push(`${answered.length} of ${outcomes.length} requests answered.`);

  const status = differences.length === 0 ? 'ok' : 'differs';
  const summary =
    status === 'ok'
      ? `${answered.length} of ${outcomes.length} requests answered, ${timing}.${steadiness}`
      : `${differences.join(' ')} Timing: ${timing}.${steadiness}`;

  return {
    result: makeResult(BASELINE_ID, BASELINE_TITLE, status, summary, {
      details,
      advice,
      data: {
        configuredKey: ctx.configuredKey,
        questionKey: key,
        rejectedKeys,
        requestsAnswered: answered.length,
        requestsSent: outcomes.length,
        latencyMs: {
          median: Math.round(median(latencies)),
          min: Math.round(Math.min(...latencies)),
          max: Math.round(Math.max(...latencies)),
        },
        probabilitySpread: round(spread, 4),
        warnings: lines,
      },
    }),
    workingKey: key,
    spread,
    facts,
    inputTokens,
    rejectedKeys,
    readable: true,
    failure: null,
  };
}

type Reading = 'read' | 'ignored' | 'rejected' | 'error';

interface KeyReading {
  key: QuestionKey;
  reading: Reading;
  line: string;
}

export interface QuestionKeyReport {
  result: ProbeResult;
  /** The field the lab should put the question in: the one the service reads, else the one it accepts. */
  effectiveKey: QuestionKey;
  accepted: QuestionKey[];
  read: QuestionKey[];
}

/**
 * Puts a question and its opposite to the same ordinary order. A service that reads the text answers the two
 * differently; one that ignores the field answers both the same. Done for each of the two field names.
 */
async function readKey(
  ctx: ProbeContext,
  key: QuestionKey,
  spread: number,
  skip: boolean,
): Promise<KeyReading> {
  if (skip) return { key, reading: 'rejected', line: `"${key}": refused in the basic request.` };
  const ask = (text: string): Promise<Outcome> =>
    ctx.send(noulBody(ctx.deployment, key, ROUTINE_ORDER, text));

  const fraud = await ask(FRAUD_QUESTION);
  if (!fraud.ok) {
    return {
      key,
      reading: verdictOf(fraud) === 'rejected' ? 'rejected' : 'error',
      line: `"${key}": ${describeOutcome(fraud, ctx.scrub)}`,
    };
  }
  const legit = stopped(ctx) ? null : await ask(LEGIT_QUESTION);
  if (legit === null || !legit.ok) {
    return {
      key,
      reading: legit !== null && verdictOf(legit) === 'rejected' ? 'rejected' : 'error',
      line: `"${key}": ${legit === null ? 'stopped before the second request.' : describeOutcome(legit, ctx.scrub)}`,
    };
  }
  const pFraud = noulProbability(fraud);
  const pLegit = noulProbability(legit);
  if (pFraud === null || pLegit === null) {
    return { key, reading: 'error', line: `"${key}": the answer could not be read.` };
  }
  const gap = Math.abs(pFraud - pLegit);
  const reads = gap > Math.max(0.02, 2 * spread);
  return {
    key,
    reading: reads ? 'read' : 'ignored',
    line: reads
      ? `"${key}": the answer follows the question (${round(pFraud, 2)} for the fraud question, ${round(pLegit, 2)} for its opposite).`
      : `"${key}": accepted, but the answer did not change when the question was reversed (${round(pFraud, 2)} and ${round(pLegit, 2)}).`,
  };
}

export async function runQuestionKey(
  ctx: ProbeContext,
  baseline: BaselineReport,
): Promise<QuestionKeyReport> {
  const keys: QuestionKey[] = [ctx.configuredKey, otherKey(ctx.configuredKey)];
  const readings: KeyReading[] = [];
  for (const key of keys) {
    if (stopped(ctx)) break;
    readings.push(await readKey(ctx, key, baseline.spread, baseline.rejectedKeys.includes(key)));
  }

  const read = readings.filter((entry) => entry.reading === 'read').map((entry) => entry.key);
  const accepted = readings
    .filter((entry) => entry.reading === 'read' || entry.reading === 'ignored')
    .map((entry) => entry.key);
  const effectiveKey = read.includes(ctx.configuredKey)
    ? ctx.configuredKey
    : (read[0] ?? baseline.workingKey ?? ctx.configuredKey);
  const configured = readings.find((entry) => entry.key === ctx.configuredKey);
  const alternate = otherKey(ctx.configuredKey);

  let status: ProbeResult['status'];
  let summary: string;
  const advice: string[] = [];
  if (configured?.reading === 'read') {
    status = 'ok';
    const other = readings.find((entry) => entry.key === alternate);
    summary = `The service reads the question text in "${ctx.configuredKey}".${
      other?.reading === 'read' ? ` It reads "${alternate}" as well.` : ''
    }`;
  } else if (read.length > 0) {
    status = 'differs';
    summary = `The service reads the question text in "${effectiveKey}", not in "${ctx.configuredKey}".`;
    advice.push(keyAdvice(effectiveKey));
  } else if (
    readings.length > 0 &&
    readings.every((entry) => entry.reading === 'error' || entry.reading === 'rejected')
  ) {
    status = 'failed';
    summary = 'The check could not finish: no request with a reversed question was answered.';
  } else {
    status = 'differs';
    summary =
      'The answer did not change when the question was reversed, with either name for the field.';
    advice.push(
      'Check that the deployment is Microsoft-Decision-1.1 and compare the request with the Learn article (Playground, Request tab).',
    );
  }

  return {
    result: makeResult(QUESTION_KEY_ID, QUESTION_KEY_TITLE, status, summary, {
      details: readings.map((entry) => entry.line),
      advice,
      data: { configured: ctx.configuredKey, accepted, read },
    }),
    effectiveKey,
    accepted,
    read,
  };
}
