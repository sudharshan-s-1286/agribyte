/** Immutable effective-dated piece rates (Blueprint Section 12.2 `wageRates`). */
import mongoose from 'mongoose';
import { WAGE_RATE_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const wageRateSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    taskCode: { type: String, required: true, trim: true, maxlength: 50 },
    ratePaise: { type: Number, required: true, min: 0, validate: Number.isInteger },
    effectiveFromKey: { type: String, required: true }, // YYYY-MM-DD
    status: { type: String, required: true, enum: WAGE_RATE_STATUSES, default: 'ACTIVE' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

wageRateSchema.index({ productId: 1, taskCode: 1, effectiveFromKey: 1 }, { unique: true });

function blockMutation() {
  throw new Error('wageRates are immutable; create a new effective-dated rate instead');
}
wageRateSchema.pre('findOneAndUpdate', blockMutation);
wageRateSchema.pre('updateOne', blockMutation);
wageRateSchema.pre('updateMany', blockMutation);
wageRateSchema.pre('findOneAndDelete', blockMutation);
wageRateSchema.pre('deleteOne', blockMutation);
wageRateSchema.pre('deleteMany', blockMutation);

export const WageRate = mongoose.models.WageRate ?? mongoose.model('WageRate', wageRateSchema);
export default WageRate;
