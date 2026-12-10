/**
 * User-management routes (auth module). Central permission checks.
 * ADMIN `users:create/manage/reset-password`; ADMIN + MANAGER `users:read`.
 */
import { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as usersController from './users.controller.js';
import {
  createUserSchema,
  emptyParamsSchema,
  emptyQuerySchema,
  idParamSchema,
  updateUserSchema,
} from './auth.validator.js';

export function createUsersRouter() {
  const router = Router();

  router.get(
    '/',
    authenticate,
    authorize('users:read'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema }),
    asyncHandler(usersController.listUsers),
  );
  router.post(
    '/',
    authenticate,
    authorize('users:create'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: createUserSchema }),
    asyncHandler(usersController.createUser),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('users:manage'),
    validate({ query: emptyQuerySchema, params: idParamSchema, body: updateUserSchema }),
    asyncHandler(usersController.updateUser),
  );
  router.post(
    '/:id/reset-password',
    authenticate,
    authorize('users:reset-password'),
    validate({ query: emptyQuerySchema, params: idParamSchema, body: emptyParamsSchema }),
    asyncHandler(usersController.resetPassword),
  );

  return router;
}

export default createUsersRouter;
