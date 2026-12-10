/** Strict Zod schemas for M6 wage rates, wages, and payments. */
import { z } from 'zod';
import { OBJECT_ID_REGEX, PAYMENT_METHODS, WAGE_ENTRY_STATUSES, WAGE_RATE_STATUSES } from '../../config/constants.js';

export const objectId = z.string().trim().regex(OBJECT_ID_REGEX, 'Must be a valid 24-character ObjectId');
export const idParamSchema = z.object({ id: objectId }).strict();

export const dateKey = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
  .refine((value) => {
    const d = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
  }, 'Not a valid calendar date');

export const createWageRateSchema = z
  .object({
    productId: objectId,
    taskCode: z.string().trim().min(1).max(50),
    ratePaise: z.number().int().min(0),
    effectiveFromKey: dateKey,
  })
  .strict();

export const wageRateQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    productId: objectId.optional(),
    taskCode: z.string().trim().max(50).optional(),
    status: z.enum(WAGE_RATE_STATUSES).optional(),
  })
  .strict();

export const wagePreviewQuerySchema = z
  .object({
    from: dateKey,
    to: dateKey,
    artisanId: objectId.optional(),
  })
  .strict()
  .refine((v) => v.from <= v.to, '`from` must be <= `to`');

export const runWagesSchema = z
  .object({
    from: dateKey,
    to: dateKey,
    artisanIds: z.array(objectId).min(1).max(200).optional(),
  })
  .strict()
  .refine((v) => v.from <= v.to, '`from` must be <= `to`');

export const wageListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    status: z.enum(WAGE_ENTRY_STATUSES).optional(),
    artisanId: objectId.optional(),
    from: dateKey.optional(),
    to: dateKey.optional(),
  })
  .strict();

export const createPaymentSchema = z
  .object({
    artisanId: objectId,
    wageEntryIds: z.array(objectId).min(1).max(200),
    method: z.enum(PAYMENT_METHODS),
    referenceNo: z.string().trim().max(100).optional(),
    paidAt: z.string().trim().optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((v) => new Set(v.wageEntryIds).size === v.wageEntryIds.length, 'Duplicate wageEntryIds are not allowed');

export const paymentHeadersSchema = z
  .object({ 'idempotency-key': z.string().trim().uuid('Idempotency-Key must be a valid UUID') })
  .passthrough();

export const paymentListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    artisanId: objectId.optional(),
    status: z.enum(['INITIATED', 'RECORDED']).optional(),
  })
  .strict();

export const emptyQuerySchema = z.object({}).strict();
export const emptyParamsSchema = z.object({}).strict();
