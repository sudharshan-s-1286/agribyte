/**
 * Artisan roster (Blueprint Section 12.2 `artisans`). Privacy by design: no ID
 * numbers, bank numbers or photos. The M1 login seed used this collection via a
 * minimal reference model; M5 promotes it to the full roster model with the same
 * collection name `artisans`, so existing seeded artisans remain valid.
 */
import mongoose from 'mongoose';
import { PAYMENT_PREFERENCES, PHONE_REGEX, RECORD_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const artisanSchema = new Schema(
  {
    artisanNo: { type: String, required: true, trim: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100, index: true },
    nameTa: { type: String, trim: true, maxlength: 100, default: '' },
    phone: {
      type: String,
      trim: true,
      default: '',
      validate: { validator: (v) => v === '' || PHONE_REGEX.test(v), message: 'Invalid phone number' },
      index: true, // not unique: families share phones
    },
    village: { type: String, trim: true, maxlength: 100, default: '' },
    skills: { type: [String], default: [] },
    joinedOn: { type: Date, default: null },
    paymentPreference: { type: String, enum: PAYMENT_PREFERENCES, default: 'CASH' },
    status: { type: String, enum: RECORD_STATUSES, default: 'ACTIVE', index: true },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { strict: true, timestamps: true, toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

artisanSchema.index({ status: 1, skills: 1 });
artisanSchema.index({ createdAt: -1 });

export const Artisan = mongoose.models.Artisan ?? mongoose.model('Artisan', artisanSchema);
export default Artisan;
