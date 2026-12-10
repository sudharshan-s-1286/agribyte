/** Routes for the three MVP reports (`/api/reports`). */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import { BATCH_STATUSES, OBJECT_ID_REGEX } from '../../config/constants.js';
import * as service from './reports.service.js';

const empty = z.object({}).strict();
const dateKey = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/);
const objectId = z.string().trim().regex(OBJECT_ID_REGEX);

const invQuery = z.object({ lowStock: z.enum(['true', 'false']).optional() }).strict();
const prodQuery = z.object({ status: z.enum(BATCH_STATUSES).optional() }).strict();
const wageQuery = z.object({ from: dateKey.optional(), to: dateKey.optional(), artisanId: objectId.optional() }).strict();

export function createReportsRouter() {
  const router = Router();
  router.get('/inventory-status', authenticate, authorize('reports:inventory'), validate({ query: invQuery, params: empty }), asyncHandler(async (req, res) => {
    res.json({ success: true, data: await service.getInventoryStatusReport(req.query) });
  }));
  router.get('/production-summary', authenticate, authorize('reports:production'), validate({ query: prodQuery, params: empty }), asyncHandler(async (req, res) => {
    res.json({ success: true, data: await service.getProductionSummaryReport(req.query) });
  }));
  router.get('/wage-payment-statement', authenticate, authorize('reports:wages'), validate({ query: wageQuery, params: empty }), asyncHandler(async (req, res) => {
    res.json({ success: true, data: await service.getWagePaymentStatementReport(req.query) });
  }));
  return router;
}
export default createReportsRouter;
