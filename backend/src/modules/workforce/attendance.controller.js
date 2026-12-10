/** Thin attendance controller. */
import * as service from './attendance.service.js';

function contextOf(req) {
  return {
    actorId: req.user?.id ?? null,
    actorRole: req.user?.role ?? null,
    requestId: req.id ?? req.requestId ?? null,
  };
}

export async function markAttendance(req, res) {
  res.status(201).json({ success: true, data: await service.markAttendanceBulk(req.body, contextOf(req)) });
}

export async function listAttendance(req, res) {
  const query = { ...req.query };
  if (req.user?.role === 'ARTISAN') query.artisanId = req.user.artisanId;
  const result = await service.listAttendance(query);
  res.json({ success: true, data: result.items, meta: result.meta });
}
