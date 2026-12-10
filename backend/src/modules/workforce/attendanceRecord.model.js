/** Attendance records: one per artisan per day (upsert). */
import mongoose from 'mongoose';
import { ATTENDANCE_STATUSES } from '../../config/constants.js';

const { Schema } = mongoose;

const attendanceRecordSchema = new Schema(
  {
    artisanId: { type: Schema.Types.ObjectId, ref: 'Artisan', required: true, index: true },
    dateKey: { type: String, required: true, index: true }, // YYYY-MM-DD
    status: { type: String, required: true, enum: ATTENDANCE_STATUSES },
    batchId: { type: Schema.Types.ObjectId, ref: 'ProductionBatch', default: null },
    markedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    clientRequestId: { type: String, trim: true, maxlength: 100, default: null },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    clusterId: { type: String, default: 'CLUSTER-001' },
  },
  { timestamps: true, strict: 'throw', toJSON: { transform: (_doc, ret) => { delete ret.__v; return ret; } } },
);

attendanceRecordSchema.index({ artisanId: 1, dateKey: 1 }, { unique: true });
attendanceRecordSchema.index({ dateKey: 1, status: 1 });
attendanceRecordSchema.index(
  { clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } }, name: 'attendance_client_request_unique' },
);

export const AttendanceRecord = mongoose.models.AttendanceRecord ?? mongoose.model('AttendanceRecord', attendanceRecordSchema);
export default AttendanceRecord;
