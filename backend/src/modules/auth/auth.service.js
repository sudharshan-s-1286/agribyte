/**
 * Auth + user-account service. Business rules; controllers stay thin.
 * Passwords are bcryptjs-hashed (cost 10); never plaintext; `passwordHash`
 * never returned; passwords/tokens/secrets never logged. JWT HS256, 8 h.
 * No public self-registration — accounts are created by ADMIN only.
 */
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { getEnv } from '../../config/env.js';
import {
  BCRYPT_COST,
  JWT_ALGORITHM,
  JWT_SECRET_MIN_LENGTH, // documented floor; validated in env
  LANGUAGES,
  OBJECT_ID_REGEX,
  PASSWORD_MIN_LENGTH,
  ROLES,
  USER_STATUS,
} from '../../config/constants.js';
import { AppError } from '../../common/errors/AppError.js';
import { auditService } from '../../common/audit/audit.service.js';
import * as artisansService from '../artisans/artisans.service.js';
import { User } from './user.model.js';

void JWT_SECRET_MIN_LENGTH; // enforced in config/env.js

const GENERIC_AUTH_FAILURE = 'Invalid identifier or password';
const { ACTIVE, INACTIVE, PENDING } = USER_STATUS;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** @param {string} password plaintext; validated before calling */
export async function hashPassword(password) {
  assertValidPassword(password);
  return bcrypt.hash(password, BCRYPT_COST);
}

/** @param {string} password @param {string} passwordHash */
export async function verifyPassword(password, passwordHash) {
  if (typeof password !== 'string' || typeof passwordHash !== 'string' || passwordHash === '') return false;
  try {
    return await bcrypt.compare(password, passwordHash);
  } catch {
    return false; // malformed hash must not leak; treat as auth failure
  }
}

