/** Thin procurement controller. No business logic. */
import * as service from './purchaseOrders.service.js';

function reqContext(req) {
  return {
    actor: req.user ? { id: req.user.id, role: req.user.role } : null,
    actorId: req.user?.id ?? null,
    actorRole: req.user?.role ?? null,
    requestId: req.id ?? req.requestId ?? null,
  };
}

export async function listPurchaseOrders(req, res) {
  const result = await service.listPurchaseOrders(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}
export async function getPurchaseOrder(req, res) {
  res.json({ success: true, data: await service.getPurchaseOrder(req.params.id) });
}
export async function createPurchaseOrder(req, res) {
  res.status(201).json({ success: true, data: await service.createPurchaseOrder(req.body, reqContext(req)) });
}
export async function receivePurchaseOrder(req, res) {
  const context = reqContext(req);
  const data = await service.receivePurchaseOrder(req.params.id, req.body, {
    idempotencyKey: req.headers['idempotency-key'],
    actorId: context.actorId,
    actorRole: context.actorRole,
    requestId: context.requestId,
  });
  res.json({ success: true, data, meta: { replayed: Boolean(data.replayed) } });
}
export async function cancelPurchaseOrder(req, res) {
  res.json({ success: true, data: await service.cancelPurchaseOrder(req.params.id, req.body, reqContext(req)) });
}
