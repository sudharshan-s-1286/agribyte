/** Strict Zod schemas for M4 procurement. */
import { z } from 'zod';
import { OBJECT_ID_REGEX, PO_STATUSES } from '../../config/constants.js';

export const objectId = z.string().trim().regex(OBJECT_ID_REGEX, 'Must be a valid 24-character ObjectId');
export const idParamSchema = z.object({ id: objectId }).strict();

export function validCalendarDate(value) {
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
export const dateKey = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
  .refine(validCalendarDate, 'Not a valid calendar date');

/** Quantities: finite, positive, at most 3 decimal places. */
export const quantity3dp = z
  .number()
  .finite()
  .positive()
  .refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, 'Maximum 3 decimal places');

export const poLineSchema = z
  .object({
    materialId: objectId,
    qty: quantity3dp,
    unitCostPaise: z.number().int().min(0),
  })
  .strict();

export const createPurchaseOrderSchema = z
  .object({
    supplierId: objectId,
    orderId: objectId.optional(),
    expectedDate: dateKey,
    lines: z.array(poLineSchema).min(1).max(50),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const poQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    q: z.string().trim().max(200).optional(),
    status: z.enum(PO_STATUSES).optional(),
    supplierId: objectId.optional(),
    orderId: objectId.optional(),
    sort: z.string().trim().max(50).optional(),
  })
  .strict();

export const receivePurchaseOrderSchema = z
  .object({
    supplierInvoiceNo: z.string().trim().max(100).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const receiveHeadersSchema = z
  .object({ 'idempotency-key': z.string().trim().uuid('Idempotency-Key must be a valid UUID') })
  .passthrough();

export const cancelPurchaseOrderSchema = z
  .object({ reason: z.string().trim().min(1).max(500) })
  .strict();

export const emptyQuerySchema = z.object({}).strict();
export const emptyParamsSchema = z.object({}).strict();
