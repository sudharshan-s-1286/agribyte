/** Focused tests for the Vishwa Chatbot Node proxy endpoint (`POST /api/ai/chatbot`). */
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

test('POST /api/ai/chatbot rejects unauthenticated and ARTISAN callers', async () => {
  const unauth = await request(app).post('/api/ai/chatbot').send({ question: 'Hello' });
  expect(unauth.status).toBe(401);

  const artisanToken = await makeToken('ARTISAN');
  const forbidden = await request(app)
    .post('/api/ai/chatbot')
    .set('Authorization', `Bearer ${artisanToken}`)
    .send({ question: 'Hello' });
  expect(forbidden.status).toBe(403);
});

test('POST /api/ai/chatbot validates request body and proxies to FastAPI with internal key and auth', async () => {
  const token = await makeToken('MANAGER');

  const invalid = await request(app)
    .post('/api/ai/chatbot')
    .set('Authorization', `Bearer ${token}`)
    .send({ question: '   ' });
  expect(invalid.status).toBe(422);

  process.env.AI_SERVICE_URL = 'http://127.0.0.1:8001';
  process.env.AI_INTERNAL_KEY = 'super-secret-internal-key';
  resetEnvCache();

  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      question: 'What is the workflow?',
      answer: 'Order -> BOM -> PO -> Batch -> QC -> Wages.',
      answered: true,
      llm_configured: true,
      llm_provider: 'openai_compatible',
      sources: [],
      retrieval: { top_k: 5, total_matches: 0, has_context: false, filters_applied: {} },
      route_type: 'document_rag',
      live_data: [],
      warnings: [],
    }),
  });
  globalThis.fetch = fetchMock;

  const res = await request(app)
    .post('/api/ai/chatbot')
    .set('Authorization', `Bearer ${token}`)
    .send({ question: 'What is the workflow?' });

  expect(res.status).toBe(200);
  expect(res.body.success).toBe(true);
  expect(res.body.data.answer).toBe('Order -> BOM -> PO -> Batch -> QC -> Wages.');

  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('http://127.0.0.1:8001/api/v1/chatbot/ask');
  expect(init.method).toBe('POST');
  expect(init.headers['X-Internal-API-Key']).toBe('super-secret-internal-key');
  expect(init.headers.Authorization).toBe(`Bearer ${token}`);
  expect(JSON.parse(init.body)).toEqual({ question: 'What is the workflow?' });
});

test('POST /api/ai/chatbot handles unavailable AI service and timeout cleanly', async () => {
  const token = await makeToken('ADMIN');
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:8001';
  process.env.AI_INTERNAL_KEY = 'super-secret-internal-key';
  resetEnvCache();

  globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
  const unavailable = await request(app)
    .post('/api/ai/chatbot')
    .set('Authorization', `Bearer ${token}`)
    .send({ question: 'Status?' });
  expect(unavailable.status).toBe(503);
  expect(unavailable.body.success).toBe(false);
  expect(unavailable.body.error.code).toBe('AI_UNAVAILABLE');

  const abortErr = new Error('The operation was aborted');
  abortErr.name = 'AbortError';
  globalThis.fetch = vi.fn().mockRejectedValue(abortErr);
  const timeout = await request(app)
    .post('/api/ai/chatbot')
    .set('Authorization', `Bearer ${token}`)
    .send({ question: 'Status?' });
  expect(timeout.status).toBe(504);
  expect(timeout.body.success).toBe(false);
  expect(timeout.body.error.code).toBe('AI_TIMEOUT');
});

test('requestChatbotAsk defaults to 60000 ms timeout and respects AI_CHATBOT_TIMEOUT_MS', async () => {
  const { requestChatbotAsk } = await import('../src/modules/ai/ai.client.js');
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:8001';
  process.env.AI_INTERNAL_KEY = 'super-secret-internal-key';
  resetEnvCache();

  globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ answer: 'ok' }) });
  const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

  await requestChatbotAsk({ question: 'Default timeout?' });
  expect(setTimeoutSpy.mock.calls.some((call) => call[1] === 60000)).toBe(true);

  setTimeoutSpy.mockClear();
  process.env.AI_CHATBOT_TIMEOUT_MS = '45000';
  resetEnvCache();

  await requestChatbotAsk({ question: 'Override timeout?' });
  expect(setTimeoutSpy.mock.calls.some((call) => call[1] === 45000)).toBe(true);

  setTimeoutSpy.mockRestore();
});
