/** My Work controller for ARTISAN self-service. Identity is always the token's artisanId. */
import * as batchesService from '../production/batches.service.js';
import * as productionEntriesService from '../production/productionEntries.service.js';
import * as attendanceService from '../workforce/attendance.service.js';
import * as wagesService from '../wages/wages.service.js';
import * as paymentsService from '../wages/payments.service.js';

export async function listMyAssignments(req, res) {
  const result = await batchesService.listAssignmentsForArtisan(req.artisanId, req.query);
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function listMyAttendance(req, res) {
  const result = await attendanceService.listAttendance({ ...req.query, artisanId: req.artisanId });
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function listMyEntries(req, res) {
  const result = await productionEntriesService.listEntries(req.query, { artisanId: req.artisanId });
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function listMyWages(req, res) {
  const result = await wagesService.listWages(req.query, { artisanId: req.artisanId });
  res.json({ success: true, data: result.items, meta: result.meta });
}

export async function listMyPayments(req, res) {
  const result = await paymentsService.listPayments(req.query, { artisanId: req.artisanId });
  res.json({ success: true, data: result.items, meta: result.meta });
}
