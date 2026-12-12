/** Focused tests for Vishwa vision/forecast/documents Node proxy endpoints (`/api/ai/...`). */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { startMemoryDatabase, stopMemoryDatabase, clearDatabase } from './helpers/db.js';
import { createApp } from '../src/app.js';
import { User } from '../src/modules/auth/user.model.js';
import { getEnv, resetEnvCache } from '../src/config/env.js';

let app;
const originalFetch = globalThis.fetch;

beforeAll(async () => {
  await startMemoryDatabase();
  app = createApp();
});

afterAll(async () => {
  globalThis.fetch = originalFetch;
  await stopMemoryDatabase();
});

afterEach(async () => {
  globalThis.fetch = originalFetch;
  delete process.env.AI_SERVICE_URL;
  delete process.env.AI_INTERNAL_KEY;
  delete process.env.AI_CHATBOT_TIMEOUT_MS;
  resetEnvCache();
  await clearDatabase();
});

function configureAi() {
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:8001';
  process.env.AI_INTERNAL_KEY = 'super-secret-internal-key';
  resetEnvCache();
}

async function makeToken(role) {
  const user = await User.create({
    name: `${role} User`,
    email: `${role.toLowerCase()}-${randomUUID().slice(0, 6)}@erp.test`,
    passwordHash: '$2a$10$testhashplaceholder123456789012345678901234567890',
    role,
    status: 'ACTIVE',
    ...(role === 'ARTISAN' ? { artisanId: '507f1f77bcf86cd799439011' } : {}),
  });
  const env = getEnv();
  return jwt.sign({ sub: String(user._id), role: user.role }, env.JWT_SECRET, { expiresIn: '1h' });
}

function okFetch(payload) {
  return vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => payload });
}

test('quality model-status requires ai:read and proxies with the server-side internal key', async () => {
  const unauth = await request(app).get('/api/ai/quality/model-status');
  expect(unauth.status).toBe(401);

  const artisan = await makeToken('ARTISAN');
  const forbidden = await request(app)
    .get('/api/ai/quality/model-status')
    .set('Authorization', `Bearer ${artisan}`);
  expect(forbidden.status).toBe(403);

  configureAi();
  const fetchMock = okFetch({
    service: 'quality_vision', status: 'ready', model_available: true, model_loaded: false,
    model_path: 'best.pt', architecture: 'YOLO11s-seg', task: 'segment',
    classes: ['hole Defect'], device: 'auto', human_review_required: true, message: 'ok',
  });
  globalThis.fetch = fetchMock;

  const token = await makeToken('MANAGER');
  const res = await request(app)
    .get('/api/ai/quality/model-status')
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  expect(res.body.data.architecture).toBe('YOLO11s-seg');
  const [url, init] = fetchMock.mock.calls[0];
  expect(String(url)).toBe('http://127.0.0.1:8001/api/v1/quality/model-status');
  expect(init.headers['X-Internal-API-Key']).toBe('super-secret-internal-key');
});

