/**
 * `authorize(permission)` — checks `req.user.role` against the single central
 * `PERMISSIONS` map. No scattered role checks. 401 if not authenticated, 403
 * if the role lacks the permission. Frontend hiding menu items is cosmetic;
 * this server check is the authority.
 */
import { PERMISSIONS } from '../../config/permissions.js';
import { AppError } from '../errors/AppError.js';

/**
 * @param {string} permission e.g. 'orders:confirm', 'po:receive',
 *   'inspection:create', 'wages:run', 'payments:create', 'entries:create'
 * @returns {import('express').RequestHandler}
 */
export function authorize(permission) {
  return (req, _res, next) => {
    if (!req.user) return next(AppError.unauthenticated('Authentication required'));
    const allowed = PERMISSIONS[permission] ?? [];
    if (!allowed.includes(req.user.role)) {
      return next(AppError.forbidden(`Role ${req.user.role} lacks permission "${permission}"`));
    }
    return next();
  };
}

export default authorize;
