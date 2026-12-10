/** Production entry routes. `/api/production-entries`. */
import { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './productionEntries.controller.js';
import {
  createEntrySchema,
  emptyParamsSchema,
  emptyQuerySchema,
  entryQuerySchema,
  idParamSchema,
  rejectEntrySchema,
  verifyBulkSchema,
  verifyEntrySchema,
} from './productionEntries.validator.js';

export function createProductionEntriesRouter() {
  const router = Router();
  router.get('/', authenticate, authorize('entries:read'), validate({ query: entryQuerySchema, params: emptyParamsSchema }), asyncHandler(controller.listEntries));
  router.post('/', authenticate, authorize('entries:create'), validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: createEntrySchema }), asyncHandler(controller.createEntry));
  router.post('/verify-bulk', authenticate, authorize('entries:verify'), validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: verifyBulkSchema }), asyncHandler(controller.verifyEntriesBulk));
  router.post('/:id/verify', authenticate, authorize('entries:verify'), validate({ query: emptyQuerySchema, params: idParamSchema, body: verifyEntrySchema }), asyncHandler(controller.verifyEntry));
  router.post('/:id/reject', authenticate, authorize('entries:reject'), validate({ query: emptyQuerySchema, params: idParamSchema, body: rejectEntrySchema }), asyncHandler(controller.rejectEntry));
  return router;
}
export default createProductionEntriesRouter;
