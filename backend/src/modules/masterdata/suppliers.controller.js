/** Thin suppliers controller. */
import * as suppliersService from './suppliers.service.js';

function reqContext(req) { return { actor: req.user ? { id: req.user.id, role: req.user.role } : null, requestId: req.id ?? req.requestId ?? null }; }
export async function listSuppliers(req, res) { const result = await suppliersService.listSuppliers(req.query); res.json({ success: true, data: result.items, meta: result.meta }); }
export async function createSupplier(req, res) { res.status(201).json({ success: true, data: await suppliersService.createSupplier(req.body, reqContext(req)) }); }
export async function updateSupplier(req, res) { res.json({ success: true, data: await suppliersService.updateSupplier(req.params.id, req.body, reqContext(req)) }); }
