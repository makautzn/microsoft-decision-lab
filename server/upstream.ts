import type { Response } from 'express';
import { labError, toWireBody, type DecisionRequest, type LabError } from '@shared/index';
import type { ResolvedConnection } from './connection';
import type { LabContext } from './context';
import { callDecision } from './decision-client';
import { scrubError } from './http';
import { toLabError } from './lab-exception';

export interface UpstreamTiming {
  attempts: number;
  upstreamMs: number;
  queuedMs: number;
}

export type UpstreamResult =
  ({ ok: true; raw: unknown } & UpstreamTiming) | ({ ok: false; error: LabError } & UpstreamTiming);

/**
 * Aborts when the browser goes away before the response is complete (so the service call is not kept
 * running for nobody) or when the app is closed.
 */
export function requestSignal(ctx: LabContext, res: Response): AbortSignal {
  const controller = new AbortController();
  ctx.inFlight.add(controller);
  res.on('close', () => {
    ctx.inFlight.delete(controller);
    if (!res.writableFinished) controller.abort();
  });
  return controller.signal;
}

/** Sends one request to the Decision service through the shared concurrency limit. Never throws. */
export async function callUpstream(
  ctx: LabContext,
  connection: ResolvedConnection,
  request: DecisionRequest,
  signal: AbortSignal,
): Promise<UpstreamResult> {
  const { connection: store, limiter } = ctx.state;
  const failure = (error: LabError, timing: Partial<UpstreamTiming> = {}): UpstreamResult => ({
    ok: false,
    error: scrubError(error, store.secrets()),
    attempts: timing.attempts ?? 0,
    upstreamMs: timing.upstreamMs ?? 0,
    queuedMs: timing.queuedMs ?? 0,
  });

  const body = toWireBody(request, connection.deployment, {
    questionKey: ctx.config.questionKey,
    pruneUnusedAssets: true,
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
    const { value: outcome, queuedMs } = await limiter.run(
      () =>
        callDecision({
          url: connection.url,
          headers,
          body,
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
    if (outcome.ok) return { ok: true, raw: outcome.raw, ...timing };
    if (outcome.error.code === 'unauthorized') store.invalidateAuth();
    return failure(outcome.error, timing);
  } catch (error) {
    return failure(toLabError(error));
  }
}
