/** Customers (Blueprint Section 12.2). Business records are status-archived, never hard-deleted. */
import mongoose from 'mongoose';
import { CUSTOMER_TYPES, PHONE_REGEX, RECORD_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const addressSchema = new Schema(
  {
    line1: { type: String, trim: true, maxlength: 200, default: '' },
    village: { type: String, trim: true, maxlength: 100, default: '' },
    district: { type: String, trim: true, maxlength: 100, default: '' },
    state: { type: String, trim: true, maxlength: 100, default: '' },
    pincode: {
      type: String,
      trim: true,
      default: '',
      validate: { validator: (v) => v === '' || /^\d{6}$/.test(v), message: 'pincode must be 6 digits' },
    },
  },
  { _id: false, strict: true },
);

const customerSchema = new Schema(
  {
    customerNo: { type: String, required: true, trim: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    type: { type: String, required: true, enum: CUSTOMER_TYPES, index: true },
    phone: {
      type: String,
      required: true,
      trim: true,
      validate: { validator: (v) => PHONE_REGEX.test(v), message: 'Invalid phone number' },
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      default: '',
      validate: { validator: (v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), message: 'Invalid email format' },
    },
    address: { type: addressSchema, default: () => ({}) },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    status: { type: String, enum: RECORD_STATUSES, default: 'ACTIVE', index: true },
    clusterId: { type: String, default: 'CLUSTER-001', index: true },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

customerSchema.index({ name: 1 });
customerSchema.index({ phone: 1 });
customerSchema.index({ createdAt: -1 });

export const Customer = mongoose.models.Customer ?? mongoose.model('Customer', customerSchema);
export default Customer;
