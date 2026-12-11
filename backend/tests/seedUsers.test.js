/** `npm run seed:admin` — only ADMIN created, idempotent, ADMIN_PASSWORD required, no other demo accounts. */
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { User } from '../src/modules/auth/user.model.js';
import { seedAdmin, DEFAULT_ADMIN_EMAIL } from '../src/seed/seedAdmin.js';
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from './helpers/db.js';

const ADMIN_PW = 'AdminBootstrap123!';

let ready = false;
beforeAll(async () => {
  await startMemoryDatabase();
  ready = true;
});
afterAll(async () => {
  await stopMemoryDatabase();
});
beforeEach(async () => {
  if (ready) await clearDatabase();
});

test('only ADMIN is created by seedAdmin, idempotent, password not overwritten on re-run, no other demo accounts', async () => {
  const first = await seedAdmin(ADMIN_PW, DEFAULT_ADMIN_EMAIL);
  expect(first).toEqual({ created: 1, existing: 0, email: 'admin@erp.demo' });

  const second = await seedAdmin('DifferentPassword123!', DEFAULT_ADMIN_EMAIL);
  expect(second).toEqual({ created: 0, existing: 1, email: 'admin@erp.demo' });

  expect(await User.countDocuments()).toBe(1);
  const admin = await User.findOne({ email: 'admin@erp.demo' }).select('+passwordHash').lean();
  expect(admin.role).toBe('ADMIN');
  expect(admin.status).toBe('ACTIVE');
  expect(admin.passwordHash.split('$')[2]).toBe('10');

  // Verify no other default demo accounts were created
  for (const email of ['manager@erp.demo', 'store@erp.demo', 'supervisor@erp.demo', 'inspector@erp.demo', 'accounts@erp.demo']) {
    expect(await User.exists({ email })).toBeNull();
  }
  expect(await User.exists({ phone: '9000030001' })).toBeNull();

  // Original password still works (not overwritten by second run)
  const app = createApp();
  const res = await request(app).post('/api/auth/login').send({ identifier: 'admin@erp.demo', password: ADMIN_PW, role: 'ADMIN' });
  expect(res.status).toBe(200);
  expect(res.body.data.user.role).toBe('ADMIN');
});

test('missing / too-short ADMIN_PASSWORD fails with clear error', async () => {
  await expect(seedAdmin(undefined)).rejects.toThrow(/ADMIN_PASSWORD.*at least 8|missing or too short/i);
  await expect(seedAdmin('')).rejects.toThrow(/ADMIN_PASSWORD|missing or too short/i);
  await expect(seedAdmin('short')).rejects.toThrow(/at least 8/i);
});

test('seedAdmin preserves existing unrelated accounts', async () => {
  const { hashPassword } = await import('../src/modules/auth/auth.service.js');
  await User.create({
    name: 'Existing Manager',
    email: 'existing@erp.demo',
    passwordHash: await hashPassword(ADMIN_PW),
    role: 'MANAGER',
  });
  await seedAdmin(ADMIN_PW);
  expect(await User.countDocuments()).toBe(2);
  expect(await User.exists({ email: 'existing@erp.demo' })).toBeTruthy();
});
