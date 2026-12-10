/** Thin quality inspection controller. No business logic. */
import * as service from './quality.service.js';

function contextOf(req) {
  return {
    actor: req.user ? { id: req.user.id, role: req.user.role } : null,
    actorId: req.user?.id ?? null,
    actorRole: req.user?.role ?? null,
    requestId: req.id ?? req.requestId ?? null,
  };
}

export async function listQueue(req, res) {
  const result = await service.listQueue(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function listInspections(req, res) {
  const result = await service.listInspections(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function createInspection(req, res) {
  const data = await service.createInspection(req.params.id, req.body, {
    ...contextOf(req),
    idempotencyKey: req.headers['idempotency-key'],
  });
  res.status(data.replayed ? 200 : 201).json({ success: true, data, meta: { replayed: Boolean(data.replayed) } });
}
