/** Suppliers service. */
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { nextSequence, padSequence, raiseSequenceToAtLeast } from '../../common/utils/sequence.js';
import { escapeRegex, pagination, pageMeta, safeSort } from '../../common/utils/pagination.js';
import { auditService } from '../../common/audit/audit.service.js';
import * as inventoryService from '../inventory/inventory.service.js';
import { Supplier } from './supplier.model.js';

const SORT_FIELDS = ['supplierNo', 'name', 'phone', 'createdAt', 'updatedAt', 'status', 'leadTimeDays'];

function contextActor(context = {}) { return { actorId: context.actor?.id ?? context.actorId ?? null, actorRole: context.actor?.role ?? context.actorRole ?? null, requestId: context.requestId ?? null }; }

function serializeSupplier(supplier) {
  return {
    id: String(supplier._id ?? supplier.id),
    supplierNo: supplier.supplierNo,
    name: supplier.name,
    contactPerson: supplier.contactPerson ?? '',
    phone: supplier.phone ?? '',
    address: supplier.address ?? '',
    materialIds: (supplier.materialIds ?? []).map(String),
    leadTimeDays: Number(supplier.leadTimeDays ?? 0),
    status: supplier.status ?? 'ACTIVE',
    createdAt: supplier.createdAt ?? null,
    updatedAt: supplier.updatedAt ?? null,
  };
}

async function validateMaterialIds(materialIds = []) {
  for (const id of materialIds) assertObjectId(String(id), 'materialId');
  if (!(await inventoryService.materialsExist(materialIds.map(String)))) throw new AppError('VALIDATION_ERROR', 422, 'One or more supplier materials do not exist');
}

async function allocateSupplierNo() {
  for (;;) {
    const seq = await nextSequence('supplier');
    const supplierNo = `SUP-${padSequence(seq)}`;
    if (!(await Supplier.exists({ supplierNo }))) return supplierNo;
  }
}

/** @param {object} input @param {object} [context] */
export async function createSupplier(input, context = {}) {
  await validateMaterialIds(input.materialIds ?? []);
  const supplierNo = await allocateSupplierNo();
  const created = await Supplier.create({ ...input, supplierNo, materialIds: input.materialIds ?? [], status: input.status ?? 'ACTIVE' });
  const audit = contextActor(context);
  await auditService.log({ ...audit, action: 'SUPPLIER_CREATED', entityType: 'suppliers', entityId: created._id, summary: `Supplier ${created.supplierNo} created`, after: { supplierNo, name: created.name } });
  return serializeSupplier(created.toObject());
}

/** @param {string} id @param {Record<string,unknown>} patch @param {object} [context] */
export async function updateSupplier(id, patch, context = {}) {
  assertObjectId(id);
  const supplier = await Supplier.findById(id);
  if (!supplier) throw AppError.notFound('Supplier not found');
  if (Object.prototype.hasOwnProperty.call(patch, 'materialIds')) await validateMaterialIds(patch.materialIds ?? []);
  const before = { name: supplier.name, status: supplier.status, materialIds: (supplier.materialIds ?? []).map(String) };
  const allowed = ['name', 'contactPerson', 'phone', 'address', 'materialIds', 'leadTimeDays', 'status'];
  for (const field of allowed) if (Object.prototype.hasOwnProperty.call(patch, field)) supplier[field] = patch[field];
  await supplier.save();
  const audit = contextActor(context);
  await auditService.log({ ...audit, action: 'SUPPLIER_UPDATED', entityType: 'suppliers', entityId: supplier._id, summary: `Supplier ${supplier.supplierNo} updated`, before, after: { name: supplier.name, status: supplier.status } });
  return serializeSupplier(supplier.toObject());
}

/** @param {string} id */
export async function getSupplier(id) { assertObjectId(id); const supplier = await Supplier.findById(id).lean(); if (!supplier) throw AppError.notFound('Supplier not found'); return serializeSupplier(supplier); }
export async function findSupplierByNo(supplierNo) { const s = await Supplier.findOne({ supplierNo }).lean(); return s ? serializeSupplier(s) : null; }

/** Seed helper; no overwrite. */
export async function createDemoSupplierIfAbsent(input, supplierNo, context = {}) {
  const existing = await Supplier.findOne({ supplierNo }).lean();
  if (existing) return { record: serializeSupplier(existing), created: false };
  await validateMaterialIds(input.materialIds ?? []);
  const created = await Supplier.create({ ...input, supplierNo, materialIds: input.materialIds ?? [], status: 'ACTIVE' });
  const match = /^SUP-(\d+)$/.exec(supplierNo);
  if (match) await raiseSequenceToAtLeast('supplier', Number(match[1]));
  const audit = contextActor(context);
  await auditService.log({ ...audit, action: 'SUPPLIER_CREATED', entityType: 'suppliers', entityId: created._id, summary: `Supplier ${supplierNo} created`, after: { supplierNo, name: created.name } });
  return { record: serializeSupplier(created.toObject()), created: true };
}

/** @param {{page?:number,limit?:number,q?:string,status?:string,sort?:string}} query */
export async function listSuppliers(query = {}) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.q) { const regex = new RegExp(escapeRegex(query.q), 'i'); filter.$or = [{ name: regex }, { supplierNo: regex }, { contactPerson: regex }, { phone: regex }]; }
  const { page, limit, skip } = pagination(query);
  const sort = safeSort(query.sort, SORT_FIELDS, 'name');
  const [docs, total] = await Promise.all([Supplier.find(filter).sort(sort).skip(skip).limit(limit).lean(), Supplier.countDocuments(filter)]);
  return { items: docs.map(serializeSupplier), meta: pageMeta(total, page, limit) };
}

/** Validate a preferred supplier ObjectId if present. */
export async function assertSupplierExists(id) { assertObjectId(String(id), 'preferredSupplierId'); if (!(await Supplier.exists({ _id: id }))) throw new AppError('VALIDATION_ERROR', 422, 'Supplier does not exist'); }
