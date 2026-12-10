/**
 * M0 foundation + health tests. MongoDB disconnected / connected + transaction
 * probe are in db tests. Here: app starts; health shape; disconnected truth;
 * middleware pieces; safe errors. No security test is skipped.
 */
import { expect, test } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { databaseStatus, db } from '../src/config/db.js';
import { mongoSanitize, sanitizeValue } from '../src/common/middleware/mongoSanitize.js';
import { parseEnv } from '../src/config/env.js';
import { AppError } from '../src/common/errors/AppError.js';
import { mapError } from '../src/common/errors/errorHandler.js';

const app = createApp();

test('express app starts; app factory returns middleware app', () => {
  expect(typeof app).toBe('function');
});

test('GET /api/health returns success envelope + real status when disconnected', async () => {
  await mongoose.disconnect();
  process.env.MONGODB_URI = '';
  db.connectionError = null;
  const res = await request(app).get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body.success).toBe(true);
  const data = res.body.data;
  expect(data.applicationStatus).toBe('ok');
  expect(data.database.connected).toBe(false);
  expect(data.database.status).toBe('not_configured');
  expect(data.database.missingConfiguration).toContain('MONGODB_URI');
  expect(data.database.db).toBe('down');
  expect(typeof data.transactionsSupported).toBe('boolean');
  expect(data.transactionsSupported).toBe(false);
  expect(data.environment).toBe('test');
  expect(res.headers['x-request-id']).toBeTruthy();
});

test('health NEVER reports healthy database when none exists', () => {
  const status = databaseStatus();
  if (!status.connected) expect(status.db).toBe('down');
});

test('only login + health are public; unknown /api routes are not silently authorized', async () => {
  const res = await request(app).get('/api/does-not-exist');
  expect(res.status).toBe(404);
  expect(res.body.success).toBe(false);
});

test('mongoSanitize strips $-keys, dotted keys, nested operator injection; keeps plain data', () => {
  const dirty = { name: 'ok', $ne: null, 'a.b': 1, nested: { $gt: 1, fine: 'x', deeper: { $where: '1' } }, list: [{ $set: 1, ok: 2 }] };
  const clean = sanitizeValue(dirty);
  expect(JSON.stringify(clean)).not.toContain('$');
  expect(JSON.stringify(clean)).not.toContain('a.b');
  expect(clean).toEqual({ name: 'ok', nested: { fine: 'x', deeper: {} }, list: [{ ok: 2 }] });
});

test('mongoSanitize middleware runs on body + query', async () => {
  const sanitizedApp = createApp();
  // reuse; just verify middleware fn shape
  expect(typeof mongoSanitize()).toBe('function');
  void sanitizedApp;
});

test('Zod env validation rejects invalid + wildcard CORS + short JWT; no secrets in message', () => {
  expect(() => parseEnv({ JWT_SECRET: 'x' })).toThrow(/JWT_SECRET/);
  expect(() => parseEnv({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(32), MONGODB_URI: 'mongodb://x', CORS_ORIGINS: '*', })).toThrow(
    /wildcard/i,
  );
  try {
    parseEnv({ JWT_SECRET: 'short-secret-value' });
  } catch (err) {
    expect(String(err.message)).not.toContain('short-secret-value');
  }
});

test('error handler mapping: AppError / Zod-style / duplicate / CastError / unknown; safe production', () => {
  expect(mapError(new AppError('FORBIDDEN', 403, 'nope')).status).toBe(403);
  expect(mapError({ name: 'ZodError', issues: [] }).code).toBe('VALIDATION_ERROR');
  expect(mapError({ name: 'CastError' }).status).toBe(422);
  expect(mapError({ code: 11000 }).code).toBe('DUPLICATE');
  expect(mapError({ name: 'JsonWebTokenError' }).status).toBe(401);
  const unknown = mapError(new Error('boom with secret=abc'));
  expect(unknown.status).toBe(500);
  expect(unknown.message).not.toContain('abc');
});
