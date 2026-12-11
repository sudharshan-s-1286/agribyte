/** Public registration (PENDING), ADMIN-only approval, duplicate rejection, and role-validated login tests. */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { User } from '../src/modules/auth/user.model.js';
import { hashPassword } from '../src/modules/auth/auth.service.js';
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from './helpers/db.js';

let app;
beforeAll(async () => {
  await startMemoryDatabase();
  app = createApp();
});
afterAll(async () => {
  await stopMemoryDatabase();
});
beforeEach(async () => {
  await clearDatabase();
});

function tokenFor(user) {
  return jwt.sign({ sub: String(user._id), role: user.role }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '8h' });
}

test('public signup creates PENDING account without JWT, rejects duplicates, blocks login until ADMIN approves, and enforces role match on login', async () => {
  const api = request(app);
  const pw = 'StrongPass123!';

  // Create an ADMIN and a MANAGER for approval authorization checks
  const admin = await User.create({ name: 'Admin', email: 'admin@erp.demo', passwordHash: await hashPassword(pw), role: 'ADMIN', status: 'ACTIVE' });
  const manager = await User.create({ name: 'Manager', email: 'mgr@erp.demo', passwordHash: await hashPassword(pw), role: 'MANAGER', status: 'ACTIVE' });

  // 1. Public signup requesting ADMIN -> stays PENDING, no token
  const regRes = await api.post('/api/auth/register').send({
    name: 'Hopeful Admin',
    identifier: 'newuser@erp.demo',
    password: pw,
    confirmPassword: pw,
    role: 'ADMIN',
  });
  expect(regRes.status).toBe(201);
  expect(regRes.body.data.token).toBeUndefined();
  expect(regRes.body.data.user.status).toBe('PENDING');
  expect(regRes.body.data.user.role).toBe('ADMIN');
  const pendingUserId = regRes.body.data.user.id;

  // 2. Duplicate registration rejected
  const dupRes = await api.post('/api/auth/register').send({
    name: 'Dup',
    identifier: 'newuser@erp.demo',
    password: pw,
    confirmPassword: pw,
    role: 'MANAGER',
  });
  expect(dupRes.status).toBe(409);

  // 3. PENDING account cannot log in
  const pendingLogin = await api.post('/api/auth/login').send({ identifier: 'newuser@erp.demo', password: pw, role: 'ADMIN' });
  expect(pendingLogin.status).toBe(401);

  // 4. MANAGER cannot approve registrations (403)
  const mgrApprove = await api
    .patch(`/api/users/${pendingUserId}`)
    .set('Authorization', `Bearer ${tokenFor(manager)}`)
    .send({ status: 'ACTIVE', role: 'MANAGER' });
  expect(mgrApprove.status).toBe(403);

  // 5. ADMIN approves and assigns MANAGER role
  const adminApprove = await api
    .patch(`/api/users/${pendingUserId}`)
    .set('Authorization', `Bearer ${tokenFor(admin)}`)
    .send({ status: 'ACTIVE', role: 'MANAGER' });
  expect(adminApprove.status).toBe(200);
  expect(adminApprove.body.data.status).toBe('ACTIVE');
  expect(adminApprove.body.data.role).toBe('MANAGER');

  // 6. Login rejects mismatched selected role
  const wrongRole = await api.post('/api/auth/login').send({ identifier: 'newuser@erp.demo', password: pw, role: 'ADMIN' });
  expect(wrongRole.status).toBe(401);

  // 7. Login succeeds with matching role
  const okLogin = await api.post('/api/auth/login').send({ identifier: 'newuser@erp.demo', password: pw, role: 'MANAGER' });
  expect(okLogin.status).toBe(200);
  expect(okLogin.body.data.user.role).toBe('MANAGER');
  expect(okLogin.body.data.token).toBeTruthy();
});
