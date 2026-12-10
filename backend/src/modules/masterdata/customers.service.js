/** Customers service. Business rules; controllers stay thin. */
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { nextSequence, padSequence, raiseSequenceToAtLeast } from '../../common/utils/sequence.js';
import { escapeRegex, pagination, pageMeta, safeSort } from '../../common/utils/pagination.js';
import { auditService } from '../../common/audit/audit.service.js';
import { Customer } from './customer.model.js';

const SORT_FIELDS = ['customerNo', 'name', 'phone', 'createdAt', 'updatedAt', 'status', 'type'];

function contextActor(context = {}) {
  return { actorId: context.actor?.id ?? context.actorId ?? null, actorRole: context.actor?.role ?? context.actorRole ?? null, requestId: context.requestId ?? null };
}

function serializeCustomer(customer) {
  return {
    id: String(customer._id ?? customer.id),
    customerNo: customer.customerNo,
    name: customer.name,
    type: customer.type,
    phone: customer.phone,
    email: customer.email ?? '',
    address: {
      line1: customer.address?.line1 ?? '',
      village: customer.address?.village ?? '',
      district: customer.address?.district ?? '',
      state: customer.address?.state ?? '',
      pincode: customer.address?.pincode ?? '',
    },
    notes: customer.notes ?? '',
    status: customer.status,
    createdAt: customer.createdAt ?? null,
    updatedAt: customer.updatedAt ?? null,
  };
}

async function allocateCustomerNo() {
  for (;;) {
    const seq = await nextSequence('customer');
    const customerNo = `CUST-${padSequence(seq)}`;
    if (!(await Customer.exists({ customerNo }))) return customerNo;
  }
}

/** Seed helper: idempotently create a known fictional customer; no overwrite. */
export async function findCustomerByNo(customerNo) { return Customer.findOne({ customerNo }).lean(); }

/** @param {string} customerNo @param {number} value */
export async function raiseCustomerCounterToAtLeast(customerNo, value) { await raiseSequenceToAtLeast('customer', value); void customerNo; }

/**
 * @param {object} input
 * @param {{actor?:{id?:string,role?:string},actorId?:string,actorRole?:string,requestId?:string}} [context]
 */
export async function createCustomer(input, context = {}) {
  const customerNo = await allocateCustomerNo();
  const created = await Customer.create({ ...input, customerNo, status: input.status ?? 'ACTIVE' });
  const safe = serializeCustomer(created.toObject());
  const audit = contextActor(context);
  await auditService.log({
    ...audit, action: 'CUSTOMER_CREATED', entityType: 'customers', entityId: created._id,
    summary: `Customer ${created.customerNo} created`, after: { customerNo, name: created.name, type: created.type, status: created.status },
  });
  return safe;
}

/** @param {string} id @param {Record<string,unknown>} patch @param {object} [context] */
export async function updateCustomer(id, patch, context = {}) {
  assertObjectId(id);
  const customer = await Customer.findById(id);
  if (!customer) throw AppError.notFound('Customer not found');
  const before = { name: customer.name, type: customer.type, phone: customer.phone, status: customer.status };
  const allowed = ['name', 'type', 'phone', 'email', 'address', 'notes', 'status'];
  for (const field of allowed) {
    if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
    if (field === 'address') customer.address = { ...(customer.address?.toObject?.() ?? customer.address ?? {}), ...(patch.address ?? {}) };
    else customer[field] = patch[field];
  }
  await customer.save();
  const audit = contextActor(context);
  await auditService.log({
    ...audit, action: 'CUSTOMER_UPDATED', entityType: 'customers', entityId: customer._id,
    summary: `Customer ${customer.customerNo} updated`, before, after: { name: customer.name, type: customer.type, phone: customer.phone, status: customer.status },
  });
  return serializeCustomer(customer.toObject());
}

/** @param {string} id */
export async function getCustomer(id) {
  assertObjectId(id);
  const customer = await Customer.findById(id).lean();
  if (!customer) throw AppError.notFound('Customer not found');
  return serializeCustomer(customer);
}

/** Seed helper: insert known record if absent; never overwrite. */
export async function createDemoCustomerIfAbsent(input, customerNo, context = {}) {
  const existing = await Customer.findOne({ customerNo }).lean();
  if (existing) return { record: serializeCustomer(existing), created: false };
  const created = await Customer.create({ ...input, customerNo, status: 'ACTIVE' });
  const match = /^CUST-(\d+)$/.exec(customerNo);
  if (match) await raiseSequenceToAtLeast('customer', Number(match[1]));
  const audit = contextActor(context);
  await auditService.log({ ...audit, action: 'CUSTOMER_CREATED', entityType: 'customers', entityId: created._id, summary: `Customer ${customerNo} created`, after: { customerNo, name: created.name } });
  return { record: serializeCustomer(created.toObject()), created: true };
}

/**
 * @param {{page?:number,limit?:number,q?:string,status?:string,sort?:string}} query
 */
export async function listCustomers(query = {}) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.q) {
    const regex = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ name: regex }, { customerNo: regex }, { phone: regex }, { email: regex }];
  }
  const { page, limit, skip } = pagination(query);
  const sort = safeSort(query.sort, SORT_FIELDS, '-createdAt');
  const [docs, total] = await Promise.all([
    Customer.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    Customer.countDocuments(filter),
  ]);
  return { items: docs.map(serializeCustomer), meta: pageMeta(total, page, limit) };
}
