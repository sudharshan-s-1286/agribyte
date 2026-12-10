/** Strict Zod schemas for M5 attendance. */
import { z } from 'zod';
import { ATTENDANCE_STATUSES, OBJECT_ID_REGEX } from '../../config/constants.js';

export const objectId = z.string().trim().regex(OBJECT_ID_REGEX, 'Must be a valid 24-character ObjectId');

export const dateKey = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
  .refine((value) => {
    const d = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
  }, 'Not a valid calendar date');

const attendanceRecord = z
  .object({
    artisanId: objectId,
    status: z.enum(ATTENDANCE_STATUSES),
    clientRequestId: z.string().trim().min(1).max(100).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const markAttendanceSchema = z
  .object({
    dateKey,
    batchId: objectId.optional(),
    records: z.array(attendanceRecord).min(1).max(200),
  })
  .strict()
  .refine(
    (value) => new Set(value.records.map((r) => r.artisanId)).size === value.records.length,
    { message: 'Each artisan may appear only once per bulk request', path: ['records'] },
  );

export const attendanceQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    dateKey: dateKey.optional(),
    artisanId: objectId.optional(),
    from: dateKey.optional(),
    to: dateKey.optional(),
    sort: z.string().trim().max(50).optional(),
  })
  .strict();

export const emptyQuerySchema = z.object({}).strict();
export const emptyParamsSchema = z.object({}).strict();
