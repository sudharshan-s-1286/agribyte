/**
 * `scopeToSelf` — artisan isolation. `artisanId` is ALWAYS derived from
 * `req.user`, never from client-supplied `query`, `body` or `params`. Any
 * client-sent `artisanId` is stripped/overwritten. For `/me/*`, this is
 * mandatory. An artisan account without `artisanId` cannot proceed.
 */
import { AppError } from '../errors/AppError.js';

/**
 * @param {import('express').Request} req
 * @param {import('express').Response} _res
 * @param {import('express').NextFunction} next
 */
export function scopeToSelf(req, _res, next) {
  if (!req.user) return next(AppError.unauthenticated('Authentication required'));

  const artisanId = req.user.artisanId ? String(req.user.artisanId) : null;

  // Strip any client attempt to choose another artisan.
  if (req.query && typeof req.query === 'object' && 'artisanId' in req.query) {
    delete /** @type {Record<string, unknown>} */ (req.query).artisanId;
  }
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body) && 'artisanId' in req.body) {
    delete /** @type {Record<string, unknown>} */ (req.body).artisanId;
  }
  if (req.params && typeof req.params === 'object' && 'artisanId' in req.params) {
    delete /** @type {Record<string, unknown>} */ (req.params).artisanId;
  }

  req.artisanId = artisanId;
  req.scope = { ...(req.scope ?? {}), artisanId };

  if (req.user.role === 'ARTISAN' && !artisanId) {
    return next(AppError.forbidden('Artisan account is not linked to an artisan record'));
  }
  return next();
}

export default scopeToSelf;
