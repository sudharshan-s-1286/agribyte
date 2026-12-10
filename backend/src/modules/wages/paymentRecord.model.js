/** Payment records (Blueprint Section 12.2 `paymentRecords` & 12.7). */
import mongoose from 'mongoose';
import { PAYMENT_METHODS, PAYMENT_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const paymentRecordSchema = new Schema(
  {
    paymentNo: { type: String, required: true, trim: true, unique: true, index: true },
    artisanId: { type: Schema.Types.ObjectId, ref: 'Artisan', required: true },
    wageEntryIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'WageEntry' }],
      required: true,
      validate: [(v) => Array.isArray(v) && v.length > 0, 'At least one wageEntryId is required'],
    },
    totalPaise: { type: Number, required: true, min: 0, validate: Number.isInteger },
    method: { type: String, required: true, enum: PAYMENT_METHODS },
    referenceNo: { type: String, trim: true, maxlength: 100, default: '' },
    paidAt: { type: Date, required: true, default: Date.now },
    paidBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, required: true, enum: PAYMENT_STATUSES, default: 'INITIATED' },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 200, unique: true },
    payloadHash: { type: String, required: true, trim: true, maxlength: 128 },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

// Layer 3: unique multikey index ensures a wage entry can belong to at most one payment document.
paymentRecordSchema.index({ wageEntryIds: 1 }, { unique: true });
paymentRecordSchema.index({ artisanId: 1, paidAt: -1 });

export const PaymentRecord =
  mongoose.models.PaymentRecord ?? mongoose.model('PaymentRecord', paymentRecordSchema);
export default PaymentRecord;
