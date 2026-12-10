/** Thin raw-materials controller. */
import * as inventoryService from './inventory.service.js';

function reqContext(req) { return { actorId: req.user?.id ?? null, actorRole: req.user?.role ?? null, requestId: req.id ?? req.requestId ?? null }; }
export async function listMaterials(req, res) { const result = await inventoryService.listMaterials(req.query); res.json({ success: true, data: result.items, meta: result.meta }); }
export async function getMaterial(req, res) { res.json({ success: true, data: await inventoryService.getMaterial(req.params.id) }); }
export async function createMaterial(req, res) { res.status(201).json({ success: true, data: await inventoryService.createMaterial(req.body, reqContext(req)) }); }
export async function updateMaterial(req, res) { res.json({ success: true, data: await inventoryService.updateMaterial(req.params.id, req.body, reqContext(req)) }); }