test('fabric inspect requires inspection:create (INSPECTOR), validates upload, and forwards multipart', async () => {
  configureAi();
  const fetchMock = okFetch({
    status: 'ok', model_available: true, filename: 'fabric.jpg', image_width: 10, image_height: 10,
    defects_detected: 1,
    detections: [{ class_id: 1, defect_class: 'hole Defect', confidence: 0.9, bbox: { x1: 1, y1: 2, x2: 3, y2: 4 }, polygon: null, mask_area_pixels: 4 }],
    defect_summary: { 'hole Defect': 1 }, inference_time_ms: 12.5, human_review_required: true,
    decision_policy: 'human review required', message: 'ok',
  });
  globalThis.fetch = fetchMock;

  const manager = await makeToken('MANAGER');
  const denied = await request(app)
    .post('/api/ai/quality/inspect?confidence=0.35')
    .set('Authorization', `Bearer ${manager}`)
    .set('Content-Type', 'application/octet-stream')
    .set('X-Filename', 'fabric.jpg')
    .send(Buffer.from([1, 2, 3]));
  expect(denied.status).toBe(403);
  expect(fetchMock).not.toHaveBeenCalled();

  const inspector = await makeToken('INSPECTOR');
  const badType = await request(app)
    .post('/api/ai/quality/inspect')
    .set('Authorization', `Bearer ${inspector}`)
    .set('Content-Type', 'application/octet-stream')
    .set('X-Filename', 'notes.txt')
    .send(Buffer.from('hello'));
  expect(badType.status).toBe(400);
  expect(fetchMock).not.toHaveBeenCalled();

  const res = await request(app)
    .post('/api/ai/quality/inspect?confidence=0.35')
    .set('Authorization', `Bearer ${inspector}`)
    .set('Content-Type', 'application/octet-stream')
    .set('X-Filename', 'fabric.jpg')
    .send(Buffer.from([1, 2, 3]));
  expect(res.status).toBe(200);
  expect(res.body.data.defects_detected).toBe(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(String(url)).toContain('/api/v1/quality/inspect?confidence=0.35');
  expect(init.headers['X-Internal-API-Key']).toBe('super-secret-internal-key');
  expect(init.body).toBeInstanceOf(FormData);
  const file = init.body.get('file');
  expect(file.name).toBe('fabric.jpg');
});

test('forecast status/demand proxy with validation, internal key, and forwarded Authorization', async () => {
  configureAi();
  const fetchMock = vi.fn(async (url) => {
    if (String(url).endsWith('/api/v1/forecast/status')) {
      return { ok: true, status: 200, json: async () => ({ service: 'forecasting', status: 'ok', supported_methods: ['moving_average'], holt_winters_available: false, express_history_configured: false, decision_support_only: true, message: 'ok' }) };
    }
    return { ok: true, status: 200, json: async () => ({ product_id: 'P1', status: 'ok', forecast_method: 'moving_average', granularity: 'monthly', forecast_horizon: 2, historical_observations: 3, required_minimum_observations: 3, forecast: [{ period: '2026-04', predicted_demand: 12, lower_bound: null, upper_bound: null, clipped_from_negative: false }], confidence_or_uncertainty: { bounds_available: false, method: 'none', confidence_level: null, residual_std: null, note: 'n/a' }, explanation: 'ok', warnings: [], decision_support_only: true, generated_at: '2026-01-01T00:00:00Z' }) };
  });
  globalThis.fetch = fetchMock;

  const token = await makeToken('MANAGER');
  const statusRes = await request(app).get('/api/ai/forecast/status').set('Authorization', `Bearer ${token}`);
  expect(statusRes.status).toBe(200);
  expect(statusRes.body.data.supported_methods).toEqual(['moving_average']);

  const invalid = await request(app)
    .post('/api/ai/forecast')
    .set('Authorization', `Bearer ${token}`)
    .send({ product_id: 'P1', forecast_horizon: 99 });
  expect(invalid.status).toBe(422);

  const res = await request(app)
    .post('/api/ai/forecast')
    .set('Authorization', `Bearer ${token}`)
    .send({
      product_id: 'P1', granularity: 'monthly', forecast_horizon: 2, method: 'moving_average',
      historical_records: [
        { product_id: 'P1', date: '2026-01', quantity: 10 },
        { product_id: 'P1', date: '2026-02', quantity: 12 },
        { product_id: 'P1', date: '2026-03', quantity: 14 },
      ],
    });
  expect(res.status).toBe(200);
  expect(res.body.data.forecast[0].predicted_demand).toBe(12);
  const demandCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/api/v1/forecast/demand'));
  expect(demandCall).toBeTruthy();
  expect(demandCall[1].headers['X-Internal-API-Key']).toBe('super-secret-internal-key');
  expect(demandCall[1].headers.Authorization).toBe(`Bearer ${token}`);
  expect(JSON.parse(demandCall[1].body).historical_records).toHaveLength(3);
});

test('documents list/ingest proxy with validation; unconfigured AI returns 503', async () => {
  const token = await makeToken('MANAGER');

  const unconfigured = await request(app).get('/api/ai/documents').set('Authorization', `Bearer ${token}`);
  expect(unconfigured.status).toBe(503);
  expect(unconfigured.body.error.code).toBe('AI_UNAVAILABLE');

  configureAi();
  globalThis.fetch = vi.fn(async (url, init) => {
    if (init?.method === 'POST') {
      return { ok: true, status: 200, json: async () => ({ status: 'ok', document_id: 'd1', filename: 'sop.txt', file_type: 'txt', pages_extracted: 1, chunks_created: 4, duplicate: false, message: 'ok' }) };
    }
    return { ok: true, status: 200, json: async () => ({ total_documents: 1, total_chunks: 4, documents: [{ document_id: 'd1', filename: 'sop.txt', file_type: 'txt', chunk_count: 4 }] }) };
  });

  const list = await request(app).get('/api/ai/documents').set('Authorization', `Bearer ${token}`);
  expect(list.status).toBe(200);
  expect(list.body.data.total_documents).toBe(1);

  const bad = await request(app)
    .post('/api/ai/documents')
    .set('Authorization', `Bearer ${token}`)
    .set('Content-Type', 'application/octet-stream')
    .set('X-Filename', 'evil.exe')
    .send(Buffer.from([1]));
  expect(bad.status).toBe(400);

  const ingest = await request(app)
    .post('/api/ai/documents')
    .set('Authorization', `Bearer ${token}`)
    .set('Content-Type', 'application/octet-stream')
    .set('X-Filename', 'sop.txt')
    .send(Buffer.from('weaving workflow'));
  expect(ingest.status).toBe(200);
  expect(ingest.body.data.chunks_created).toBe(4);
});
