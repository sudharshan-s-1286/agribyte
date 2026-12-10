/**
 * Purchase orders (Blueprint Section 12.2 `purchaseOrders`). Lines are embedded.
 * MVP receives in full only. `RECEIVED` and `CANCELLED` are terminal. Stock is
 * never changed by this model directly: receipts go through
 * `inventory.service.applyMovement`.
 */
import mongoose from 'mongoose';
import { PO_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const poLineSchema = new Schema(
  {
    materialId: { type: Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
    qtyOrdered: { type: Number, required: true, min: 0, validate: (v) => Number.isFinite(v) && v > 0 },
    unitCostPaise: { type: Number, required: true, min: 0, validate: Number.isInteger },
    qtyReceived: { type: Number, required: true, default: 0, min: 0 },
  },
  { _id: false, strict: true },
);

const purchaseOrderSchema = new Schema(
  {
    poNo: { type: String, required: true, trim: true, unique: true, index: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true, index: true },
    supplierName: { type: String, trim: true, default: '', index: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    status: { type: String, required: true, enum: PO_STATUSES, default: 'APPROVED', index: true },
    lines: {
      type: [poLineSchema],
      required: true,
      validate: (v) => Array.isArray(v) && v.length >= 1 && v.length <= 50,
    },
    totalPaise: { type: Number, required: true, default: 0, min: 0, validate: Number.isInteger },
    expectedDate: { type: String, required: true }, // YYYY-MM-DD
    receivedAt: { type: Date, default: null },
    receivedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    supplierInvoiceNo: { type: String, trim: true, maxlength: 100, default: '' },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    autoReserved: {
      type: [
        {
          materialId: { type: Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
          code: { type: String, trim: true, default: '' },
          qty: { type: Number, required: true, min: 0 },
        },
      ],
      default: [],
    },
    orderStatusAfter: { type: String, trim: true, maxlength: 50, default: null },
    cancelReason: { type: String, trim: true, maxlength: 500, default: '' },
    cancelledAt: { type: Date, default: null },
    receiveIdempotencyKey: { type: String, trim: true, maxlength: 200, default: null },
    receivePayloadHash: { type: String, trim: true, maxlength: 128, default: null },
    receiveClaimToken: { type: String, trim: true, maxlength: 100, default: null },
    receiveRequestedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    receiveRequestId: { type: String, trim: true, maxlength: 128, default: null },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

purchaseOrderSchema.index({ status: 1, createdAt: -1 });
purchaseOrderSchema.index({ orderId: 1 }, { sparse: true });
purchaseOrderSchema.index({ expectedDate: 1 });
purchaseOrderSchema.index({ totalPaise: 1 });
purchaseOrderSchema.index(
  { receiveIdempotencyKey: 1 },
  { unique: true, partialFilterExpression: { receiveIdempotencyKey: { $type: 'string' } }, name: 'po_receive_idempotency_unique' },
);

export const PurchaseOrder = mongoose.models.PurchaseOrder ?? mongoose.model('PurchaseOrder', purchaseOrderSchema);
export default PurchaseOrder;
