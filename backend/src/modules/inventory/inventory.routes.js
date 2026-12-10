/** Inventory read-only ledger + reconciliation. `/api/inventory`. */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import { STOCK_MOVEMENT_TYPES } from '../../config/constants.js';
import * as controller from './inventory.controller.js';
import { objectId } from './materials.validator.js';

const emptyParams = z.object({}).strict();
const reconcileQuerySchema = z.object({ materialId: objectId.optional() }).strict();

const movementsQuerySchema = z.object({
  materialId: objectId.optional(),
  type: z.enum(STOCK_MOVEMENT_TYPES).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
  status: z.string().trim().max(50).optional(), // accepted list convention; movements have no separate status
  sort: z.string().trim().max(50).optional(),
}).strict();

export function createInventoryRouter() {
  const router = Router();
  router.get('/reconcile', authenticate, authorize('stock:adjust'), validate({ query: reconcileQuerySchema, params: emptyParams }), asyncHandler(controller.reconcile));
  router.get('/movements', authenticate, authorize('stock:read'), validate({ query: movementsQuerySchema, params: emptyParams }), asyncHandler(controller.listMovements));
  return router;
}
export default createInventoryRouter;
