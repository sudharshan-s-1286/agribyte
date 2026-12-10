/**
 * Append-only inventory ledger (Blueprint Section 12.2 `stockMovements`).
 * Source of truth. No update/delete; no routes. Unique `idempotencyKey`.
 */
import mongoose from 'mongoose';
import { STOCK_MOVEMENT_TYPES, STOCK_REF_TYPES } from '../../config/constants.js';

const { Schema } = mongoose;

const stockMovementSchema = new Schema(
  {
    materialId: { type: Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
    type: { type: String, required: true, enum: STOCK_MOVEMENT_TYPES, index: true },
    onHandDelta: { type: Number, required: true, min: -1_000_000_000, max: 1_000_000_000 },
    reservedDelta: { type: Number, required: true, min: -1_000_000_000, max: 1_000_000_000 },
    onHandAfter: { type: Number, required: true, min: 0 },
    reservedAfter: { type: Number, required: true, min: 0 },
    refType: { type: String, required: true, enum: STOCK_REF_TYPES, index: true },
    refId: { type: String, required: true, trim: true, maxlength: 200, index: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    batchId: { type: Schema.Types.ObjectId, ref: 'ProductionBatch', default: null },
    reason: { type: String, trim: true, maxlength: 500, default: '' },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 300, unique: true, index: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', versionKey: false },
);

stockMovementSchema.index({ materialId: 1, createdAt: -1 });
stockMovementSchema.index({ refType: 1, refId: 1 });
stockMovementSchema.index({ createdAt: -1 });
stockMovementSchema.index({ orderId: 1 }, { sparse: true });
stockMovementSchema.index({ batchId: 1 }, { sparse: true });

const APPEND_ONLY = 'stockMovements are append-only; updates and deletes are not permitted';

async function block() { throw new Error(APPEND_ONLY); }

for (const op of [
  'updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace',
  'deleteOne', 'deleteMany', 'findOneAndDelete', 'findOneAndRemove',
]) stockMovementSchema.pre(op, block);
stockMovementSchema.pre('bulkWrite', block);
stockMovementSchema.pre('save', function (next) { next(this.isNew ? undefined : new Error(APPEND_ONLY)); });
stockMovementSchema.pre('remove', function (next) { next(new Error(APPEND_ONLY)); });
stockMovementSchema.pre('deleteOne', { document: true, query: false }, function (next) { next(new Error(APPEND_ONLY)); });

export const StockMovement = mongoose.models.StockMovement ?? mongoose.model('StockMovement', stockMovementSchema);
export const STOCK_MOVEMENT_COLLECTION = 'stockMovements';
export default StockMovement;
