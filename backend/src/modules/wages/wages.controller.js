/** Thin wages & payments controller. No business logic. */
import * as wagesService from './wages.service.js';
import * as paymentsService from './payments.service.js';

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

export async function listWageRates(req, res) {
  const result = await wagesService.listWageRates(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function createWageRate(req, res) {
  res.status(201).json({ success: true, data: await wagesService.createWageRate(req.body, contextOf(req)) });
}

export async function previewWages(req, res) {
  res.json({ success: true, data: await wagesService.previewWages(req.query) });
}

export async function runWages(req, res) {
  res.status(201).json({ success: true, data: await wagesService.runWages(req.body, contextOf(req)) });
}

export async function listWages(req, res) {
  const result = await wagesService.listWages(req.query, selfOptions(req));
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function createPayment(req, res) {
  const data = await paymentsService.createPayment(req.body, {
    ...contextOf(req),
    idempotencyKey: req.headers['idempotency-key'],
  });
  res.status(data.replayed ? 200 : 201).json({ success: true, data, meta: { replayed: Boolean(data.replayed) } });
}

export async function listPayments(req, res) {
  const result = await paymentsService.listPayments(req.query, selfOptions(req));
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function getPayment(req, res) {
  res.json({ success: true, data: await paymentsService.getPayment(req.params.id, selfOptions(req)) });
}

export async function reconcilePayment(req, res) {
  const data = await paymentsService.reconcilePayment(req.params.id, contextOf(req));
  res.json({ success: true, data, meta: { replayed: Boolean(data.replayed) } });
}
