/** Strict Zod schemas for products + versioned BOM. */
import { z } from 'zod';
import { MATERIAL_UNITS, OBJECT_ID_REGEX, RECORD_STATUSES } from '../../config/constants.js';

export const objectId = z.string().trim().regex(OBJECT_ID_REGEX, 'Must be a valid 24-character ObjectId');
export const idParamSchema = z.object({ id: objectId }).strict();

const routingTaskSchema = z.object({
  taskCode: z.string().trim().min(1).max(50),
  sequence: z.number().int().min(1),
}).strict();

export const createProductSchema = z.object({
  sku: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(150),
  nameTa: z.string().trim().max(150).optional(),
  category: z.string().trim().max(80).optional(),
  unit: z.literal('pc').optional(),
  sellingPricePaise: z.number().int().min(0),
  routing: z.array(routingTaskSchema).min(1).max(50).superRefine((tasks, ctx) => {
    const sequences = new Set();
    for (let i = 0; i < tasks.length; i += 1) {
      if (sequences.has(tasks[i].sequence)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, 'sequence'], message: 'Routing sequences must be unique' });
      sequences.add(tasks[i].sequence);
    }
  }),
  status: z.enum(RECORD_STATUSES).optional(),
}).strict();

export const productQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
  status: z.enum(RECORD_STATUSES).optional(),
  sort: z.string().trim().max(50).optional(),
}).strict();

export const bomLineSchema = z.object({
  materialId: objectId,
  qtyPerUnit: z.number().positive().finite().refine((v) => Math.round(v * 1000) === v * 1000 || v > 0, 'qtyPerUnit must be positive'),
  unit: z.enum(MATERIAL_UNITS),
  wastagePercent: z.number().min(0).max(50).finite(),
}).strict();

export const updateBomSchema = z.object({ lines: z.array(bomLineSchema).min(1).max(50).superRefine((lines, ctx) => {
  const seen = new Set();
  for (let i = 0; i < lines.length; i += 1) {
    if (seen.has(lines[i].materialId)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, 'materialId'], message: 'Duplicate material in BOM' });
    seen.add(lines[i].materialId);
  }
}) }).strict();

export const calculateQuerySchema = z.object({ qty: z.coerce.number().int().min(1).max(1_000_000).default(1) }).strict();
// Blueprint calls calculation query `qty`; M2 acceptance uses qty=100. Default 1.
// Strict unknown keys still rejected.
