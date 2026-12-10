/** Thin inventory controller. */
import * as inventoryService from './inventory.service.js';

export async function reconcile(req, res) { const data = await inventoryService.reconcile(req.query.materialId ?? null); res.json({ success: true, data }); }
export async function listMovements(req, res) { const result = await inventoryService.listStockMovements(req.query); res.json({ success: true, data: result.items, meta: result.meta }); }
