/** Thin health controller. */
import { getHealth } from './health.service.js';

/** GET /api/health (public); `?deep=1` also pings the AI service. */
export async function health(req, res) {
  const data = await getHealth({ deep: req.query?.deep === '1' });
  res.status(200).json({ success: true, data });
}
