/** Strict Zod schemas for the artisan roster. */
import { z } from 'zod';
import { OBJECT_ID_REGEX, PAYMENT_PREFERENCES, PHONE_REGEX, RECORD_STATUSES } from '../../config/constants.js';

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

const skills = z.array(z.string().trim().min(1).max(50)).max(20).optional();
const phone = z.string().trim().regex(PHONE_REGEX, 'Phone must match ^[6-9]\\d{9}$').optional();

export const createArtisanSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    nameTa: z.string().trim().max(100).optional(),
    phone,
    village: z.string().trim().max(100).optional(),
    skills,
    joinedOn: dateKey.optional(),
    paymentPreference: z.enum(PAYMENT_PREFERENCES).optional(),
    status: z.enum(RECORD_STATUSES).optional(),
    createLogin: z.boolean().optional(),
  })
  .strict();

export const updateArtisanSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    nameTa: z.string().trim().max(100).optional(),
    phone: z.string().trim().regex(PHONE_REGEX, 'Phone must match ^[6-9]\\d{9}$').or(z.literal('')).optional(),
    village: z.string().trim().max(100).optional(),
    skills,
    joinedOn: dateKey.nullable().optional(),
    paymentPreference: z.enum(PAYMENT_PREFERENCES).optional(),
    status: z.enum(RECORD_STATUSES).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const artisanQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    q: z.string().trim().max(200).optional(),
    status: z.enum(RECORD_STATUSES).optional(),
    skill: z.string().trim().max(50).optional(),
    sort: z.string().trim().max(50).optional(),
  })
  .strict();

export const emptyQuerySchema = z.object({}).strict();
export const emptyParamsSchema = z.object({}).strict();
