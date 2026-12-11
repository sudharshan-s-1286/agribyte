/** Strict Zod schema for the AI inventory recommendation route. */
import { z } from 'zod';
import { OBJECT_ID_REGEX } from '../../config/constants.js';

export const inventoryRecommendationSchema = z
  .object({ orderId: z.string().trim().regex(OBJECT_ID_REGEX, 'Must be a valid 24-character ObjectId') })
  .strict();

export const askAssistantSchema = z
  .object({ question: z.string().trim().min(1, 'Question is required').max(500) })
  .strict();

export const chatbotAskSchema = z
  .object({ question: z.string().trim().min(1, 'Question is required').max(2000) })
  .strict();

export const emptyQuerySchema = z.object({}).strict();
export const emptyParamsSchema = z.object({}).strict();
