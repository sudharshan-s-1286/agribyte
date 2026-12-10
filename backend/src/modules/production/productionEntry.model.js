/** Production entries: output reported by an artisan, verified by a supervisor. */
import mongoose from 'mongoose';
import { PRODUCTION_ENTRY_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const productionEntrySchema = new Schema(
  {
    entryNo: { type: String, required: true, trim: true, unique: true, index: true },
    batchId: { type: Schema.Types.ObjectId, ref: 'ProductionBatch', required: true, index: true },
    assignmentId: { type: Schema.Types.ObjectId, ref: 'WorkAssignment', required: true, index: true },
    artisanId: { type: Schema.Types.ObjectId, ref: 'Artisan', required: true, index: true },
    taskCode: { type: String, required: true, trim: true, maxlength: 50 },
    workDateKey: { type: String, required: true }, // YYYY-MM-DD
    qty: { type: Number, required: true, min: 1, validate: Number.isInteger },
    status: { type: String, required: true, enum: PRODUCTION_ENTRY_STATUSES, default: 'SUBMITTED', index: true },
    verifiedQty: { type: Number, default: 0, min: 0, validate: Number.isInteger },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    rejectReason: { type: String, trim: true, maxlength: 500, default: '' },
    heldQty: { type: Number, default: 0, min: 0, validate: Number.isInteger },
    scrappedQty: { type: Number, default: 0, min: 0, validate: Number.isInteger },
    wageGeneratedQty: { type: Number, default: 0, min: 0, validate: Number.isInteger },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    clientRequestId: { type: String, trim: true, maxlength: 100, default: null },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

productionEntrySchema.index({ batchId: 1, status: 1 });
productionEntrySchema.index({ artisanId: 1, workDateKey: 1 });
productionEntrySchema.index(
  { clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } }, name: 'entry_client_request_unique' },
);

export const ProductionEntry = mongoose.models.ProductionEntry ?? mongoose.model('ProductionEntry', productionEntrySchema);
export default ProductionEntry;
