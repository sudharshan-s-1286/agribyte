/** Strict Zod schemas for M5 production entries. */
import { z } from 'zod';
import { OBJECT_ID_REGEX, PRODUCTION_ENTRY_STATUSES } from '../../config/constants.js';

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

export const createEntrySchema = z
  .object({
    assignmentId: objectId,
    qty: z.number().int().min(1),
    workDate: dateKey,
    artisanId: objectId.optional(),
    clientRequestId: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const entryQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    batchId: objectId.optional(),
    assignmentId: objectId.optional(),
    artisanId: objectId.optional(),
    status: z.enum(PRODUCTION_ENTRY_STATUSES).optional(),
    sort: z.string().trim().max(50).optional(),
  })
  .strict();

export const verifyEntrySchema = z
  .object({ verifiedQty: z.number().int().min(1).optional() })
  .strict();

export const verifyBulkSchema = z
  .object({ ids: z.array(objectId).min(1).max(100) })
  .strict();

export const rejectEntrySchema = z
  .object({ reason: z.string().trim().min(1).max(500) })
  .strict();

export const emptyQuerySchema = z.object({}).strict();
export const emptyParamsSchema = z.object({}).strict();
