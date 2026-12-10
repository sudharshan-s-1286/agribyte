/** Work assignments: one task + quantity for an artisan on a batch. */
import mongoose from 'mongoose';
import { ASSIGNMENT_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const workAssignmentSchema = new Schema(
  {
    batchId: { type: Schema.Types.ObjectId, ref: 'ProductionBatch', required: true, index: true },
    artisanId: { type: Schema.Types.ObjectId, ref: 'Artisan', required: true, index: true },
    taskCode: { type: String, required: true, trim: true, maxlength: 50 },
    assignedQty: { type: Number, required: true, min: 1, validate: Number.isInteger },
    status: { type: String, required: true, enum: ASSIGNMENT_STATUSES, default: 'ASSIGNED', index: true },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    assignedOnKey: { type: String, trim: true, default: '' }, // YYYY-MM-DD
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

workAssignmentSchema.index({ batchId: 1, artisanId: 1, taskCode: 1 }, { unique: true });
workAssignmentSchema.index({ artisanId: 1, status: 1 });
workAssignmentSchema.index({ createdAt: -1 });

export const WorkAssignment = mongoose.models.WorkAssignment ?? mongoose.model('WorkAssignment', workAssignmentSchema);
export default WorkAssignment;
