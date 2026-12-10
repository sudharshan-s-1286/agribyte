/** Suppliers routes. `/api/suppliers`. */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './suppliers.controller.js';
import { createSupplierSchema, idParamSchema, supplierQuerySchema, updateSupplierSchema } from './suppliers.validator.js';

const emptyQuery = z.object({}).strict();
const emptyParams = z.object({}).strict();

export function createSuppliersRouter() {
  const router = Router();
  router.get('/', authenticate, authorize('suppliers:read'), validate({ query: supplierQuerySchema, params: emptyParams }), asyncHandler(controller.listSuppliers));
  router.post('/', authenticate, authorize('suppliers:create'), validate({ query: emptyQuery, params: emptyParams, body: createSupplierSchema }), asyncHandler(controller.createSupplier));
  router.patch('/:id', authenticate, authorize('suppliers:update'), validate({ query: emptyQuery, params: idParamSchema, body: updateSupplierSchema }), asyncHandler(controller.updateSupplier));
  return router;
}
export default createSuppliersRouter;
