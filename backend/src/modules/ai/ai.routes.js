/** AI routes. `/api/ai`. */
import express, { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { AppError } from '../../common/errors/AppError.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './ai.controller.js';
import {
  askAssistantSchema,
  chatbotAskSchema,
  emptyParamsSchema,
  emptyQuerySchema,
  forecastDemandSchema,
  inspectQuerySchema,
  inventoryRecommendationSchema,
} from './ai.validator.js';

const rawUpload = express.raw({ type: 'application/octet-stream', limit: '11mb' });

/** Raw upload parser that reports oversize bodies as a clean 413 AppError. */
function uploadBody(req, res, next) {
  rawUpload(req, res, (err) => {
    if (err) return next(new AppError('VALIDATION_ERROR', 413, 'Uploaded file exceeds the 10 MB size limit.'));
    return next();
  });
}

export function createAiRouter() {
  const router = Router();
  router.post(
    '/inventory-recommendation',
    authenticate,
    authorize('ai:inventory-recommendation'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: inventoryRecommendationSchema }),
    asyncHandler(controller.inventoryRecommendation),
  );
  router.get(
    '/tools',
    authenticate,
    authorize('ai:read'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema }),
    asyncHandler(controller.getTools),
  );
  router.post(
    '/ask',
    authenticate,
    authorize('ai:read'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: askAssistantSchema }),
    asyncHandler(controller.ask),
  );
  router.post(
    '/chatbot',
    authenticate,
    authorize('ai:read'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: chatbotAskSchema }),
    asyncHandler(controller.chatbotAsk),
  );
  router.get(
    '/quality/model-status',
    authenticate,
    authorize('ai:read'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema }),
    asyncHandler(controller.qualityModelStatus),
  );
  router.post(
    '/quality/inspect',
    authenticate,
    authorize('inspection:create'),
    uploadBody,
    validate({ query: inspectQuerySchema, params: emptyParamsSchema }),
    asyncHandler(controller.qualityInspect),
  );
  router.get(
    '/forecast/status',
    authenticate,
    authorize('ai:read'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema }),
    asyncHandler(controller.forecastStatus),
  );
  router.post(
    '/forecast',
    authenticate,
    authorize('ai:read'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: forecastDemandSchema }),
    asyncHandler(controller.forecastDemand),
  );
  router.get(
    '/documents',
    authenticate,
    authorize('ai:read'),
    validate({ query: emptyQuerySchema, params: emptyParamsSchema }),
    asyncHandler(controller.listDocuments),
  );
  router.post(
    '/documents',
    authenticate,
    authorize('ai:read'),
    uploadBody,
    validate({ query: emptyQuerySchema, params: emptyParamsSchema }),
    asyncHandler(controller.ingestDocument),
  );
  return router;
}
export default createAiRouter;
