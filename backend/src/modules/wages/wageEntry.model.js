/** Wage entries: payable slices of verified production (Blueprint Section 12.2 `wageEntries`). */
import mongoose from 'mongoose';
import { WAGE_ENTRY_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const calcSchema = new Schema(
  {
    verifiedQty: { type: Number, required: true, min: 0, validate: Number.isInteger },
    heldQty: { type: Number, required: true, min: 0, validate: Number.isInteger },
    scrappedQty: { type: Number, required: true, min: 0, validate: Number.isInteger },
    previouslyGeneratedQty: { type: Number, required: true, min: 0, validate: Number.isInteger },
  },
  { _id: false, strict: true },
);

const wageEntrySchema = new Schema(
  {
    wageNo: { type: String, required: true, trim: true, unique: true, index: true },
    artisanId: { type: Schema.Types.ObjectId, ref: 'Artisan', required: true },
    productionEntryId: { type: Schema.Types.ObjectId, ref: 'ProductionEntry', required: true },
    batchId: { type: Schema.Types.ObjectId, ref: 'ProductionBatch', required: true },
    taskCode: { type: String, required: true, trim: true, maxlength: 50 },
    qty: { type: Number, required: true, min: 1, validate: Number.isInteger },
    ratePaise: { type: Number, required: true, min: 0, validate: Number.isInteger },
    amountPaise: { type: Number, required: true, min: 0, validate: Number.isInteger },
    calc: { type: calcSchema, required: true },
    runKey: { type: String, required: true, trim: true, maxlength: 100 },
    periodFromKey: { type: String, required: true },
    periodToKey: { type: String, required: true },
    status: { type: String, required: true, enum: WAGE_ENTRY_STATUSES, default: 'PENDING' },
    paymentId: { type: Schema.Types.ObjectId, ref: 'PaymentRecord', default: null },
    paidAt: { type: Date, default: null },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 200, unique: true },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

wageEntrySchema.index({ artisanId: 1, status: 1 });
wageEntrySchema.index({ status: 1, createdAt: -1 });
wageEntrySchema.index({ paymentId: 1 }, { sparse: true });
wageEntrySchema.index({ productionEntryId: 1 });

export const WageEntry = mongoose.models.WageEntry ?? mongoose.model('WageEntry', wageEntrySchema);
export default WageEntry;
