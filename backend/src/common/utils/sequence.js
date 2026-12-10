/**
 * Atomic persistent document-number counters (Blueprint `counters` collection).
 * Gap numbers are acceptable; concurrent `findOneAndUpdate($inc,upsert)` calls
 * never hand out the same sequence value.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const counterSchema = new Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 0, min: 0 },
  },
  { strict: true, timestamps: false, versionKey: false },
);

export const Counter = mongoose.models.Counter ?? mongoose.model('Counter', counterSchema);

/**
 * Atomically allocate the next integer sequence for `scope`.
 * @param {string} scope stable counter key, e.g. `customer`, `order:2026`
 * @returns {Promise<number>} allocated sequence (1,2,3...)
 */
export async function nextSequence(scope) {
  if (typeof scope !== 'string' || scope.trim() === '') throw new Error('nextSequence scope is required');
  const counter = await Counter.findOneAndUpdate(
    { _id: scope.trim() },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  return Number(counter?.seq ?? 0);
}

/**
 * @param {number} value
 * @param {number} [width=3]
 */
export function padSequence(value, width = 3) {
  return String(value).padStart(width, '0');
}

/**
 * `CUST-001`, `SUP-001`, etc. Caller checks natural-key collision when needed.
 * @param {string} prefix
 * @param {string} scope
 * @param {number} [width=3]
 */
export async function nextDocumentNo(prefix, scope, width = 3) {
  const seq = await nextSequence(scope);
  return `${prefix}-${padSequence(seq, width)}`;
}

/**
 * Raise a persistent counter to at least `value` (for idempotent seeds).
 * @param {string} scope @param {number} value
 */
export async function raiseSequenceToAtLeast(scope, value) {
  if (!Number.isInteger(value) || value < 0) return;
  await Counter.findOneAndUpdate(
    { _id: scope },
    { $max: { seq: value } },
    { upsert: true, setDefaultsOnInsert: true },
  );
}
