/**
 * `authenticate` — verifies a Bearer JWT (HS256), loads the user fresh from
 * MongoDB by `sub`, rejects missing / INACTIVE users. On every authenticated
 * request the account status in the database is re-checked. Sets
 * `req.user = { id, role, artisanId }`. 401 for invalid / expired / deactivated.
 */
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { getEnv } from '../../config/env.js';
import { JWT_ALGORITHM, OBJECT_ID_REGEX } from '../../config/constants.js';
import { AppError } from '../errors/AppError.js';
// NOTE: user model is owned by `auth`; authenticate reads it via the auth
// service boundary, never re-implementing persistence.
import { findActiveUserForAuth } from '../../modules/auth/auth.service.js';

const GENERIC_MESSAGE = 'Authentication required. Please log in.';

/**
 * @param {import('express').Request} req
 * @param {import('express').Response} _res
 * @param {import('express').NextFunction} next
 */
export async function authenticate(req, _res, next) {
  try {
    const header = req.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
      throw AppError.unauthenticated(GENERIC_MESSAGE);
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) throw AppError.unauthenticated(GENERIC_MESSAGE);

    let payload;
    try {
      const env = getEnv();
      payload = jwt.verify(token, env.JWT_SECRET, { algorithms: [JWT_ALGORITHM] });
    } catch {
      // Invalid signature, expired, malformed, wrong algorithm…
      throw AppError.unauthenticated(GENERIC_MESSAGE);
    }

    const subject = /** @type {{sub?: unknown}} */ (payload)?.sub;
    if (typeof subject !== 'string' || !OBJECT_ID_REGEX.test(subject) || !mongoose.Types.ObjectId.isValid(subject)) {
      throw AppError.unauthenticated(GENERIC_MESSAGE);
    }

    // Re-read current database state; JWT claims are not authoritative.
    const user = await findActiveUserForAuth(subject);
    if (!user) throw AppError.unauthenticated(GENERIC_MESSAGE); // includes INACTIVE + deleted

    req.user = {
      id: user.id,
      role: user.role,
      artisanId: user.artisanId,
    };
    return next();
  } catch (err) {
    return next(err);
  }
}

export default authenticate;
