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

export const inspectQuerySchema = z
  .object({
    confidence: z.coerce.number().min(0.01).max(0.99).optional(),
  })
  .strict();

const demandRecordSchema = z
  .object({
    product_id: z.string().trim().min(1).max(128),
    product_name: z.string().trim().min(1).max(255).optional(),
    date: z.string().trim().min(1).max(64),
    quantity: z.number().finite(),
    category: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const forecastDemandSchema = z
  .object({
    product_id: z.string().trim().min(1).max(128),
    product_name: z.string().trim().min(1).max(255).optional(),
    granularity: z.enum(['daily', 'weekly', 'monthly']).default('monthly'),
    forecast_horizon: z.number().int().min(1).max(36).default(3),
    method: z
      .enum(['auto', 'moving_average', 'weighted_moving_average', 'seasonal_naive', 'holt_winters'])
      .default('auto'),
    moving_average_window: z.number().int().min(2).max(60).optional(),
    season_length: z.number().int().min(2).max(365).optional(),
    missing_periods_as_zero: z.boolean().default(false),
    allow_duplicate_date_aggregation: z.boolean().default(false),
    historical_records: z.array(demandRecordSchema).max(5000).optional(),
  })
  .strict();

export const emptyQuerySchema = z.object({}).strict();
export const emptyParamsSchema = z.object({}).strict();
