import { Router } from 'express';
import {
  API_ROUTES,
  ConnectionInputSchema,
  labError,
  parseDecisionResponse,
  type ConnectionTestResponse,
  type DecisionRequest,
} from '@shared/index';
import type { LabContext } from '../context';
import type { ResolvedConnection } from '../connection';
import { parseControlBody, scrubError, sendFailure } from '../http';
import { toLabError } from '../lab-exception';
import { callUpstream, requestSignal } from '../upstream';

const PING_REQUEST: DecisionRequest = {
  state: 'Connection test',
  questions: { ping: { type: 'noul', instructions: 'Is this message a connection test?' } },
};

export function connectionRoutes(ctx: LabContext): Router {
  const router = Router();
  const store = ctx.state.connection;

  router.put(API_ROUTES.connection, (req, res) => {
    const parsed = parseControlBody(ConnectionInputSchema, req.body, 'connection settings');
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

  router.delete(API_ROUTES.connection, (_req, res) => {
    res.json(store.clear());
  });

  router.post(API_ROUTES.connectionTest, async (_req, res) => {
    const signal = requestSignal(ctx, res);
    let connection: ResolvedConnection;
    try {
      connection = store.resolve();
    } catch (error) {
      sendFailure(res, toLabError(error));
      return;
    }

    const outcome = await callUpstream(ctx, connection, PING_REQUEST, signal);
    if (!outcome.ok) {
      sendFailure(res, outcome.error);
      return;
    }
    const parsed = parseDecisionResponse(outcome.raw);
    if (!parsed.ok) {
      sendFailure(
        res,
        scrubError(
          labError(
            'invalid_response',
            'The service answered, but not in the shape the lab expects.',
            {
              hint: parsed.reason,
            },
          ),
          store.secrets(),
        ),
      );
      return;
    }
    const body: ConnectionTestResponse = {
      ok: true,
      connection: store.status(),
      latencyMs: outcome.upstreamMs,
      responseModel: parsed.result.model,
    };
    res.json(body);
  });

  return router;
}
