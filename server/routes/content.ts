import { Router } from 'express';
import { API_ROUTES } from '@shared/index';
import type { LabContext } from '../context';
import { sendFailure } from '../http';
import { toLabError } from '../lab-exception';

export function contentRoutes(ctx: LabContext): Router {
  const router = Router();

  router.get(API_ROUTES.scenarios, async (_req, res) => {
    res.json(await ctx.content.listScenarios());
  });

  router.get(API_ROUTES.datasets, async (_req, res) => {
    res.json(await ctx.content.listDatasets());
  });

  router.get(`${API_ROUTES.datasets}/:id`, async (req, res) => {
    try {
      res.json(await ctx.content.getDataset(String(req.params.id)));
    } catch (error) {
      sendFailure(res, toLabError(error));
    }
  });

  return router;
}
