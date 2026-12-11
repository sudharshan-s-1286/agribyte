/**
 * Thin controllers. No business logic; call one service function; shape the
 * `{ success: true, data }` envelope. Never touch models.
 */
import * as authService from './auth.service.js';

function requestId(req) {
  return req.id ?? req.requestId ?? null;
}

function actor(req) {
  return req.user ? { id: req.user.id, role: req.user.role } : null;
}

/** POST /api/auth/login */
export async function login(req, res) {
  const data = await authService.login(req.body, { requestId: requestId(req) });
  res.status(200).json({ success: true, data });
}

/** POST /api/auth/register */
export async function register(req, res) {
  const data = await authService.register(req.body, { requestId: requestId(req) });
  res.status(201).json({ success: true, data });
}

/** GET /api/auth/me */
export async function me(req, res) {
  const data = await authService.getCurrentUser(req.user.id);
  res.status(200).json({ success: true, data });
}

/** PATCH /api/auth/me */
export async function updateMe(req, res) {
  const data = await authService.updateOwnLanguage(req.user.id, req.body, { requestId: requestId(req) });
  res.status(200).json({ success: true, data });
}

/** POST /api/auth/change-password */
export async function changePassword(req, res) {
  const data = await authService.changePassword(req.user.id, req.body, { requestId: requestId(req) });
  res.status(200).json({ success: true, data });
}
