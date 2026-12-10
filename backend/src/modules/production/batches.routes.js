/** Batch routes. `/api/batches`. */
import { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './batches.controller.js';
import * as qualityController from '../quality/quality.controller.js';
import { createInspectionSchema, inspectionHeadersSchema } from '../quality/quality.validator.js';
import {
  assignmentQuerySchema,
  batchQuerySchema,
  createAssignmentSchema,
  createBatchSchema,
  emptyParamsSchema,
  emptyQuerySchema,
  idParamSchema,
  issueHeadersSchema,
} from './batches.validator.js';

export function createBatchesRouter() {
  const router = Router();
  router.get('/', authenticate, authorize('batches:read'), validate({ query: batchQuerySchema, params: emptyParamsSchema }), asyncHandler(controller.listBatches));
  router.post('/', authenticate, authorize('batches:create'), validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: createBatchSchema }), asyncHandler(controller.createBatch));
  router.get('/:id', authenticate, authorize('batches:read'), validate({ query: emptyQuerySchema, params: idParamSchema }), asyncHandler(controller.getBatch));
  router.post(
    '/:id/issue-materials', authenticate, authorize('materials:issue'),
    validate({ query: emptyQuerySchema, params: idParamSchema, body: emptyQuerySchema, headers: issueHeadersSchema }),
    asyncHandler(controller.issueMaterials),
  );
  router.get('/:id/assignments', authenticate, authorize('assignments:read'), validate({ query: assignmentQuerySchema, params: idParamSchema }), asyncHandler(controller.listAssignments));
  router.post('/:id/assignments', authenticate, authorize('assignments:create'), validate({ query: emptyQuerySchema, params: idParamSchema, body: createAssignmentSchema }), asyncHandler(controller.createAssignment));
  router.post(
    '/:id/inspections',
    authenticate,
    authorize('inspection:create'),
    validate({ query: emptyQuerySchema, params: idParamSchema, body: createInspectionSchema, headers: inspectionHeadersSchema }),
    asyncHandler(qualityController.createInspection),
  );
  router.post('/:id/close', authenticate, authorize('batches:close'), validate({ query: emptyQuerySchema, params: idParamSchema, body: emptyQuerySchema }), asyncHandler(controller.closeBatch));
  return router;
}
export default createBatchesRouter;
