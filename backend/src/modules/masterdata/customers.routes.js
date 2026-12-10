/** Customers routes. `/api/customers`. */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './customers.controller.js';
import { createCustomerSchema, customerQuerySchema, idParamSchema, updateCustomerSchema } from './customers.validator.js';

const emptyQuery = z.object({}).strict();
const emptyParams = z.object({}).strict();

export function createCustomersRouter() {
  const router = Router();
  router.get('/', authenticate, authorize('customers:read'), validate({ query: customerQuerySchema, params: emptyParams }), asyncHandler(controller.listCustomers));
  router.post('/', authenticate, authorize('customers:create'), validate({ query: emptyQuery, params: emptyParams, body: createCustomerSchema }), asyncHandler(controller.createCustomer));
  router.get('/:id', authenticate, authorize('customers:read'), validate({ query: emptyQuery, params: idParamSchema }), asyncHandler(controller.getCustomer));
  router.patch('/:id', authenticate, authorize('customers:update'), validate({ query: emptyQuery, params: idParamSchema, body: updateCustomerSchema }), asyncHandler(controller.updateCustomer));
  return router;
}

export default createCustomersRouter;
