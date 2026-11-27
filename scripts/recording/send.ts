import { checkAnswersAgainstRequest, parseDecisionResponse } from '@shared/index';
import type { LabContext } from '../../server/context';
import type { ResolvedConnection } from '../../server/connection';
import { callUpstream } from '../../server/upstream';
import type { CaptureInput } from './capture';

/**
 * Sends a request the way the lab's own Decide route does: same wire body, retries and limits. A recording
 * keeps the service's answer exactly as it came back, so Recorded mode replays what Live mode would show.
 */
export function makeSender(ctx: LabContext, connection: ResolvedConnection): CaptureInput['send'] {
  return async (request, signal) => {
    const outcome = await callUpstream(ctx, connection, request, signal);
    if (!outcome.ok) {
      const { code, message, hint } = outcome.error;
      return { ok: false, code, message: hint ? `${message} ${hint}` : message };
    }
    const parsed = parseDecisionResponse(outcome.raw);
    if (!parsed.ok) {
      return {
        ok: false,
        code: 'invalid_response',
        message: `The service answered, but not in the shape the lab expects. ${parsed.reason}`,
      };
    }
    return {
      ok: true,
      raw: outcome.raw,
      upstreamMs: outcome.upstreamMs,
      responseModel: parsed.result.model,
      warnings: [...parsed.warnings, ...checkAnswersAgainstRequest(request, parsed.result)],
    };
  };
}
