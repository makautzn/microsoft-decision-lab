import { Router } from 'express';
import {
  API_ROUTES,
  DecideMetaSchema,
  LAB_LIMITS,
  checkAnswersAgainstRequest,
  checkDecisionRequest,
  hasErrors,
  labError,
  parseDecisionResponse,
  truncate,
  type DecideMeta,
  type DecideSuccess,
  type DecisionRequest,
  type LabError,
  type ValidationIssue,
} from '@shared/index';
import type { ResolvedConnection } from '../connection';
import type { LabContext } from '../context';
import {
  invalidRequest,
  isPlainObject,
  notAnObject,
  scrubError,
  sendFailure,
  zodToIssues,
} from '../http';
import { toLabError } from '../lab-exception';
import { callUpstream, requestSignal } from '../upstream';

type Outcome = { ok: true; body: DecideSuccess } | { ok: false; error: LabError };

const elapsedMs = (startedAt: number): number => Math.round(performance.now() - startedAt);

function readRequest(
  body: unknown,
):
  | { ok: true; request: DecisionRequest; meta: DecideMeta | undefined }
  | { ok: false; error: LabError } {
  if (!isPlainObject(body)) return { ok: false, error: notAnObject('request') };

  const { meta: rawMeta, ...rest } = body;
  const issues: ValidationIssue[] = [];
  let meta: DecideMeta | undefined;
  if (rawMeta !== undefined) {
    const parsed = DecideMetaSchema.safeParse(rawMeta);
    if (parsed.success) meta = parsed.data;
    else {
      for (const issue of zodToIssues(parsed.error)) {
        issues.push({ ...issue, path: issue.path ? `meta.${issue.path}` : 'meta' });
      }
    }
  }

  const check = checkDecisionRequest(rest);
  issues.push(...check.issues);
  const questionCount = check.request ? Object.keys(check.request.questions).length : 0;
  if (questionCount > LAB_LIMITS.maxQuestionsPerRequest) {
    issues.push({
      severity: 'error',
      code: 'questions.too_many',
      path: 'questions',
      message: `${questionCount} questions were sent; the lab accepts at most ${LAB_LIMITS.maxQuestionsPerRequest} per request.`,
      fix: 'Split the questions across several requests.',
    });
  }
  if (!check.request || hasErrors(issues)) {
    return {
      ok: false,
      error: invalidRequest(
        'The request has problems the Decision service would reject.',
        issues,
        'Fix the listed problems and send it again.',
      ),
    };
  }
  return { ok: true, request: check.request, meta };
}

function replay(
  ctx: LabContext,
  request: DecisionRequest,
  key: string,
  startedAt: number,
): Outcome {
  const entry = ctx.state.recordings.lookup(key);
  if (!entry) {
    return {
      ok: false,
      error: labError('recording_miss', 'There is no recorded answer for this exact request.', {
        hint: 'Recorded mode only replays requests captured earlier, so any edit needs Live mode. In Live mode, turn recording on to capture new answers for next time.',
      }),
    };
  }
  const parsed = parseDecisionResponse(entry.raw);
  if (!parsed.ok) {
    return {
      ok: false,
      error: labError(
        'invalid_response',
        'The recorded answer is not in a shape the lab can read.',
        {
          hint: `${parsed.reason} Re-record it in Live mode, or clear your recordings.`,
        },
      ),
    };
  }
  return {
    ok: true,
    body: {
      ok: true,
      source: 'recorded',
      recordedAt: entry.recordedAt,
      recordedUpstreamMs: entry.upstreamMs,
      timing: { upstreamMs: null, totalMs: elapsedMs(startedAt), attempts: 0 },
      raw: entry.raw,
      result: parsed.result,
      model: {
        deployment: ctx.state.connection.status().deployment ?? 'recorded',
        responseModel: entry.responseModel ?? parsed.result.model,
      },
      warnings: [...parsed.warnings, ...checkAnswersAgainstRequest(request, parsed.result)],
    },
  };
}

async function callLive(
  ctx: LabContext,
  connection: ResolvedConnection,
  request: DecisionRequest,
  key: string,
  meta: DecideMeta | undefined,
  signal: AbortSignal,
  startedAt: number,
): Promise<Outcome> {
  const outcome = await callUpstream(ctx, connection, request, signal);
  if (!outcome.ok) return { ok: false, error: outcome.error };

  const parsed = parseDecisionResponse(outcome.raw);
  if (!parsed.ok) {
    return {
      ok: false,
      error: scrubError(
        labError(
          'invalid_response',
          'The service answered, but not in the shape the lab expects.',
          {
            hint: parsed.reason,
            detail: truncate(JSON.stringify(outcome.raw) ?? '', 1000),
            attempts: outcome.attempts,
          },
        ),
        ctx.state.connection.secrets(),
      ),
    };
  }

  const warnings = [...parsed.warnings, ...checkAnswersAgainstRequest(request, parsed.result)];
  if (ctx.state.recordingEnabled) {
    try {
      ctx.state.recordings.record({
        v: 1,
        key,
        recordedAt: new Date(ctx.now()).toISOString(),
        upstreamMs: outcome.upstreamMs,
        responseModel: parsed.result.model,
        raw: outcome.raw,
        ...(meta && Object.keys(meta).length > 0 ? { meta } : {}),
      });
    } catch (error) {
      ctx.logger.warn(
        `Could not save a recording: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      warnings.push(
        'The answer could not be saved to your recordings, so it will not be available in Recorded mode.',
      );
    }
  }

  return {
    ok: true,
    body: {
      ok: true,
      source: 'live',
      timing: {
        upstreamMs: outcome.upstreamMs,
        totalMs: elapsedMs(startedAt),
        attempts: outcome.attempts,
        queuedMs: outcome.queuedMs,
      },
      raw: outcome.raw,
      result: parsed.result,
      model: { deployment: connection.deployment, responseModel: parsed.result.model },
      warnings,
    },
  };
}

export function decideRoutes(ctx: LabContext): Router {
  const router = Router();

  router.post(API_ROUTES.decide, async (req, res) => {
    const startedAt = performance.now();
    const read = readRequest(req.body);
    if (!read.ok) {
      sendFailure(res, read.error);
      return;
    }
    const { request, meta } = read;
    const key = ctx.state.recordings.requestKey(request);

    let outcome: Outcome;
    if (ctx.state.mode === 'recorded') {
      outcome = replay(ctx, request, key, startedAt);
    } else {
      let connection: ResolvedConnection;
      try {
        connection = ctx.state.connection.resolve();
      } catch (error) {
        sendFailure(res, toLabError(error));
        return;
      }
      outcome = await callLive(
        ctx,
        connection,
        request,
        key,
        meta,
        requestSignal(ctx, res),
        startedAt,
      );
    }

    if (outcome.ok) res.json(outcome.body);
    else sendFailure(res, outcome.error);
  });

  return router;
}
