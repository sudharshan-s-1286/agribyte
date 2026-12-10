/** Self-service routes. `/api/me` — artisanId comes only from the token. */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/utils/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { authorize } from '../../common/middleware/authorize.js';
import { scopeToSelf } from '../../common/middleware/scopeToSelf.js';
import { validate } from '../../common/middleware/validate.js';
import { OBJECT_ID_REGEX, PRODUCTION_ENTRY_STATUSES, WAGE_ENTRY_STATUSES } from '../../config/constants.js';
import * as controller from './me.controller.js';

const objectId = z.string().trim().regex(OBJECT_ID_REGEX, 'Must be a valid 24-character ObjectId');
const dateKey = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/);
const emptyParams = z.object({}).strict();
const page = z.coerce.number().int().min(1).default(1);
const limit = z.coerce.number().int().min(1).max(100).default(20);

const assignmentsQuery = z.object({ page, limit, status: z.enum(['ASSIGNED', 'IN_PROGRESS', 'DONE', 'CANCELLED']).optional() }).strict();
const attendanceQuery = z.object({ page, limit, dateKey: dateKey.optional(), from: dateKey.optional(), to: dateKey.optional() }).strict();
const entriesQuery = z
  .object({ page, limit, batchId: objectId.optional(), status: z.enum(PRODUCTION_ENTRY_STATUSES).optional() })
  .strict();
const wagesQuery = z.object({ page, limit, status: z.enum(WAGE_ENTRY_STATUSES).optional() }).strict();
const paymentsQuery = z.object({ page, limit, status: z.enum(['INITIATED', 'RECORDED']).optional() }).strict();

export function createMeRouter() {
  const router = Router();
  router.get('/assignments', authenticate, authorize('assignments:read'), scopeToSelf, validate({ query: assignmentsQuery, params: emptyParams }), asyncHandler(controller.listMyAssignments));
  router.get('/attendance', authenticate, authorize('attendance:read'), scopeToSelf, validate({ query: attendanceQuery, params: emptyParams }), asyncHandler(controller.listMyAttendance));
  router.get('/entries', authenticate, authorize('entries:read'), scopeToSelf, validate({ query: entriesQuery, params: emptyParams }), asyncHandler(controller.listMyEntries));
  router.get('/wages', authenticate, authorize('wages:read'), scopeToSelf, validate({ query: wagesQuery, params: emptyParams }), asyncHandler(controller.listMyWages));
  router.get('/payments', authenticate, authorize('payments:read'), scopeToSelf, validate({ query: paymentsQuery, params: emptyParams }), asyncHandler(controller.listMyPayments));
  return router;
}
export default createMeRouter;
