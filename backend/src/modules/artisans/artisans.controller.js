/** Thin artisan controller. */
import * as service from './artisans.service.js';

function reqContext(req) {
  return {
    actor: req.user ? { id: req.user.id, role: req.user.role } : null,
    actorId: req.user?.id ?? null,
    actorRole: req.user?.role ?? null,
    requestId: req.id ?? req.requestId ?? null,
  };
}

export async function listArtisans(req, res) {
  const result = await service.listArtisans(req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}
export async function getArtisan(req, res) {
  res.json({ success: true, data: await service.getArtisan(req.params.id) });
}
export async function createArtisan(req, res) {
  res.status(201).json({ success: true, data: await service.createArtisan(req.body, reqContext(req)) });
}
export async function updateArtisan(req, res) {
  res.json({ success: true, data: await service.updateArtisan(req.params.id, req.body, reqContext(req)) });
}
