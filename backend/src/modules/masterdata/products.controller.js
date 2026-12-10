/** Thin products + BOM controller. */
import * as productsService from './products.service.js';
import { AppError } from '../../common/errors/AppError.js';

function reqContext(req) { return { actor: req.user ? { id: req.user.id, role: req.user.role } : null, requestId: req.id ?? req.requestId ?? null }; }

export async function listProducts(req, res) { const result = await productsService.listProducts(req.query); res.json({ success: true, data: result.items, meta: result.meta }); }
export async function getProduct(req, res) { res.json({ success: true, data: await productsService.getProduct(req.params.id) }); }
export async function createProduct(req, res) { res.status(201).json({ success: true, data: await productsService.createProduct(req.body, reqContext(req)) }); }
export async function getBom(req, res) { const bom = await productsService.getActiveBom(req.params.id); if (!bom) throw AppError.notFound('No active BOM for product'); res.json({ success: true, data: bom }); }
export async function updateBom(req, res) { res.json({ success: true, data: await productsService.updateBom(req.params.id, req.body.lines, reqContext(req)) }); }
export async function calculateBom(req, res) { res.json({ success: true, data: await productsService.calculateBom(req.params.id, req.query.qty) }); }
