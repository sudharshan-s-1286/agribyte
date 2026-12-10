/** Thin orders controller. */
import * as ordersService from './orders.service.js';

function reqContext(req) { return { actor: req.user ? { id: req.user.id, role: req.user.role } : null, actorId: req.user?.id ?? null, actorRole: req.user?.role ?? null, requestId: req.id ?? req.requestId ?? null }; }

export async function listOrders(req, res) { const result = await ordersService.listOrders(req.query); res.json({ success: true, data: result.items, meta: result.meta }); }
export async function getOrder(req, res) { res.json({ success: true, data: await ordersService.getOrder(req.params.id) }); }
export async function createOrder(req, res) { res.status(201).json({ success: true, data: await ordersService.createOrder(req.body, reqContext(req)) }); }
export async function updateOrder(req, res) { res.json({ success: true, data: await ordersService.updateOrder(req.params.id, req.body, reqContext(req)) }); }
export async function checkMaterials(req, res) { res.json({ success: true, data: await ordersService.checkMaterials(req.params.id) }); }
export async function confirmOrder(req, res) {
  const context = reqContext(req);
  const data = await ordersService.confirmOrder(req.params.id, { idempotencyKey: req.headers['idempotency-key'], actorId: context.actorId, actorRole: context.actorRole, requestId: context.requestId });
  res.json({ success: true, data, meta: { replayed: Boolean(data.replayed) } });
}
export async function cancelOrder(req, res) { res.json({ success: true, data: await ordersService.cancelOrder(req.params.id, req.body, reqContext(req)) }); }
export async function deliverOrder(req, res) { res.json({ success: true, data: await ordersService.deliverOrder(req.params.id, req.body, reqContext(req)) }); }
