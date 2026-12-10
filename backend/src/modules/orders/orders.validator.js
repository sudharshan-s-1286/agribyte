/** Strict Zod schemas for M3 orders. */
import { z } from 'zod';
import { ORDER_MAX_LINES, OBJECT_ID_REGEX, ORDER_STATUSES } from '../../config/constants.js';

export const objectId = z.string().trim().regex(OBJECT_ID_REGEX, 'Must be a valid 24-character ObjectId');
export const idParamSchema = z.object({ id: objectId }).strict();

export function validCalendarDate(value) { const d = new Date(`${value}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value; }
export const dateKey = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD').refine(validCalendarDate, 'Not a valid calendar date');

export const orderLineInputSchema = z.object({
  productId: objectId,
  qty: z.number().int().min(1),
  unitPricePaise: z.number().int().min(0).optional(),
}).strict();

export const createOrderSchema = z.object({
  customerId: objectId,
  deadline: dateKey,
  lines: z.array(orderLineInputSchema).min(1).max(ORDER_MAX_LINES),
  notes: z.string().trim().max(1000).optional(),
}).strict();

export const updateOrderSchema = z.object({
  lines: z.array(orderLineInputSchema).min(1).max(ORDER_MAX_LINES).optional(),
  deadline: dateKey.optional(),
  notes: z.string().trim().max(1000).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' });

export const orderQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
  status: z.enum(ORDER_STATUSES).optional(),
  sort: z.string().trim().max(50).optional(),
}).strict();

export const emptyQuerySchema = z.object({}).strict();
export const emptyParamsSchema = z.object({}).strict();

export const confirmOrderSchema = z.object({}).strict();
export const confirmHeadersSchema = z.object({ 'idempotency-key': z.string().trim().uuid('Idempotency-Key must be a valid UUID') }).passthrough();
export const cancelOrderSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
export const deliverOrderSchema = z.object({ note: z.string().trim().max(500).optional() }).strict();
