/** Thin production entry controller. Artisan identity always comes from the token. */
import * as service from './productionEntries.service.js';

function contextOf(req) {
  return {
    actorId: req.user?.id ?? null,
    actorRole: req.user?.role ?? null,
    artisanId: req.user?.artisanId ?? null,
    requestId: req.id ?? req.requestId ?? null,
  };
}

export async function createEntry(req, res) {
  res.status(201).json({ success: true, data: await service.createEntry(req.body, contextOf(req)) });
}

export async function listEntries(req, res) {
  const query = { ...req.query };
  const options = req.user?.role === 'ARTISAN' ? { artisanId: req.user.artisanId } : {};
  const result = await service.listEntries(query, options);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function verifyEntry(req, res) {
  res.json({ success: true, data: await service.verifyEntry(req.params.id, req.body, contextOf(req)) });
}

export async function verifyEntriesBulk(req, res) {
  res.json({ success: true, data: await service.verifyEntriesBulk(req.body.ids, contextOf(req)) });
}

export async function rejectEntry(req, res) {
  res.json({ success: true, data: await service.rejectEntry(req.params.id, req.body, contextOf(req)) });
}
