/** Strict Zod schemas for suppliers. */
import { z } from 'zod';
import { OBJECT_ID_REGEX, PHONE_REGEX, RECORD_STATUSES } from '../../config/constants.js';

export const objectId = z.string().trim().regex(OBJECT_ID_REGEX, 'Must be a valid 24-character ObjectId');
export const idParamSchema = z.object({ id: objectId }).strict();
export const phone = z.string().trim().regex(PHONE_REGEX, 'Phone must match ^[6-9]\\d{9}$');

export const createSupplierSchema = z.object({
  name: z.string().trim().min(1).max(150),
  contactPerson: z.string().trim().max(100).optional(),
  phone: phone.optional().or(z.literal('')),
  address: z.string().trim().max(500).optional(),
  materialIds: z.array(objectId).max(100).optional(),
  leadTimeDays: z.number().int().min(0).optional(),
}).strict();

export const updateSupplierSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  contactPerson: z.string().trim().max(100).optional(),
  phone: phone.optional().or(z.literal('')),
  address: z.string().trim().max(500).optional(),
  materialIds: z.array(objectId).max(100).optional(),
  leadTimeDays: z.number().int().min(0).optional(),
  status: z.enum(RECORD_STATUSES).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' });

export const supplierQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
  status: z.enum(RECORD_STATUSES).optional(),
  sort: z.string().trim().max(50).optional(),
}).strict();
