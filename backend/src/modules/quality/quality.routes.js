/** Quality routes: `/api/quality` and `/api/inspections`. */
import { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './quality.controller.js';
import { emptyParamsSchema, inspectionQuerySchema, qualityQueueQuerySchema } from './quality.validator.js';

export function createQualityRouter() {
  const router = Router();
  router.get('/queue', authenticate, authorize('inspection:read'), validate({ query: qualityQueueQuerySchema, params: emptyParamsSchema }), asyncHandler(controller.listQueue));
  return router;
}

export function createInspectionsRouter() {
  const router = Router();
  router.get('/', authenticate, authorize('inspection:read'), validate({ query: inspectionQuerySchema, params: emptyParamsSchema }), asyncHandler(controller.listInspections));
  return router;
}