/** @param {unknown} password */
export function assertValidPassword(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    throw new AppError('VALIDATION_ERROR', 422, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`, [
      { field: 'password', message: `Minimum ${PASSWORD_MIN_LENGTH} characters` },
    ]);
  }
  if (password.length > 128) throw new AppError('VALIDATION_ERROR', 422, 'Password is too long');
}

function assertObjectId(id, field = 'id') {
  if (typeof id !== 'string' || !OBJECT_ID_REGEX.test(id) || !mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('VALIDATION_ERROR', 422, `Invalid ${field}`);
  }
}

function objectIdString(value) {
  return value ? String(value) : null;
}

/**
 * Public-safe user shape. Never includes `passwordHash`. Strips `__v`.
 * @param {Record<string, unknown>} user
 */
export function toSafeUser(user) {
  if (!user) return null;
  const { _id, id, name, email, phone, role, artisanId, status, language, mustChangePassword, lastLoginAt, createdAt, updatedAt } =
    /** @type {Record<string, unknown>} */ (user);
  return {
    id: objectIdString(id ?? _id),
    name,
    email: email ?? null,
    phone: phone ?? null,
    role,
    artisanId: objectIdString(artisanId),
    status,
    language,
    mustChangePassword: Boolean(mustChangePassword),
    lastLoginAt: lastLoginAt ?? null,
    createdAt: createdAt ?? null,
    updatedAt: updatedAt ?? null,
  };
}

/** Minimal login response shape (M1 contract). */
export function toLoginUser(user) {
  return {
    id: objectIdString(user.id ?? user._id),
    name: user.name,
    role: user.role,
    artisanId: objectIdString(user.artisanId),
    language: user.language ?? 'en',
  };
}

function requestContext(context = {}) {
  return {
    actorId: context.actor?.id ?? context.actorId ?? null,
    actorRole: context.actor?.role ?? context.actorRole ?? null,
    requestId: context.requestId ?? null,
  };
}

// ---------------------------------------------------------------------------
// `authenticate` support (cross-module reads go through this service)
// ---------------------------------------------------------------------------

/**
 * Load a user for `authenticate`; returns null if missing or not ACTIVE.
 * `passwordHash` is not selected. Status in DB is rechecked per request.
 * @param {string} userId
 * @returns {Promise<{id:string, role:string, artisanId:string|null}|null>}
 */
export async function findActiveUserForAuth(userId) {
  if (!mongoose.Types.ObjectId.isValid(userId)) return null;
  const user = await User.findOne({ _id: userId, status: ACTIVE }).lean();
  if (!user) return null;
  return { id: String(user._id), role: user.role, artisanId: objectIdString(user.artisanId) };
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

/**
 * @param {{identifier: string, password: string}} credentials
 * @param {{requestId?: string}} [context]
 * @returns {Promise<{token: string, user: object}>}
 */
export async function login(credentials, context = {}) {
  const identifier = String(credentials.identifier ?? '').trim();
  const password = credentials.password;

  // Identifier may be email or phone. Never let an object reach a Mongo filter.
  const isEmail = identifier.includes('@');
  const query = isEmail ? { email: identifier.toLowerCase() } : { phone: identifier };

  let user = null;
  if (identifier.length > 0) {
    user = await User.findOne(query).select('+passwordHash').lean();
  }

  const passwordOk = user ? await verifyPassword(String(password ?? ''), String(user.passwordHash ?? '')) : false;

  if (!user || !passwordOk || user.status !== ACTIVE) {
    // One generic failure; no account enumeration; no inactive/pending detail.
    throw AppError.unauthenticated(GENERIC_AUTH_FAILURE);
  }
  if (credentials.role && credentials.role !== user.role) {
    throw AppError.unauthenticated('Selected role does not match your account role');
  }

  const userId = String(user._id);
  const now = new Date();
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: now } });

  const env = getEnv();
  const token = jwt.sign(
    { sub: userId, role: user.role },
    env.JWT_SECRET,
    { algorithm: JWT_ALGORITHM, expiresIn: env.JWT_EXPIRES_IN },
  );

  await auditService.log({
    actorId: user._id,
    actorRole: user.role,
    action: 'LOGIN_SUCCESS',
    entityType: 'users',
    entityId: user._id,
    summary: `Login success for ${user.role} account`,
    requestId: context.requestId ?? null,
  });

  return { token, user: toLoginUser(user) };
}

/**
 * Public self-registration (`POST /api/auth/register`). Always creates a
 * `PENDING` account; never grants active permissions or issues a JWT.
 */
export async function register(input, context = {}) {
  const identifier = String(input.identifier ?? '').trim();
  const isEmail = identifier.includes('@');
  const emailVal = isEmail ? identifier.toLowerCase() : undefined;
  const phoneVal = isEmail ? undefined : identifier;

  const existing = await User.findOne(emailVal ? { email: emailVal } : { phone: phoneVal }).lean();
  if (existing) {
    throw new AppError('DUPLICATE', 409, 'An account with this email or phone already exists');
  }

  const passwordHash = await hashPassword(input.password);
  const created = await User.create({
    name: input.name.trim(),
    email: emailVal,
    phone: phoneVal,
    passwordHash,
    role: input.role,
    requestedRole: input.role,
    artisanId: null,
    status: PENDING,
    language: 'en',
    mustChangePassword: false,
  });

  await auditService.log({
    actorId: created._id,
    actorRole: created.role,
    action: 'USER_REGISTERED',
    entityType: 'users',
    entityId: created._id,
    summary: `Public registration submitted for role ${created.role} (PENDING)`,
    after: { role: created.role, status: PENDING },
    requestId: context.requestId ?? null,
  });

  return {
    user: toSafeUser(created.toObject()),
    message: 'Registration submitted and pending ADMIN approval',
  };
}

/** @param {string} userId */
export async function getCurrentUser(userId) {
  assertObjectId(userId);
  const user = await User.findById(userId).lean();
  if (!user) throw AppError.notFound('User not found');
  return toSafeUser(user);
}

/**
 * @param {string} userId
 * @param {{language: 'en'|'ta'}} patch
 * @param {{requestId?: string}} [context]
 */
export async function updateOwnLanguage(userId, patch, context = {}) {
  assertObjectId(userId);
  if (!LANGUAGES.includes(patch.language)) {
    throw new AppError('VALIDATION_ERROR', 422, 'language must be one of: en, ta');
  }
  const user = await User.findById(userId);
  if (!user) throw AppError.notFound('User not found');
  user.language = patch.language;
  await user.save();
  await auditService.log({
    actorId: user._id,
    actorRole: user.role,
    action: 'USER_UPDATED',
    entityType: 'users',
    entityId: user._id,
    summary: 'Language changed',
    after: { language: user.language },
    requestId: context.requestId ?? null,
  });
  return toSafeUser(user.toObject());
}

/**
 * @param {string} userId
 * @param {{currentPassword: string, newPassword: string}} body
 * @param {{requestId?: string}} [context]
 */
export async function changePassword(userId, body, context = {}) {
  assertObjectId(userId);
  assertValidPassword(body.newPassword);
  const userDoc = await User.findById(userId).select('+passwordHash');
  if (!userDoc) throw AppError.notFound('User not found');

  const currentOk = await verifyPassword(String(body.currentPassword ?? ''), String(userDoc.passwordHash ?? ''));
  if (!currentOk) throw AppError.unauthenticated('Current password is incorrect'); // safe; no secret echoed

  userDoc.passwordHash = await hashPassword(body.newPassword);
  userDoc.mustChangePassword = false;
  await userDoc.save();

  await auditService.log({
    actorId: userDoc._id,
    actorRole: userDoc.role,
    action: 'PASSWORD_CHANGED',
    entityType: 'users',
    entityId: userDoc._id,
    summary: 'Password changed by user',
    requestId: context.requestId ?? null,
  });
  return { changed: true };
}

// ---------------------------------------------------------------------------
// User management (ADMIN; MANAGER read in routes via permission)
// ---------------------------------------------------------------------------

/** @returns {Promise<object[]>} */
export async function listUsers() {
  const users = await User.find({}).sort({ createdAt: -1 }).lean();
  return users.map(toSafeUser);
}

/**
 * @param {object} input validated
 * @param {{actor?: {id?: string, role?: string}, requestId?: string}} context
 */
export async function createUser(input, context = {}) {
  const name = input.name.trim();
  const email = input.email ? String(input.email).trim().toLowerCase() : undefined;
  const phone = input.phone ? String(input.phone).trim() : undefined;

  if (!email && !phone) throw new AppError('VALIDATION_ERROR', 422, 'Email or phone is required');
  if (!ROLES.includes(input.role)) throw new AppError('VALIDATION_ERROR', 422, 'Invalid role');
  if (input.role === 'ARTISAN' && !input.artisanId) {
    throw new AppError('VALIDATION_ERROR', 422, 'ARTISAN accounts must have an artisanId', [
      { field: 'artisanId', message: 'Required for ARTISAN role' },
    ]);
  }
  if (input.artisanId) assertObjectId(String(input.artisanId), 'artisanId');

  const passwordHash = await hashPassword(input.tempPassword);

  const created = await User.create({
    name,
    email,
    phone,
    passwordHash,
    role: input.role,
    artisanId: input.artisanId ?? null,
    status: USER_STATUS.ACTIVE,
    language: input.language ?? 'en',
    mustChangePassword: input.mustChangePassword ?? true,
  });

  const safe = toSafeUser(created.toObject());
  const { actorId, actorRole, requestId } = requestContext(context);
  await auditService.log({
    actorId,
    actorRole,
    action: 'USER_CREATED',
    entityType: 'users',
    entityId: created._id,
    summary: `User created with role ${created.role}`,
    after: {
      name: created.name,
      email: created.email ?? null,
      phone: created.phone ?? null,
      role: created.role,
      artisanId: objectIdString(created.artisanId),
      status: created.status,
    },
    requestId,
  });

  return safe;
}

/**
 * `PATCH /api/users/:id` — role / status (+ no self elevation; last active
 * ADMIN protected). Unknown keys rejected upstream by Zod `.strict()`.
 * @param {string} id
 * @param {{role?: string, status?: 'ACTIVE'|'INACTIVE'}} changes
 * @param {{actor?: {id?: string, role?: string}, requestId?: string}} context
 */
export async function updateUser(id, changes, context = {}) {
  assertObjectId(id);
  const actorId = context.actor?.id ?? context.actorId ?? null;
  const actorRole = context.actor?.role ?? context.actorRole ?? null;
  const requestId = context.requestId ?? null;

  const user = await User.findById(id);
  if (!user) throw AppError.notFound('User not found');

  const existingRole = user.role;
  const existingStatus = user.status;
  const nextRole = changes.role ?? existingRole;
  const nextStatus = changes.status ?? existingStatus;

  // Do not allow users to elevate their own role.
  if (actorId && String(actorId) === id && changes.role !== undefined && changes.role !== existingRole) {
    throw AppError.forbidden('You cannot change your own role');
  }
  if (nextRole === 'ARTISAN' && nextStatus === ACTIVE && !user.artisanId) {
    if (user.phone) {
      const createdArtisan = await artisansService.createArtisan(
        { name: user.name, phone: user.phone, skills: ['WEAVING'] },
        { actorId, actorRole, requestId },
      );
      user.artisanId = createdArtisan.id;
    } else {
      throw new AppError('VALIDATION_ERROR', 422, 'ARTISAN accounts must have an artisanId or phone number', [
        { field: 'artisanId', message: 'Required for ARTISAN role' },
      ]);
    }
  }

  // Prevent losing the last active ADMIN (deactivation or role change).
  const currentlyActiveAdmin = existingRole === 'ADMIN' && existingStatus === ACTIVE;
  if (currentlyActiveAdmin && (nextRole !== 'ADMIN' || nextStatus !== ACTIVE)) {
    // Count other active admins in code (sanitizeFilter would wrap `$ne`); safe trusted query.
    const activeAdmins = await User.find({ role: 'ADMIN', status: ACTIVE }).select('_id').lean();
    const otherActiveAdmins = activeAdmins.filter((admin) => String(admin._id) !== String(user._id)).length;
    if (otherActiveAdmins === 0) {
      throw new AppError('INVALID_STATE', 409, 'Cannot deactivate or remove the last active ADMIN account');
    }
  }

  const before = { role: existingRole, status: existingStatus };
  user.role = nextRole;
  user.status = nextStatus;
  await user.save();
  const after = { role: user.role, status: user.status };

  const base = { actorId, actorRole, entityType: 'users', entityId: user._id, requestId };

  if (changes.role !== undefined && changes.role !== existingRole) {
    await auditService.log({
      ...base,
      action: 'USER_ROLE_CHANGED',
      summary: `Role changed from ${existingRole} to ${user.role}`,
      before: { role: existingRole },
      after: { role: user.role },
    });
  }
  if (changes.status !== undefined && changes.status !== existingStatus) {
    await auditService.log({
      ...base,
      action: user.status === ACTIVE ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      summary: `Account ${user.status === ACTIVE ? 'activated' : 'deactivated'}`,
      before: { status: existingStatus },
      after: { status: user.status },
    });
  }
  void before;
  void after;

  return toSafeUser(user.toObject());
}

/**
 * `POST /api/users/:id/reset-password` — admin reset. Returns temporary
 * password **once**. Never logged. `mustChangePassword`. Append-only audit.
 */
export async function resetPassword(id, context = {}) {
  assertObjectId(id);
  const user = await User.findById(id);
  if (!user) throw AppError.notFound('User not found');

  const temporaryPassword = randomBytes(12).toString('base64url'); // 16 chars; shown once
  const wasMustChange = user.mustChangePassword;
  user.passwordHash = await hashPassword(temporaryPassword);
  user.mustChangePassword = true;
  await user.save();

  const { actorId, actorRole, requestId } = requestContext(context);
  await auditService.log({
    actorId,
    actorRole,
    action: 'PASSWORD_RESET',
    entityType: 'users',
    entityId: user._id,
    summary: 'Admin reset password; temporary password issued',
    before: { mustChangePassword: wasMustChange },
    after: { mustChangePassword: true }, // NEVER include the password itself
    requestId,
  });

  return { id: String(user._id), temporaryPassword, mustChangePassword: true };
}

/** Seed helper — create hash. */
export async function buildPasswordHash(password) {
  return hashPassword(password);
}

export { INACTIVE };
