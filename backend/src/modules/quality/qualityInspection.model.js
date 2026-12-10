/** Quality inspections (Blueprint Section 12.2 `qualityInspections`). Append-only. */
import mongoose from 'mongoose';
import { DEFECT_CATEGORIES, DEFECT_DISPOSITIONS, INSPECTION_TYPES } from '../../config/constants.js';

const { Schema } = mongoose;

const defectSchema = new Schema(
  {
    category: { type: String, required: true, enum: DEFECT_CATEGORIES },
    qty: { type: Number, required: true, min: 1, validate: Number.isInteger },
    disposition: { type: String, required: true, enum: DEFECT_DISPOSITIONS },
    productionEntryId: { type: Schema.Types.ObjectId, ref: 'ProductionEntry', default: null },
    note: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { _id: false, strict: true },
);

const reinspectionItemSchema = new Schema(
  {
    productionEntryId: { type: Schema.Types.ObjectId, ref: 'ProductionEntry', default: null },
    acceptedQty: { type: Number, required: true, min: 0, validate: Number.isInteger },
    scrapQty: { type: Number, required: true, min: 0, validate: Number.isInteger },
  },
  { _id: false, strict: true },
);

const qualityInspectionSchema = new Schema(
  {
    inspectionNo: { type: String, required: true, trim: true, unique: true, index: true },
    batchId: { type: Schema.Types.ObjectId, ref: 'ProductionBatch', required: true },
    type: { type: String, required: true, enum: INSPECTION_TYPES },
    inspectedQty: { type: Number, required: true, min: 1, validate: Number.isInteger },
    acceptedQty: { type: Number, required: true, min: 0, validate: Number.isInteger },
    rejectedQty: { type: Number, required: true, min: 0, validate: Number.isInteger },
    reworkQty: { type: Number, required: true, min: 0, validate: Number.isInteger },
    scrapQty: { type: Number, required: true, min: 0, validate: Number.isInteger },
    defects: { type: [defectSchema], default: [] },
    reinspectionItems: { type: [reinspectionItemSchema], default: [] },
    inspectorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    inspectedAt: { type: Date, required: true, default: Date.now },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 200, unique: true },
    payloadHash: { type: String, required: true, trim: true, maxlength: 128 },
    appliedHolds: { type: Boolean, default: false },
    appliedOrder: { type: Boolean, default: false },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

qualityInspectionSchema.index({ batchId: 1, createdAt: 1 });

function blockMutation() {
  throw new Error('qualityInspections are append-only and cannot be modified or deleted');
}
qualityInspectionSchema.pre('findOneAndDelete', blockMutation);
qualityInspectionSchema.pre('deleteOne', blockMutation);
qualityInspectionSchema.pre('deleteMany', blockMutation);

export const QualityInspection =
  mongoose.models.QualityInspection ?? mongoose.model('QualityInspection', qualityInspectionSchema);
export default QualityInspection;
