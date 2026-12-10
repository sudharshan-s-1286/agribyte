/** Artisan roster service. No ID/bank/photo fields (privacy by design). */
import { randomBytes } from 'node:crypto';
import { AppError } from '../../common/errors/AppError.js';
import { assertObjectId } from '../../common/utils/objectId.js';
import { nextSequence, padSequence } from '../../common/utils/sequence.js';
import { pagination, pageMeta, escapeRegex, safeSort } from '../../common/utils/pagination.js';
import { auditService } from '../../common/audit/audit.service.js';
import * as authService from '../auth/auth.service.js';
import { Artisan } from './artisan.model.js';

const SORT_FIELDS = ['artisanNo', 'name', 'village', 'joinedOn', 'status', 'createdAt', 'updatedAt'];

function serializeArtisan(doc) {
  const raw = doc?.toObject ? doc.toObject() : doc;
  return {
    id: String(raw._id ?? raw.id),
    artisanNo: raw.artisanNo,
    name: raw.name,
    nameTa: raw.nameTa ?? '',
    phone: raw.phone ?? '',
    village: raw.village ?? '',
    skills: [...(raw.skills ?? [])],
    joinedOn: raw.joinedOn ? new Date(raw.joinedOn).toISOString().slice(0, 10) : null,
    paymentPreference: raw.paymentPreference ?? 'CASH',
    status: raw.status ?? 'ACTIVE',
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

async function allocateArtisanNo() {
  for (;;) {
    const seq = await nextSequence('artisan');
    const artisanNo = `ART-${padSequence(seq, 3)}`;
    if (!(await Artisan.exists({ artisanNo }))) return artisanNo;
  }
}

/** @param {object} input @param {object} [context] */
export async function createArtisan(input, context = {}) {
  const actorRole = context.actor?.role ?? context.actorRole ?? null;
  if (input.createLogin === true) {
    if (actorRole !== 'ADMIN') throw new AppError('FORBIDDEN', 403, 'Only ADMIN may create a login for an artisan');
    if (!input.phone) throw new AppError('VALIDATION_ERROR', 422, 'A phone number is required to create an artisan login');
  }
  const skills = [...new Set((input.skills ?? []).map((s) => String(s).trim()).filter(Boolean))];
  const artisanNo = await allocateArtisanNo();
  const created = await Artisan.create({
    artisanNo,
    name: input.name,
    nameTa: input.nameTa ?? '',
    phone: input.phone ?? '',
    village: input.village ?? '',
    skills,
    joinedOn: input.joinedOn ? new Date(`${input.joinedOn}T00:00:00Z`) : null,
    paymentPreference: input.paymentPreference ?? 'CASH',
    status: input.status ?? 'ACTIVE',
  });

  const actorId = context.actor?.id ?? context.actorId ?? null;
  await auditService.log({
    actorId,
    actorRole,
    action: 'ARTISAN_CREATED',
    entityType: 'artisans',
    entityId: created._id,
    summary: `Artisan ${created.artisanNo} created`,
    after: { artisanNo, name: created.name, skills, status: created.status },
    requestId: context.requestId ?? null,
  });

  let login = null;
  if (input.createLogin === true) {
    if (actorRole !== 'ADMIN') throw new AppError('FORBIDDEN', 403, 'Only ADMIN may create a login for an artisan');
    if (!created.phone) throw new AppError('VALIDATION_ERROR', 422, 'A phone number is required to create an artisan login');
    const tempPassword = randomBytes(18).toString('base64url').slice(0, 16);
    const user = await authService.createUser(
      {
        name: created.name,
        phone: created.phone,
        role: 'ARTISAN',
        artisanId: String(created._id),
        tempPassword,
        mustChangePassword: true,
      },
      { actor: { id: actorId, role: actorRole }, requestId: context.requestId ?? null },
    );
    // Returned once to the administrator; never logged or audited.
    login = { userId: user.id, tempPassword };
  }

  return { ...serializeArtisan(created), login };
}

/** @param {string} id */
export async function getArtisan(id) {
  assertObjectId(id);
  const artisan = await Artisan.findById(id).lean();
  if (!artisan) throw AppError.notFound('Artisan not found');
  return serializeArtisan(artisan);
}

/** @param {object} query */
export async function listArtisans(query = {}) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.skill) filter.skills = query.skill;
  if (query.q) {
    const regex = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ artisanNo: regex }, { name: regex }, { nameTa: regex }, { village: regex }, { phone: regex }, { skills: regex }];
  }
  const { page, limit, skip } = pagination(query);
  const sort = safeSort(query.sort, SORT_FIELDS, 'name');
  const [docs, total] = await Promise.all([
    Artisan.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    Artisan.countDocuments(filter),
  ]);
  return { items: docs.map(serializeArtisan), meta: pageMeta(total, page, limit) };
}

/** @param {string} id @param {object} patch @param {object} [context] */
export async function updateArtisan(id, patch, context = {}) {
  assertObjectId(id);
  const artisan = await Artisan.findById(id);
  if (!artisan) throw AppError.notFound('Artisan not found');
  const before = { name: artisan.name, phone: artisan.phone, skills: [...artisan.skills], status: artisan.status };
  for (const field of ['name', 'nameTa', 'phone', 'village', 'paymentPreference', 'status']) {
    if (Object.prototype.hasOwnProperty.call(patch, field)) artisan[field] = patch[field];
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'skills')) {
    artisan.skills = [...new Set((patch.skills ?? []).map((s) => String(s).trim()).filter(Boolean))];
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'joinedOn')) {
    artisan.joinedOn = patch.joinedOn ? new Date(`${patch.joinedOn}T00:00:00Z`) : null;
  }
  await artisan.save();
  await auditService.log({
    actorId: context.actor?.id ?? context.actorId ?? null,
    actorRole: context.actor?.role ?? context.actorRole ?? null,
    action: 'ARTISAN_UPDATED',
    entityType: 'artisans',
    entityId: artisan._id,
    summary: `Artisan ${artisan.artisanNo} updated`,
    before,
    after: { name: artisan.name, phone: artisan.phone, skills: [...artisan.skills], status: artisan.status },
    requestId: context.requestId ?? null,
  });
  return serializeArtisan(artisan);
}

/** Cross-module service read; never exposes the model. */
export async function getArtisanForService(id, session = null) {
  assertObjectId(id);
  const artisan = await Artisan.findById(id).session(session).lean();
  if (!artisan) throw AppError.notFound('Artisan not found');
  return serializeArtisan(artisan);
}

export async function listActiveArtisanIds() {
  const docs = await Artisan.find({ status: 'ACTIVE' }).select('_id').lean();
  return docs.map((d) => String(d._id));
}

export { serializeArtisan };
