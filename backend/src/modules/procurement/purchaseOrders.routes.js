/** Purchase order routes. `/api/purchase-orders`. */
import { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './purchaseOrders.controller.js';
import {
  cancelPurchaseOrderSchema,
  createPurchaseOrderSchema,
  emptyParamsSchema,
  emptyQuerySchema,
  idParamSchema,
  poQuerySchema,
  receiveHeadersSchema,
  receivePurchaseOrderSchema,
} from './purchaseOrders.validator.js';

export function createPurchaseOrdersRouter() {
  const router = Router();
  router.get('/', authenticate, authorize('po:read'), validate({ query: poQuerySchema, params: emptyParamsSchema }), asyncHandler(controller.listPurchaseOrders));
  router.post('/', authenticate, authorize('po:create'), validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: createPurchaseOrderSchema }), asyncHandler(controller.createPurchaseOrder));
  router.get('/:id', authenticate, authorize('po:read'), validate({ query: emptyQuerySchema, params: idParamSchema }), asyncHandler(controller.getPurchaseOrder));
  router.post(
    '/:id/receive', authenticate, authorize('po:receive'),
    validate({ query: emptyQuerySchema, params: idParamSchema, body: receivePurchaseOrderSchema, headers: receiveHeadersSchema }),
    asyncHandler(controller.receivePurchaseOrder),
  );
  router.post('/:id/cancel', authenticate, authorize('po:cancel'), validate({ query: emptyQuerySchema, params: idParamSchema, body: cancelPurchaseOrderSchema }), asyncHandler(controller.cancelPurchaseOrder));
  return router;
}
export default createPurchaseOrdersRouter;
