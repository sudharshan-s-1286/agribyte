/** Thin dashboard controller & router. */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as service from './dashboard.service.js';

const empty = z.object({}).strict();

async function getSummary(req, res) {
  res.json({ success: true, data: await service.getSummary(req.user.role) });
}

async function getActivity(_req, res) {
  res.json({ success: true, data: await service.getActivity() });
}

export function createDashboardRouter() {
  const router = Router();
  router.get('/summary', authenticate, authorize('dashboard:read'), validate({ query: empty, params: empty }), asyncHandler(getSummary));
  router.get('/activity', authenticate, authorize('dashboard:activity'), validate({ query: empty, params: empty }), asyncHandler(getActivity));
  return router;
}
export default createDashboardRouter;
