import { matchTroubleshooting } from '@shared/index';
import type { QuestionKey } from '../../server/config';
import {
  BASELINE_ID,
  BASELINE_TITLE,
  NO_FACTS,
  QUESTION_KEY_ID,
  QUESTION_KEY_TITLE,
  runBaseline,
  runQuestionKey,
  type BaselineReport,
} from './baseline';
import { clip, counting, makeResult, skippedResult, stopped } from './helpers';
import { IMAGES_ID, IMAGES_TITLE, runImages } from './images';
import {
  CONTEXT_ID,
  CONTEXT_TITLE,
  LEVELS_ID,
  LEVELS_TITLE,
  OPTIONS_ID,
  OPTIONS_TITLE,
  QUESTIONS_ID,
  QUESTIONS_TITLE,
  runContextLimit,
  runLevelLimit,
  runOptionLimit,
  runQuestionLimit,
} from './limits';
import { scrubDeep } from './scrub';
import {
  ALL_TYPES_ID,
  ALL_TYPES_TITLE,
  CRITERIA_ID,
  CRITERIA_TITLE,
  ERRORS_ID,
  ERRORS_TITLE,
  runAllTypes,
  runCriteria,
  runErrorShapes,
} from './shapes';
import type { Outcome, ProbeContext, ProbeResult, SmokeFacts } from './types';

export interface ProbeOptions {
  /** Also run the size limit checks, which send a few larger requests. */
  limits: boolean;
}

export interface ProbeHooks {
  /** Called as a check begins, so a slow one does not look like a hang. */
  onStart?: (id: string, title: string) => void;
  /** Called as each check finishes, in the order the checks run. */
  onResult?: (result: ProbeResult) => void;
}

export interface ProbeRun {
  results: ProbeResult[];
  /** The question field the service accepted in the basic request, or null when it took neither. */
  workingKey: QuestionKey | null;
  /** The field the lab should put the question in, once it is known which one the service reads. */
  effectiveKey: QuestionKey | null;
  facts: SmokeFacts;
  accepted: QuestionKey[];
  read: QuestionKey[];
  /** The basic request worked, and its answer could be read. Everything else builds on that. */
  baselineWorks: boolean;
}

interface Check {
  id: string;
  title: string;
  run: (ctx: ProbeContext, key: QuestionKey, baseline: BaselineReport) => Promise<ProbeResult>;
}

const CHECKS: readonly Check[] = [
  { id: ALL_TYPES_ID, title: ALL_TYPES_TITLE, run: (ctx, key) => runAllTypes(ctx, key) },
  { id: CRITERIA_ID, title: CRITERIA_TITLE, run: (ctx, key) => runCriteria(ctx, key) },
  {
    id: IMAGES_ID,
    title: IMAGES_TITLE,
    run: (ctx, key, baseline) => runImages(ctx, key, baseline),
  },
  { id: ERRORS_ID, title: ERRORS_TITLE, run: (ctx, key) => runErrorShapes(ctx, key) },
];

const LIMIT_CHECKS: readonly Check[] = [
  {
    id: CONTEXT_ID,
    title: CONTEXT_TITLE,
    run: (ctx, key, baseline) => runContextLimit(ctx, key, baseline),
  },
  { id: QUESTIONS_ID, title: QUESTIONS_TITLE, run: (ctx, key) => runQuestionLimit(ctx, key) },
  { id: OPTIONS_ID, title: OPTIONS_TITLE, run: (ctx, key) => runOptionLimit(ctx, key) },
  { id: LEVELS_ID, title: LEVELS_TITLE, run: (ctx, key) => runLevelLimit(ctx, key) },
];

const BASELINE_FAILED = 'Not run, because the basic request did not work. Fix that first.';
const STOPPED_BEFORE = 'Stopped before this check ran.';
const STOPPED_DURING = 'Stopped before this check finished.';

/** What the lab's troubleshooting guide says about the error that stopped the basic request. */
function troubleshootingHints(failure: Outcome | null): string[] {
  const error = failure?.error;
  if (!error) return [];
  const entry = matchTroubleshooting(error);
  if (!entry) return [];
  const fix = entry.fixes[0];
  return [
    `${entry.title}${fix ? `: ${fix}` : '.'}`,
    `More help: the Deploy tab of the lab, #/deploy?topic=${entry.id}.`,
  ];
}

