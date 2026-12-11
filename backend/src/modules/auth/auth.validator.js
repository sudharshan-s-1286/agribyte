/**
 * Zod `.strict()` schemas for auth + user management. Unknown keys rejected;
 * operator-injection objects rejected; ObjectId format checked. Password
 * `passwordHash` can never be supplied. `artisanId` is only accepted on user
 * creation for ARTISAN (and validated); never trusted as request identity.
 */
import { z } from 'zod';
import {
  EMAIL_MAX_LENGTH,
  LANGUAGES,
  NAME_MAX_LENGTH,
  OBJECT_ID_REGEX,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PHONE_REGEX,
  ROLES,
  USER_STATUSES,
} from '../../config/constants.js';

export const objectId = z
  .string()
  .trim()
  .regex(OBJECT_ID_REGEX, 'Must be a valid 24-character ObjectId')
  .refine((value) => {
    // Avoid importing mongoose into pure validators; hex + length check above
    // is the locked ObjectId format check; services re-verify.
    return value.length === 24;
  });

export const email = z.string().trim().toLowerCase().max(EMAIL_MAX_LENGTH).email('Invalid email');
export const phone = z.string().trim().regex(PHONE_REGEX, 'Phone must match ^[6-9]\\d{9}$');
export const name = z.string().trim().min(1, 'Name is required').max(NAME_MAX_LENGTH);
export const password = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters`);
export const role = z.enum(ROLES);
export const status = z.enum(USER_STATUSES);
export const language = z.enum(LANGUAGES);

/** POST /api/auth/login. identifier = email or phone. Never an object. */
export const loginSchema = z
  .object({
    identifier: z
      .string({ invalid_type_error: 'identifier must be a string' })
      .trim()
      .min(1, 'identifier is required')
      .max(EMAIL_MAX_LENGTH),
    password: z.string({ invalid_type_error: 'password must be a string' }).min(1, 'password is required').max(PASSWORD_MAX_LENGTH),
    role: role.optional(),
  })
  .strict();

/** POST /api/auth/register. Public signup creates a PENDING account awaiting ADMIN approval. */
export const registerSchema = z
  .object({
    name,
    identifier: z.string({ invalid_type_error: 'identifier must be a string' }).trim().min(1, 'Email or phone is required').max(EMAIL_MAX_LENGTH),
    password,
    confirmPassword: z.string().min(1, 'Confirm password is required').max(PASSWORD_MAX_LENGTH),
    role,
  })
  .strict()
  .superRefine((value, ctx) => {
    const id = value.identifier.trim();
    const isEmail = id.includes('@');
    if (isEmail) {
      const parsed = email.safeParse(id);
      if (!parsed.success) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['identifier'], message: 'Invalid email' });
    } else if (!PHONE_REGEX.test(id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['identifier'], message: 'Enter a valid email or 10-digit mobile number' });
    }
    if (value.password !== value.confirmPassword) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['confirmPassword'], message: 'Passwords do not match' });
    }
  });

/** PATCH /api/auth/me */
export const updateOwnLanguageSchema = z.object({ language }).strict();

/** POST /api/auth/change-password */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'currentPassword is required').max(PASSWORD_MAX_LENGTH),
    newPassword: password,
  })
  .strict();

/** POST /api/users. `tempPassword` is a one-time temporary password. */
export const createUserSchema = z
  .object({
    name,
    email: email.optional(),
    phone: phone.optional(),
    role,
    artisanId: objectId.optional(),
    tempPassword: password,
    language: language.optional(),
    mustChangePassword: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.email && !value.phone) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['email'], message: 'Email or phone is required' });
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['phone'], message: 'Email or phone is required' });
    }
    if (value.role === 'ARTISAN' && !value.artisanId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['artisanId'], message: 'ARTISAN accounts must have an artisanId' });
    }
  });

/** PATCH /api/users/:id */
export const updateUserSchema = z
  .object({
    role: role.optional(),
    status: status.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.role === undefined && value.status === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'At least one of role or status is required' });
    }
  });

export const idParamSchema = z.object({ id: objectId }).strict();

/** Strict empty query/params for routes that accept nothing extra. */
export const emptyQuerySchema = z.object({}).strict();
export const emptyParamsSchema = z.object({}).strict();

/** Block any attempt to read or write forbidden secret fields. */
export const FORBIDDEN_USER_FIELDS = Object.freeze(['passwordHash', 'password', 'currentPassword', 'newPassword', 'tempPassword']);
