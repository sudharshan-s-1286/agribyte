/** Health routes. Public liveness + real DB/transaction status. */
import { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { validate } from '../../common/middleware/validate.js';
import { health } from './health.controller.js';
import { healthParamsSchema, healthQuerySchema } from './health.validator.js';

export function createHealthRouter() {
  const router = Router();
  router.get(
    '/',
    validate({ query: healthQuerySchema, params: healthParamsSchema }),
    asyncHandler(health),
  );
  return router;
}

export default createHealthRouter;