/**
 * Runs the checks one after another, because each builds on the one before and the service is a shared
 * resource. A check that throws is reported as failed; it never stops the run. Whatever a check says is
 * scrubbed once more here, so nothing that identifies the resource can leave this function.
 */
export async function runProbes(
  ctx: ProbeContext,
  options: ProbeOptions,
  hooks: ProbeHooks = {},
): Promise<ProbeRun> {
  const results: ProbeResult[] = [];

  const record = (result: ProbeResult): ProbeResult => {
    const clean = scrubDeep(result, ctx.scrub);
    results.push(clean);
    hooks.onResult?.(clean);
    return clean;
  };

  const step = async <T extends { result: ProbeResult }>(
    id: string,
    title: string,
    check: (counted: ProbeContext) => Promise<T>,
  ): Promise<{ value: T | null; result: ProbeResult }> => {
    if (stopped(ctx))
      return { value: null, result: record(skippedResult(id, title, STOPPED_BEFORE)) };
    hooks.onStart?.(id, title);
    const { ctx: counted, count } = counting(ctx);
    let value: T | null = null;
    let result: ProbeResult;
    try {
      value = await check(counted);
      result = value.result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result = {
        ...makeResult(
          id,
          title,
          'failed',
          `The check stopped on an error: ${clip(ctx.scrub(message), 160)}`,
        ),
      };
    }
    result = { ...result, requests: count() };
    // A request cut short by Ctrl+C looks like a failure; it says nothing about the service.
    if (stopped(ctx) && result.status !== 'ok') {
      return {
        value: null,
        result: record({ ...skippedResult(id, title, STOPPED_DURING), requests: count() }),
      };
    }
    return { value, result: record(result) };
  };

  const plain =
    (check: Check, key: QuestionKey, baseline: BaselineReport) =>
    async (counted: ProbeContext) => ({
      result: await check.run(counted, key, baseline),
    });

  const baselineStep = await step(BASELINE_ID, BASELINE_TITLE, async (counted) => {
    const report = await runBaseline(counted);
    if (report.readable) return report;
    const hints = troubleshootingHints(report.failure);
    if (hints.length === 0) return report;
    return { ...report, result: { ...report.result, advice: [...report.result.advice, ...hints] } };
  });
  const baseline = baselineStep.value;
  const baselineWorks =
    baseline !== null &&
    baseline.readable &&
    (baselineStep.result.status === 'ok' || baselineStep.result.status === 'differs');

  const later: readonly { id: string; title: string }[] = [
    { id: QUESTION_KEY_ID, title: QUESTION_KEY_TITLE },
    ...CHECKS,
    ...(options.limits ? LIMIT_CHECKS : []),
  ];

  if (baseline === null || !baselineWorks) {
    const reason = stopped(ctx) ? STOPPED_BEFORE : BASELINE_FAILED;
    for (const check of later) record(skippedResult(check.id, check.title, reason));
    return {
      results,
      workingKey: baseline?.workingKey ?? null,
      effectiveKey: null,
      facts: baseline?.facts ?? NO_FACTS,
      accepted: [],
      read: [],
      baselineWorks: false,
    };
  }

  const keyStep = await step(QUESTION_KEY_ID, QUESTION_KEY_TITLE, (counted) =>
    runQuestionKey(counted, baseline),
  );
  const effectiveKey = keyStep.value?.effectiveKey ?? baseline.workingKey ?? ctx.configuredKey;

  for (const check of [...CHECKS, ...(options.limits ? LIMIT_CHECKS : [])]) {
    await step(check.id, check.title, plain(check, effectiveKey, baseline));
  }

  return {
    results,
    workingKey: baseline.workingKey,
    effectiveKey,
    facts: baseline.facts,
    accepted: keyStep.value?.accepted ?? [],
    read: keyStep.value?.read ?? [],
    baselineWorks: true,
  };
}
