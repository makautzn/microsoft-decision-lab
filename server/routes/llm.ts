import { Router } from 'express';
import {
  LLM_ROUTES,
  LlmConnectionInputSchema,
  LlmRequestSchema,
  labError,
  type CallTiming,
  type ConnectionTestResponse,
  type LabError,
  type LlmRequest,
  type LlmSuccess,
} from '@shared/index';
import type { ResolvedConnection } from '../connection';
import type { LabContext } from '../context';
import { parseControlBody, scrubError, sendFailure } from '../http';
import { toLabError } from '../lab-exception';
import { callChat, type ChatReply } from '../llm-client';
import { requestSignal } from '../upstream';

const RECORDED_HINT =
  'Recorded mode replays Decision answers only. Switch to Live to use the chat model.';

/** Reasoning models need room to think before they answer, so this is more than a one word reply needs. */
const PING_REQUEST: LlmRequest = {
  messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
  maxOutputTokens: 256,
};

interface LlmTiming {
  attempts: number;
  upstreamMs: number;
  queuedMs: number;
}

type LlmCall =
  ({ ok: true; reply: ChatReply } & LlmTiming) | ({ ok: false; error: LabError } & LlmTiming);

const elapsedMs = (startedAt: number): number => Math.round(performance.now() - startedAt);

const recordedModeFailure = (): LabError =>
  labError('not_configured', 'The chat model is only available in Live mode.', {
    hint: RECORDED_HINT,
  });

/** Sends one request to the chat model through its own concurrency limit. Never throws. */
async function callLlm(
  ctx: LabContext,
  connection: ResolvedConnection,
  request: LlmRequest,
  signal: AbortSignal,
): Promise<LlmCall> {
  const failure = (error: LabError, timing: Partial<LlmTiming> = {}): LlmCall => ({
    ok: false,
    error: scrubError(error, ctx.allSecrets()),
    attempts: timing.attempts ?? 0,
    upstreamMs: timing.upstreamMs ?? 0,
    queuedMs: timing.queuedMs ?? 0,
  });

  let headers: Record<string, string>;
  try {
    headers = await connection.authHeaders();
  } catch (error) {
    return failure(toLabError(error));
  }
  if (signal.aborted)
    return failure(labError('cancelled', 'The request was cancelled before it started.'));

  try {
    // One permit covers the whole call, including a retry without an unsupported parameter.
    const { value: outcome, queuedMs } = await ctx.state.llmLimiter.run(
      () =>
        callChat({
          url: connection.url,
          headers,
          deployment: connection.deployment,
          request,
          signal,
          timeoutMs: ctx.config.upstreamTimeoutMs,
          retry: ctx.config.retry,
          ...(ctx.fetchImpl ? { fetchImpl: ctx.fetchImpl } : {}),
          ...(ctx.sleep ? { sleep: ctx.sleep } : {}),
          ...(ctx.random ? { random: ctx.random } : {}),
        }),
      signal,
    );
    const timing = { attempts: outcome.attempts, upstreamMs: outcome.upstreamMs, queuedMs };
    if (outcome.ok) return { ok: true, reply: outcome.reply, ...timing };
    if (outcome.error.code === 'unauthorized') ctx.state.llm.invalidateAuth();
    return failure(outcome.error, timing);
  } catch (error) {
    return failure(toLabError(error));
  }
}

/** The chat model is a Live mode feature: it is never recorded or replayed. */
function resolveLive(
  ctx: LabContext,
): { ok: true; connection: ResolvedConnection } | { ok: false; error: LabError } {
  if (ctx.state.mode === 'recorded') return { ok: false, error: recordedModeFailure() };
  try {
    return { ok: true, connection: ctx.state.llm.resolve() };
  } catch (error) {
    return { ok: false, error: toLabError(error) };
  }
}

export function llmRoutes(ctx: LabContext): Router {
  const router = Router();
  const store = ctx.state.llm;

  router.get(LLM_ROUTES.connection, (_req, res) => {
    res.json(store.status());
  });

  router.put(LLM_ROUTES.connection, (req, res) => {
    const parsed = parseControlBody(
      LlmConnectionInputSchema,
      req.body,
      'chat model connection settings',
    );
    if (!parsed.ok) {
      sendFailure(res, parsed.error);
      return;
    }
    const result = store.set(parsed.value);
    if (!result.ok) {
      sendFailure(res, result.error);
      return;
    }
    res.json(result.status);
  });

  router.delete(LLM_ROUTES.connection, (_req, res) => {
    res.json(store.clear());
  });

  router.post(LLM_ROUTES.connectionTest, async (_req, res) => {
    const signal = requestSignal(ctx, res);
    const live = resolveLive(ctx);
    if (!live.ok) {
      sendFailure(res, live.error);
      return;
    }

    const outcome = await callLlm(ctx, live.connection, PING_REQUEST, signal);
    if (!outcome.ok) {
      sendFailure(res, outcome.error);
      return;
    }
    const body: ConnectionTestResponse = {
      ok: true,
      connection: store.status(),
      latencyMs: outcome.upstreamMs,
      responseModel: outcome.reply.responseModel,
    };
    res.json(body);
  });

  router.post(LLM_ROUTES.respond, async (req, res) => {
    const startedAt = performance.now();
    const parsed = parseControlBody(LlmRequestSchema, req.body, 'chat request');
    if (!parsed.ok) {
      sendFailure(res, parsed.error);
      return;
    }
    const live = resolveLive(ctx);
    if (!live.ok) {
      sendFailure(res, live.error);
      return;
    }

    const outcome = await callLlm(ctx, live.connection, parsed.value, requestSignal(ctx, res));
    if (!outcome.ok) {
      sendFailure(res, outcome.error);
      return;
    }
    const { reply } = outcome;
    const timing: CallTiming = {
      upstreamMs: outcome.upstreamMs,
      totalMs: elapsedMs(startedAt),
      attempts: outcome.attempts,
      queuedMs: outcome.queuedMs,
    };
    const body: LlmSuccess = {
      ok: true,
      text: reply.text,
      json: reply.json,
      usage: reply.usage,
      timing,
      model: { deployment: live.connection.deployment, responseModel: reply.responseModel },
      finishReason: reply.finishReason,
      warnings: reply.warnings,
    };
    res.json(body);
  });

  return router;
}
