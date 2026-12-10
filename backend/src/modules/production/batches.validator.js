/** Strict Zod schemas for M5 production batches and assignments. */
import { z } from 'zod';
import { BATCH_STATUSES, OBJECT_ID_REGEX } from '../../config/constants.js';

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

export const createBatchSchema = z
  .object({
    orderId: objectId,
    lineNo: z.number().int().min(1),
    plannedQty: z.number().int().min(1),
    plannedStart: dateKey,
    supervisorId: objectId.optional(),
  })
  .strict();

export const batchQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    q: z.string().trim().max(200).optional(),
    status: z.enum(BATCH_STATUSES).optional(),
    orderId: objectId.optional(),
    sort: z.string().trim().max(50).optional(),
  })
  .strict();

export const issueHeadersSchema = z
  .object({ 'idempotency-key': z.string().trim().uuid('Idempotency-Key must be a valid UUID') })
  .passthrough();

export const createAssignmentSchema = z
  .object({
    artisanId: objectId,
    taskCode: z.string().trim().min(1).max(50),
    assignedQty: z.number().int().min(1),
  })
  .strict();

export const assignmentQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(100),
    status: z.enum(['ASSIGNED', 'IN_PROGRESS', 'DONE', 'CANCELLED']).optional(),
  })
  .strict();

export const emptyQuerySchema = z.object({}).strict();
export const emptyParamsSchema = z.object({}).strict();
