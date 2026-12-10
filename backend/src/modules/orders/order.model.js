/** Orders with embedded lines, materialPlan snapshot, status history (Section 12). */
import mongoose from 'mongoose';
import { ORDER_MATERIAL_PLAN_STATUSES, ORDER_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const orderLineSchema = new Schema(
  {
    lineNo: { type: Number, required: true, min: 1, validate: Number.isInteger },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    sku: { type: String, required: true, trim: true },
    productName: { type: String, required: true, trim: true },
    qty: { type: Number, required: true, min: 1, validate: Number.isInteger },
    unitPricePaise: { type: Number, required: true, min: 0, validate: Number.isInteger },
    bomVersion: { type: Number, required: true, min: 1, validate: Number.isInteger },
    acceptedQty: { type: Number, required: true, default: 0, min: 0, validate: Number.isInteger },
  },
  { _id: false, strict: true },
);

const materialPlanSchema = new Schema(
  {
    materialId: { type: Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
    code: { type: String, required: true, trim: true },
    name: { type: String, trim: true, default: '' },
    unit: { type: String, trim: true, default: '' },
    requiredQty: { type: Number, required: true, min: 0 },
    availableAtCheck: { type: Number, required: true, min: 0 },
    shortage: { type: Number, required: true, min: 0 },
    reservedQty: { type: Number, required: true, default: 0, min: 0 },
    issuedQty: { type: Number, required: true, default: 0, min: 0 },
    status: { type: String, required: true, enum: ORDER_MATERIAL_PLAN_STATUSES },
    recommendedQty: { type: Number, required: true, min: 0 },
  },
  { _id: false, strict: true },
);

const statusHistorySchema = new Schema(
  {
    from: { type: String, required: true },
    to: { type: String, required: true },
    at: { type: Date, required: true, default: Date.now },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reason: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { _id: false, strict: true },
);

const orderSchema = new Schema(
  {
    orderNo: { type: String, required: true, trim: true, unique: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
    customerNo: { type: String, trim: true, default: '' },
    customerName: { type: String, trim: true, default: '', index: true },
    status: { type: String, required: true, enum: ORDER_STATUSES, default: 'DRAFT', index: true },
    orderDate: { type: String, required: true }, // YYYY-MM-DD; calendar day
    deadline: { type: String, required: true }, // YYYY-MM-DD
    lines: { type: [orderLineSchema], required: true, validate: (v) => Array.isArray(v) && v.length >= 1 && v.length <= 20 },
    materialPlan: { type: [materialPlanSchema], default: [] },
    planCheckedAt: { type: Date, default: null },
    totalPaise: { type: Number, required: true, default: 0, min: 0, validate: Number.isInteger },
    statusHistory: { type: [statusHistorySchema], default: [] },
    cancelReason: { type: String, trim: true, maxlength: 500, default: '' },
    cancelledAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    deliveryNote: { type: String, trim: true, maxlength: 500, default: '' },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    clusterId: { type: String, default: 'CLUSTER-001' },
    confirmIdempotencyKey: { type: String, trim: true, maxlength: 200, default: null },
    confirmPayloadHash: { type: String, trim: true, maxlength: 128, default: null },
    confirmationClaimToken: { type: String, trim: true, maxlength: 100, default: null },
    confirmRequestedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    confirmRequestId: { type: String, trim: true, maxlength: 128, default: null },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

orderSchema.index({ status: 1, deadline: 1 });
orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index({ orderDate: -1 });
orderSchema.index({ orderDate: 1 });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ totalPaise: 1 });
orderSchema.index({ deadline: 1 });
orderSchema.index(
  { confirmIdempotencyKey: 1 },
  { unique: true, partialFilterExpression: { confirmIdempotencyKey: { $type: 'string' } }, name: 'confirm_idempotency_unique' },
);

export const Order = mongoose.models.Order ?? mongoose.model('Order', orderSchema);
export default Order;
