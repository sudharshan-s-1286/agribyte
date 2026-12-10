/**
 * Thin user-management controllers. ADMIN permission enforced in routes;
 * MANAGER read in routes. Controllers contain no business logic.
 */
import * as usersService from './auth.service.js';

function requestId(req) {
  return req.id ?? req.requestId ?? null;
}

function actor(req) {
  return req.user ? { id: req.user.id, role: req.user.role } : null;
}

function context(req) {
  return { actor: actor(req), requestId: requestId(req) };
}

/** GET /api/users */
export async function listUsers(_req, res) {
  const data = await usersService.listUsers();
  res.status(200).json({ success: true, data });
}

/** POST /api/users */
export async function createUser(req, res) {
  const data = await usersService.createUser(req.body, context(req));
  res.status(201).json({ success: true, data });
}

/** PATCH /api/users/:id */
export async function updateUser(req, res) {
  const data = await usersService.updateUser(req.params.id, req.body, context(req));
  res.status(200).json({ success: true, data });
}

/** POST /api/users/:id/reset-password */
export async function resetPassword(req, res) {
  const data = await usersService.resetPassword(req.params.id, context(req));
  res.status(200).json({ success: true, data });
}
