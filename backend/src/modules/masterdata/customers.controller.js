/** Thin customers controller. */
import * as customersService from './customers.service.js';

function reqContext(req) { return { actor: req.user ? { id: req.user.id, role: req.user.role } : null, requestId: req.id ?? req.requestId ?? null }; }

export async function listCustomers(req, res) { const result = await customersService.listCustomers(req.query); res.json({ success: true, data: result.items, meta: result.meta }); }
export async function getCustomer(req, res) { res.json({ success: true, data: await customersService.getCustomer(req.params.id) }); }
export async function createCustomer(req, res) { res.status(201).json({ success: true, data: await customersService.createCustomer(req.body, reqContext(req)) }); }
export async function updateCustomer(req, res) { res.json({ success: true, data: await customersService.updateCustomer(req.params.id, req.body, reqContext(req)) }); }
