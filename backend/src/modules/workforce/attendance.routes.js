/** Attendance routes. `/api/attendance`. */
import { Router } from 'express';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { validate } from '../../common/middleware/validate.js';
import * as controller from './attendance.controller.js';
import { attendanceQuerySchema, emptyParamsSchema, emptyQuerySchema, markAttendanceSchema } from './attendance.validator.js';

export function createAttendanceRouter() {
  const router = Router();
  router.get('/', authenticate, authorize('attendance:read'), validate({ query: attendanceQuerySchema, params: emptyParamsSchema }), asyncHandler(controller.listAttendance));
  router.post('/bulk', authenticate, authorize('attendance:create'), validate({ query: emptyQuerySchema, params: emptyParamsSchema, body: markAttendanceSchema }), asyncHandler(controller.markAttendance));
  return router;
}
export default createAttendanceRouter;
