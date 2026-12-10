/** Artisan roster routes. `/api/artisans`. */
import { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './artisans.controller.js';
import {
  artisanQuerySchema,
  createArtisanSchema,
  emptyParamsSchema,
  emptyQuerySchema,
  idParamSchema,
  updateArtisanSchema,
} from './artisans.validator.js';

export function createArtisansRouter() {
  const router = Router();
  router.get('/', authenticate, authorize('artisans:read'), validate({ query: artisanQuerySchema, params: emptyParamsSchema }), asyncHandler(controller.listArtisans));
  router.post('/', authenticate, authorize('artisans:create'), validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: createArtisanSchema }), asyncHandler(controller.createArtisan));
  router.get('/:id', authenticate, authorize('artisans:read'), validate({ query: emptyQuerySchema, params: idParamSchema }), asyncHandler(controller.getArtisan));
  router.patch('/:id', authenticate, authorize('artisans:update'), validate({ query: emptyQuerySchema, params: idParamSchema, body: updateArtisanSchema }), asyncHandler(controller.updateArtisan));
  return router;
}
export default createArtisansRouter;
