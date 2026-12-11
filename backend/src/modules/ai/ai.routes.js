/** AI routes. `/api/ai`. */
import { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './ai.controller.js';
import {
  askAssistantSchema,
  chatbotAskSchema,
  emptyParamsSchema,
  emptyQuerySchema,
  inventoryRecommendationSchema,
} from './ai.validator.js';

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
  return router;
}
export default createAiRouter;
