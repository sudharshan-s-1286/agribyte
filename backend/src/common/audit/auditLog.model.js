/**
 * `auditLogs` — append-only. Fields per Section 12.2 / M1. Blocks update and
 * delete at the Mongoose layer; no routes exist. Sanitized `before`/`after`
 * snapshots contain changed, non-sensitive fields only. Never passwords,
 * password hashes, JWTs, secrets. Callers use `audit.service`, not this model.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const auditLogSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: { type: String, trim: true, maxlength: 50, default: null },
    action: { type: String, required: true, trim: true, maxlength: 80 },
    entityType: { type: String, required: true, trim: true, maxlength: 80 },
    entityId: { type: Schema.Types.ObjectId, required: true },
    summary: { type: String, trim: true, maxlength: 500, default: '' },
    /** Sanitized snapshot of changed, non-sensitive fields. */
    before: { type: Schema.Types.Mixed, default: null },
    /** Sanitized snapshot of changed, non-sensitive fields. */
    after: { type: Schema.Types.Mixed, default: null },
    requestId: { type: String, trim: true, maxlength: 128, default: null },
    at: { type: Date, default: Date.now, required: true },
  },
  { strict: true, timestamps: false },
);

auditLogSchema.index({ entityType: 1, entityId: 1, at: -1 });
auditLogSchema.index({ actorId: 1, at: -1 });
auditLogSchema.index({ at: -1 });

const APPEND_ONLY = 'auditLogs are append-only; updates and deletes are not permitted';

const block = async () => {
  throw new Error(APPEND_ONLY);
};

// Query-level blocks
for (const op of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
  'findOneAndRemove',
]) {
  auditLogSchema.pre(op, block);
}

// bulkWrite is blocked entirely; use `AuditLog.create` for append-only inserts.
auditLogSchema.pre('bulkWrite', block);

// Document-level blocks
auditLogSchema.pre('save', function (next) {
  if (!this.isNew) return next(new Error(APPEND_ONLY));
  next();
});
auditLogSchema.pre('remove', function (next) {
  next(new Error(APPEND_ONLY));
});
auditLogSchema.pre('deleteOne', { document: true, query: false }, function (next) {
  next(new Error(APPEND_ONLY));
});

export const AUDIT_LOG_COLLECTION = 'auditLogs';
export const AuditLog = mongoose.models.AuditLog ?? mongoose.model('AuditLog', auditLogSchema, AUDIT_LOG_COLLECTION);
export default AuditLog;
