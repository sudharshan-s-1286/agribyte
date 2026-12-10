/** Strict Zod schemas for raw materials. */
import { z } from 'zod';
import { MATERIAL_CATEGORIES, MATERIAL_UNITS, OBJECT_ID_REGEX, RECORD_STATUSES } from '../../config/constants.js';

export const objectId = z.string().trim().regex(OBJECT_ID_REGEX, 'Must be a valid 24-character ObjectId');
export const idParamSchema = z.object({ id: objectId }).strict();

const reorderLevel = z.number().finite().min(0).default(0);
const packSize = z.number().finite().positive();
const unitCostPaise = z.number().int().min(0).default(0);

export const createMaterialSchema = z.object({
  code: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(150),
  nameTa: z.string().trim().max(150).optional(),
  category: z.enum(MATERIAL_CATEGORIES),
  unit: z.enum(MATERIAL_UNITS),
  reorderLevel: reorderLevel.optional(),
  packSize,
  unitCostPaise: unitCostPaise.optional(),
  preferredSupplierId: objectId.optional().or(z.literal('')).transform((v) => (v === '' ? undefined : v)),
}).strict(); // onHand / reserved / stockVersion are explicitly rejected

export const updateMaterialSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  nameTa: z.string().trim().max(150).optional(),
  category: z.enum(MATERIAL_CATEGORIES).optional(),
  unit: z.enum(MATERIAL_UNITS).optional(),
  reorderLevel: reorderLevel.optional(),
  packSize: packSize.optional(),
  unitCostPaise: unitCostPaise.optional(),
  preferredSupplierId: objectId.optional().or(z.literal('')).transform((v) => (v === '' ? null : v)),
  status: z.enum(RECORD_STATUSES).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' }); // counters rejected

export const materialQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
  status: z.enum(RECORD_STATUSES).optional(),
  sort: z.string().trim().max(50).optional(),
  lowStock: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
}).strict();
