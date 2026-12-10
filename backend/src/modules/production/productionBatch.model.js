/** Production batches (Blueprint Section 12.2 `productionBatches`). */
import mongoose from 'mongoose';
import { BATCH_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const issuedMaterialSchema = new Schema(
  {
    materialId: { type: Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
    code: { type: String, trim: true, default: '' },
    qty: { type: Number, required: true, min: 0 },
    movementIds: { type: [{ type: Schema.Types.ObjectId, ref: 'StockMovement' }], default: [] },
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

const progressSchema = new Schema(
  {
    verifiedByTask: { type: Map, of: Number, default: () => new Map() },
    inspectedQty: { type: Number, default: 0, min: 0 },
    acceptedQty: { type: Number, default: 0, min: 0 },
    rejectedQty: { type: Number, default: 0, min: 0 },
    reworkOutstandingQty: { type: Number, default: 0, min: 0 },
    scrapQty: { type: Number, default: 0, min: 0 },
  },
  { _id: false, strict: true },
);

const routingStepSchema = new Schema(
  {
    taskCode: { type: String, required: true, trim: true },
    sequence: { type: Number, required: true, min: 1, validate: Number.isInteger },
  },
  { _id: false, strict: true },
);

const productionBatchSchema = new Schema(
  {
    batchNo: { type: String, required: true, trim: true, unique: true, index: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    orderNo: { type: String, trim: true, default: '', index: true },
    lineNo: { type: Number, required: true, min: 1, validate: Number.isInteger },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    sku: { type: String, trim: true, default: '' },
    productName: { type: String, trim: true, default: '' },
    routing: { type: [routingStepSchema], default: undefined },
    plannedQty: { type: Number, required: true, min: 1, validate: Number.isInteger },
    status: { type: String, required: true, enum: BATCH_STATUSES, default: 'PLANNED', index: true },
    supervisorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    plannedStart: { type: String, required: true }, // YYYY-MM-DD
    startedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    materialsIssued: { type: [issuedMaterialSchema], default: [] },
    progress: { type: progressSchema, default: () => ({}) },
    statusHistory: { type: [statusHistorySchema], default: [] },
    issueIdempotencyKey: { type: String, trim: true, maxlength: 200, default: null },
    issuePayloadHash: { type: String, trim: true, maxlength: 128, default: null },
    issueClaimToken: { type: String, trim: true, maxlength: 100, default: null },
    issueRequestedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

productionBatchSchema.index({ status: 1, plannedStart: 1 });
productionBatchSchema.index({ createdAt: -1 });
productionBatchSchema.index(
  { issueIdempotencyKey: 1 },
  { unique: true, partialFilterExpression: { issueIdempotencyKey: { $type: 'string' } }, name: 'batch_issue_idempotency_unique' },
);

export const ProductionBatch = mongoose.models.ProductionBatch ?? mongoose.model('ProductionBatch', productionBatchSchema);
export default ProductionBatch;
