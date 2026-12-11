/**
 * Auth routes. Public: `POST /login` only (+ health at app level). Everything
 * else `authenticate`. Login rate-limited 10 / 15 min / IP. Validation `.strict()`.
 */
import { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import { createLoginRateLimiter } from '../../common/middleware/rateLimit.js';
import * as authController from './auth.controller.js';
import {
  loginSchema,
  registerSchema,
  updateOwnLanguageSchema,
  changePasswordSchema,
  emptyQuerySchema,
  emptyParamsSchema,
} from './auth.validator.js';

export function createAuthRouter() {
  const router = Router();
  const loginRateLimiter = createLoginRateLimiter();

  router.post(
    '/login',
    loginRateLimiter,
    validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: loginSchema }),
    asyncHandler(authController.login),
  );
  router.post(
    '/register',
    loginRateLimiter,
    validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: registerSchema }),
    asyncHandler(authController.register),
  );
  router.get(
    '/me',
    authenticate,
    authorize('auth:self'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema }),
    asyncHandler(authController.me),
  );
  router.patch(
    '/me',
    authenticate,
    authorize('auth:self'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: updateOwnLanguageSchema }),
    asyncHandler(authController.updateMe),
  );
  router.post(
    '/change-password',
    authenticate,
    authorize('auth:self'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: changePasswordSchema }),
    asyncHandler(authController.changePassword),
  );

  return router;
}

export default createAuthRouter;
