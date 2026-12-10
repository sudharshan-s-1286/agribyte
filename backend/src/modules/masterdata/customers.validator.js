/** Strict Zod schemas for customers. */
import { z } from 'zod';
import { CUSTOMER_TYPES, OBJECT_ID_REGEX, PHONE_REGEX, RECORD_STATUSES } from '../../config/constants.js';

export const objectId = z.string().trim().regex(OBJECT_ID_REGEX, 'Must be a valid 24-character ObjectId');
export const phone = z.string().trim().regex(PHONE_REGEX, 'Phone must match ^[6-9]\\d{9}$');
export const email = z.string().trim().toLowerCase().max(254).email('Invalid email');
export const idParamSchema = z.object({ id: objectId }).strict();

const addressSchema = z.object({
  line1: z.string().trim().max(200).optional(),
  village: z.string().trim().max(100).optional(),
  district: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  pincode: z.string().trim().regex(/^\d{6}$/, 'pincode must be 6 digits').optional().or(z.literal('')),
}).strict();

export const createCustomerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  type: z.enum(CUSTOMER_TYPES),
  phone,
  email: email.optional(),
  address: addressSchema.optional(),
  notes: z.string().trim().max(1000).optional(),
}).strict();

export const updateCustomerSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  type: z.enum(CUSTOMER_TYPES).optional(),
  phone: phone.optional(),
  email: email.optional(),
  address: addressSchema.optional(),
  notes: z.string().trim().max(1000).optional(),
  status: z.enum(RECORD_STATUSES).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' });

export const customerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
  status: z.enum(RECORD_STATUSES).optional(),
  sort: z.string().trim().max(50).optional(),
}).strict();
