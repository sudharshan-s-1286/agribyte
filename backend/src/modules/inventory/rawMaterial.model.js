/**
 * Raw materials + stock counters (C6: inventory owns model + counters).
 * `onHand`, `reserved`, `stockVersion` are changed ONLY by inventory.service
 * `applyMovement`. `reconcile` reports drift but never silently repairs it.
 */
import mongoose from 'mongoose';
import { MATERIAL_CATEGORIES, MATERIAL_UNITS, RECORD_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const rawMaterialSchema = new Schema(
  {
    code: { type: String, required: true, trim: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    nameTa: { type: String, trim: true, maxlength: 150, default: '' },
    category: { type: String, required: true, enum: MATERIAL_CATEGORIES, index: true },
    unit: { type: String, required: true, enum: MATERIAL_UNITS },
    onHand: { type: Number, required: true, default: 0, min: 0 },
    reserved: { type: Number, required: true, default: 0, min: 0 },
    reorderLevel: { type: Number, required: true, default: 0, min: 0 },
    packSize: { type: Number, required: true, min: 0, validate: (v) => Number.isFinite(v) && v > 0 },
    unitCostPaise: { type: Number, required: true, default: 0, min: 0, validate: Number.isInteger },
    preferredSupplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', default: null },
    status: { type: String, enum: RECORD_STATUSES, default: 'ACTIVE', index: true },
    stockVersion: { type: Number, required: true, default: 0, min: 0, validate: Number.isInteger },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

rawMaterialSchema.index({ name: 1 });
rawMaterialSchema.index({ createdAt: -1 });
// Also logically require reserved <= onHand; `applyMovement` enforces it atomically.

export const RawMaterial = mongoose.models.RawMaterial ?? mongoose.model('RawMaterial', rawMaterialSchema);
export default RawMaterial;
