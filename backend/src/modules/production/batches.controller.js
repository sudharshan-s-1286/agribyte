/** Thin production batch controller. No business logic. */
import * as service from './batches.service.js';

function contextOf(req) {
  return {
    actor: req.user ? { id: req.user.id, role: req.user.role } : null,
    actorId: req.user?.id ?? null,
    actorRole: req.user?.role ?? null,
    requestId: req.id ?? req.requestId ?? null,
  };
}

function selfOptions(req) {
  return req.user?.role === 'ARTISAN' ? { artisanId: req.user.artisanId } : {};
}

export async function listBatches(req, res) {
  const result = await service.listBatches(req.query, selfOptions(req));
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function getBatch(req, res) {
  res.json({ success: true, data: await service.getBatch(req.params.id, selfOptions(req)) });
}

export async function createBatch(req, res) {
  res.status(201).json({ success: true, data: await service.createBatch(req.body, contextOf(req)) });
}

export async function issueMaterials(req, res) {
  const data = await service.issueMaterials(req.params.id, {
    idempotencyKey: req.headers['idempotency-key'],
    actorId: req.user?.id ?? null,
    actorRole: req.user?.role ?? null,
    requestId: req.id ?? req.requestId ?? null,
  });
  res.json({ success: true, data, meta: { replayed: Boolean(data.replayed) } });
}

export async function listAssignments(req, res) {
  const options = selfOptions(req);
  res.json({ success: true, data: await service.listAssignments(req.params.id, options) });
}

export async function createAssignment(req, res) {
  res.status(201).json({ success: true, data: await service.createAssignment(req.params.id, req.body, contextOf(req)) });
}

export async function closeBatch(req, res) {
  res.json({ success: true, data: await service.closeBatch(req.params.id, contextOf(req)) });
}
