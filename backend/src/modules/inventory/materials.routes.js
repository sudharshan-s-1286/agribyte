/** Raw materials routes. `/api/materials`. */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './materials.controller.js';
import { createMaterialSchema, idParamSchema, materialQuerySchema, updateMaterialSchema } from './materials.validator.js';

const emptyQuery = z.object({}).strict();
const emptyParams = z.object({}).strict();

export function createMaterialsRouter() {
  const router = Router();
  router.get('/', authenticate, authorize('materials:read'), validate({ query: materialQuerySchema, params: emptyParams }), asyncHandler(controller.listMaterials));
  router.post('/', authenticate, authorize('materials:create'), validate({ query: emptyQuery, params: emptyParams, body: createMaterialSchema }), asyncHandler(controller.createMaterial));
  router.get('/:id', authenticate, authorize('materials:read'), validate({ query: emptyQuery, params: idParamSchema }), asyncHandler(controller.getMaterial));
  router.patch('/:id', authenticate, authorize('materials:update'), validate({ query: emptyQuery, params: idParamSchema, body: updateMaterialSchema }), asyncHandler(controller.updateMaterial));
  return router;
}
export default createMaterialsRouter;
