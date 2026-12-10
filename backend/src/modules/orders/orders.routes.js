/** Orders routes. `/api/orders`. */
import { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './orders.controller.js';
import {
  cancelOrderSchema, confirmHeadersSchema, confirmOrderSchema, createOrderSchema, deliverOrderSchema,
  emptyParamsSchema, emptyQuerySchema, idParamSchema, orderQuerySchema, updateOrderSchema,
} from './orders.validator.js';

export function createOrdersRouter() {
  const router = Router();
  router.get('/', authenticate, authorize('orders:read'), validate({ query: orderQuerySchema, params: emptyParamsSchema }), asyncHandler(controller.listOrders));
  router.post('/', authenticate, authorize('orders:create'), validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: createOrderSchema }), asyncHandler(controller.createOrder));
  router.get('/:id', authenticate, authorize('orders:read'), validate({ query: emptyQuerySchema, params: idParamSchema }), asyncHandler(controller.getOrder));
  router.patch('/:id', authenticate, authorize('orders:update'), validate({ query: emptyQuerySchema, params: idParamSchema, body: updateOrderSchema }), asyncHandler(controller.updateOrder));
  router.post('/:id/check-materials', authenticate, authorize('orders:check-materials'), validate({ query: emptyQuerySchema, params: idParamSchema, body: confirmOrderSchema }), asyncHandler(controller.checkMaterials)); // reuses strict empty body
  router.post(
    '/:id/confirm', authenticate, authorize('orders:confirm'),
    validate({ query: emptyQuerySchema, params: idParamSchema, body: confirmOrderSchema, headers: confirmHeadersSchema }),
    asyncHandler(controller.confirmOrder),
  );
  router.post('/:id/cancel', authenticate, authorize('orders:cancel'), validate({ query: emptyQuerySchema, params: idParamSchema, body: cancelOrderSchema }), asyncHandler(controller.cancelOrder));
  router.post('/:id/deliver', authenticate, authorize('orders:deliver'), validate({ query: emptyQuerySchema, params: idParamSchema, body: deliverOrderSchema }), asyncHandler(controller.deliverOrder));
  return router;
}
export default createOrdersRouter;
