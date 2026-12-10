/** Versioned Bill of Materials; only ACTIVE versions are used for new work. */
import mongoose from 'mongoose';
import { BOM_STATUSES, MATERIAL_UNITS } from '../../config/constants.js';

const { Schema } = mongoose;

const bomLineSchema = new Schema(
  {
    materialId: { type: Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
    qtyPerUnit: { type: Number, required: true, min: 0, validate: (v) => Number.isFinite(v) && v > 0 },
    unit: { type: String, required: true, enum: MATERIAL_UNITS },
    wastagePercent: { type: Number, required: true, default: 0, min: 0, max: 50 },
  },
  { _id: false, strict: true },
);

const billsOfMaterialsSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    version: { type: Number, required: true, min: 1, validate: Number.isInteger },
    status: { type: String, required: true, enum: BOM_STATUSES, default: 'ACTIVE', index: true },
    lines: { type: [bomLineSchema], required: true, validate: (v) => Array.isArray(v) && v.length >= 1 },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

billsOfMaterialsSchema.index({ productId: 1, version: 1 }, { unique: true, name: 'product_version_unique' });
billsOfMaterialsSchema.index(
  { productId: 1 },
  { unique: true, partialFilterExpression: { status: 'ACTIVE' }, name: 'product_active_unique' },
);
billsOfMaterialsSchema.index({ productId: 1, version: -1 });

export const BillsOfMaterials = mongoose.models.BillsOfMaterials ?? mongoose.model('BillsOfMaterials', billsOfMaterialsSchema);
export default BillsOfMaterials;
