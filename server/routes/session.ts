import { Router } from 'express';
import {
  API_ROUTES,
  LAB_LIMITS,
  LAB_NAME,
  LAB_VERSION,
  LIMITS,
  ModeInputSchema,
  RecordingInputSchema,
  type SessionInfo,
} from '@shared/index';
import type { LabContext } from '../context';
import { parseControlBody, sendFailure } from '../http';

export function buildSessionInfo(ctx: LabContext): SessionInfo {
  const { state, config } = ctx;
  const counts = state.recordings.counts();
  return {
    token: state.token,
    mode: state.mode,
    recording: {
      enabled: state.recordingEnabled,
      recordedCount: counts.user,
      sampleCount: counts.samples,
    },
    connection: state.connection.status(),
    app: { name: LAB_NAME, version: LAB_VERSION },
    limits: { service: LIMITS, lab: LAB_LIMITS },
    features: { hybridLlm: state.llm.status().configured },
    wire: { questionKey: config.questionKey },
    server: { maxConcurrency: config.maxConcurrency, upstreamTimeoutMs: config.upstreamTimeoutMs },
  };
}

export function sessionRoutes(ctx: LabContext): Router {
  const router = Router();

  router.get(API_ROUTES.health, (_req, res) => {
    res.json({ ok: true, name: LAB_NAME });
  });

  router.get(API_ROUTES.session, (_req, res) => {
    res.json(buildSessionInfo(ctx));
  });

  router.put(API_ROUTES.mode, (req, res) => {
    const parsed = parseControlBody(ModeInputSchema, req.body, 'mode setting');
    if (!parsed.ok) {
      sendFailure(res, parsed.error);
      return;
    }
    ctx.state.mode = parsed.value.mode;
    res.json(buildSessionInfo(ctx));
  });

  router.post(API_ROUTES.recording, (req, res) => {
    const parsed = parseControlBody(RecordingInputSchema, req.body, 'recording setting');
    if (!parsed.ok) {
      sendFailure(res, parsed.error);
      return;
    }
    ctx.state.recordingEnabled = parsed.value.enabled;
    res.json(buildSessionInfo(ctx));
  });

  router.delete(API_ROUTES.recording, (_req, res) => {
    ctx.state.recordings.clearUser();
    res.json(buildSessionInfo(ctx));
  });

  return router;
}
