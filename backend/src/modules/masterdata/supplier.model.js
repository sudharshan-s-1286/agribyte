/** Suppliers (Blueprint Section 12.2). No procurement/payment fields in M2. */
import mongoose from 'mongoose';
import { PHONE_REGEX, RECORD_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const supplierSchema = new Schema(
  {
    supplierNo: { type: String, required: true, trim: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 150, index: true },
    contactPerson: { type: String, trim: true, maxlength: 100, default: '' },
    phone: {
      type: String,
      trim: true,
      default: '',
      validate: { validator: (v) => v === '' || PHONE_REGEX.test(v), message: 'Invalid phone number' },
      index: true,
    },
    address: { type: String, trim: true, maxlength: 500, default: '' },
    materialIds: { type: [{ type: Schema.Types.ObjectId, ref: 'RawMaterial' }], default: [] },
    leadTimeDays: { type: Number, default: 0, min: 0, validate: Number.isInteger },
    status: { type: String, enum: RECORD_STATUSES, default: 'ACTIVE', index: true },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

supplierSchema.index({ createdAt: -1 });

export const Supplier = mongoose.models.Supplier ?? mongoose.model('Supplier', supplierSchema);
export default Supplier;
