/** Routes for `/api/wage-rates`, `/api/wages`, and `/api/payments`. */
import { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './wages.controller.js';
import {
  createPaymentSchema,
  createWageRateSchema,
  emptyParamsSchema,
  emptyQuerySchema,
  idParamSchema,
  paymentHeadersSchema,
  paymentListQuerySchema,
  runWagesSchema,
  wageListQuerySchema,
  wagePreviewQuerySchema,
  wageRateQuerySchema,
} from './wages.validator.js';

export function createWageRatesRouter() {
  const router = Router();
  router.get('/', authenticate, authorize('wage-rates:read'), validate({ query: wageRateQuerySchema, params: emptyParamsSchema }), asyncHandler(controller.listWageRates));
  router.post('/', authenticate, authorize('wage-rates:create'), validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: createWageRateSchema }), asyncHandler(controller.createWageRate));
  return router;
}

export function createWagesRouter() {
  const router = Router();
  router.get('/preview', authenticate, authorize('wages:read'), validate({ query: wagePreviewQuerySchema, params: emptyParamsSchema }), asyncHandler(controller.previewWages));
  router.post('/run', authenticate, authorize('wages:run'), validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: runWagesSchema }), asyncHandler(controller.runWages));
  router.get('/', authenticate, authorize('wages:read'), validate({ query: wageListQuerySchema, params: emptyParamsSchema }), asyncHandler(controller.listWages));
  return router;
}

export function createPaymentsRouter() {
  const router = Router();
  router.post('/', authenticate, authorize('payments:create'), validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: createPaymentSchema, headers: paymentHeadersSchema }), asyncHandler(controller.createPayment));
  router.get('/', authenticate, authorize('payments:read'), validate({ query: paymentListQuerySchema, params: emptyParamsSchema }), asyncHandler(controller.listPayments));
  router.get('/:id', authenticate, authorize('payments:read'), validate({ query: emptyQuerySchema, params: idParamSchema }), asyncHandler(controller.getPayment));
  router.post('/:id/reconcile', authenticate, authorize('payments:reconcile'), validate({ query: emptyQuerySchema, params: idParamSchema, body: emptyQuerySchema }), asyncHandler(controller.reconcilePayment));
  return router;
}
