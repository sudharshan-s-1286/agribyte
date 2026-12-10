/** Products + embedded routing (Blueprint Section 12.2 `products`). */
import mongoose from 'mongoose';
import { PRODUCT_UNITS, RECORD_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const routingTaskSchema = new Schema(
  {
    taskCode: { type: String, required: true, trim: true, maxlength: 50 },
    sequence: { type: Number, required: true, min: 1, validate: Number.isInteger },
  },
  { _id: false, strict: true },
);

const productSchema = new Schema(
  {
    sku: { type: String, required: true, trim: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 150, index: true },
    nameTa: { type: String, trim: true, maxlength: 150, default: '' },
    category: { type: String, trim: true, maxlength: 80, default: '', index: true },
    unit: { type: String, enum: PRODUCT_UNITS, default: 'pc' },
    sellingPricePaise: { type: Number, required: true, min: 0, validate: Number.isInteger },
    routing: { type: [routingTaskSchema], required: true, validate: (v) => Array.isArray(v) && v.length >= 1 },
    status: { type: String, enum: RECORD_STATUSES, default: 'ACTIVE', index: true },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

productSchema.index({ status: 1, category: 1 });
productSchema.index({ createdAt: -1 });

export const Product = mongoose.models.Product ?? mongoose.model('Product', productSchema);
export default Product;
