/** Products + BOM routes. `/api/products`. */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './products.controller.js';
import { calculateQuerySchema, createProductSchema, idParamSchema, productQuerySchema, updateBomSchema } from './products.validator.js';

const emptyQuery = z.object({}).strict();
const emptyParams = z.object({}).strict();

export function createProductsRouter() {
  const router = Router();
  const staff = authenticate; // every route authenticated; permissions per operation

  router.get('/', staff, authorize('products:read'), validate({ query: productQuerySchema, params: emptyParams }), asyncHandler(controller.listProducts));
  router.post('/', staff, authorize('products:create'), validate({ query: emptyQuery, params: emptyParams, body: createProductSchema }), asyncHandler(controller.createProduct));
  router.get('/:id/bom/calculate', staff, authorize('bom:read'), validate({ query: calculateQuerySchema, params: idParamSchema }), asyncHandler(controller.calculateBom));
  router.get('/:id/bom', staff, authorize('bom:read'), validate({ query: emptyQuery, params: idParamSchema }), asyncHandler(controller.getBom));
  router.put('/:id/bom', staff, authorize('bom:update'), validate({ query: emptyQuery, params: idParamSchema, body: updateBomSchema }), asyncHandler(controller.updateBom));
  router.get('/:id', staff, authorize('products:read'), validate({ query: emptyQuery, params: idParamSchema }), asyncHandler(controller.getProduct));
  return router;
}

export default createProductsRouter;
