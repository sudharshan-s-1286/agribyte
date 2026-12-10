/** Strict Zod schemas for M6 quality inspections. */
import { z } from 'zod';
import { DEFECT_CATEGORIES, DEFECT_DISPOSITIONS, INSPECTION_TYPES, OBJECT_ID_REGEX } from '../../config/constants.js';

export const objectId = z.string().trim().regex(OBJECT_ID_REGEX, 'Must be a valid 24-character ObjectId');
export const idParamSchema = z.object({ id: objectId }).strict();

const defectSchema = z
  .object({
    category: z.enum(DEFECT_CATEGORIES),
    qty: z.number().int().min(1),
    disposition: z.enum(DEFECT_DISPOSITIONS),
    productionEntryId: objectId.optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

const reinspectionItemSchema = z
  .object({
    productionEntryId: objectId.optional(),
    acceptedQty: z.number().int().min(0),
    scrapQty: z.number().int().min(0),
  })
  .strict()
  .refine((v) => v.acceptedQty + v.scrapQty >= 1, 'Each reinspection item must account for at least 1 unit');

export const createInspectionSchema = z
  .object({
    type: z.enum(INSPECTION_TYPES),
    inspectedQty: z.number().int().min(1),
    acceptedQty: z.number().int().min(0),
    defects: z.array(defectSchema).max(50).optional(),
    reinspectionItems: z.array(reinspectionItemSchema).max(50).optional(),
  })
  .strict()
  .refine((v) => v.acceptedQty <= v.inspectedQty, 'acceptedQty cannot exceed inspectedQty');

export const inspectionHeadersSchema = z
  .object({ 'idempotency-key': z.string().trim().uuid('Idempotency-Key must be a valid UUID') })
  .passthrough();

export const qualityQueueQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(['PENDING_QC', 'REWORK']).optional(),
  })
  .strict();

export const inspectionQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    batchId: objectId.optional(),
    type: z.enum(INSPECTION_TYPES).optional(),
  })
  .strict();

export const emptyQuerySchema = z.object({}).strict();
export const emptyParamsSchema = z.object({}).strict();
