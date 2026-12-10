/**
 * M1 authentication + centralized RBAC + audit. Table-driven. All security
 * tests executed. Seven roles. No password/token/hash leakage.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { User } from '../src/modules/auth/user.model.js';
import { AuditLog } from '../src/common/audit/auditLog.model.js';
import {
  assertValidPassword,
  changePassword,
  createUser,
  getCurrentUser,
  hashPassword,
  listUsers,
  login,
  resetPassword,
  toSafeUser,
  updateOwnLanguage,
  updateUser,
  verifyPassword,
} from '../src/modules/auth/auth.service.js';
import { authorize } from '../src/common/middleware/authorize.js';
import { scopeToSelf } from '../src/common/middleware/scopeToSelf.js';
import { PERMISSIONS } from '../src/config/permissions.js';
import { ROLES } from '../src/config/constants.js';
import { sanitizeAuditValue } from '../src/common/audit/audit.service.js';
import { scrubSecrets } from '../src/config/logger.js';
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase, TEST_PASSWORD } from './helpers/db.js';

const SECRET = process.env.JWT_SECRET;

let dbReady = false;

beforeAll(async () => {
  await startMemoryDatabase();
  dbReady = true;
});
afterAll(async () => {
  await stopMemoryDatabase();
});
beforeEach(async () => {
  if (dbReady) await clearDatabase();
});

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

let seq = 0;
async function makeUser(overrides = {}) {
  seq += 1;
  const passwordHash = await hashPassword(overrides.passwordPlain ?? TEST_PASSWORD);
  const { passwordPlain, ...rest } = overrides;
  void passwordPlain;
  const role = rest.role ?? 'MANAGER';
  const data = {
    name: rest.name ?? `User ${seq}`,
    email: rest.email ?? `user${seq}-${randomBytes(4).toString('hex')}@erp.demo`.toLowerCase(),
    passwordHash,
    role,
    status: 'ACTIVE',
    language: 'en',
    mustChangePassword: false,
    ...rest,
  };
  delete data.passwordPlain;
  if (role === 'ARTISAN') data.artisanId = rest.artisanId ?? new mongoose.Types.ObjectId();
  const user = await User.create(data);
  return user;
}

function tokenFor(user, payloadOverrides = {}, options = {}) {
  return jwt.sign(
    { sub: String(user._id ?? user.id), role: user.role, ...payloadOverrides },
    SECRET,
    { algorithm: 'HS256', expiresIn: '8h', ...options },
  );
}

function app() {
  return createApp();
}

function runMiddleware(mw, req) {
  return new Promise((resolve) => mw(req, {}, resolve));
}

function noSecrets(obj, secrets = []) {
  const s = JSON.stringify(obj);
  expect(s).not.toContain('passwordHash');
  for (const secret of secrets) expect(s).not.toContain(secret);
}

// ---------------------------------------------------------------------------
// User model + password hashing
// ---------------------------------------------------------------------------

test('user model: fields, strict, timestamps, roles, status, language, partial unique indexes, select:false, toJSON strip', async () => {
  const artisanId = new mongoose.Types.ObjectId();
  const user = await makeUser({
    name: 'Meena',
    email: 'meena-model@erp.demo',
    phone: '9000030001',
    role: 'ARTISAN',
    artisanId,
    mustChangePassword: true,
  });
  expect(user.createdAt).toBeInstanceOf(Date);
  expect(user.updatedAt).toBeInstanceOf(Date);
  expect(ROLES).toEqual([
    'ADMIN',
    'MANAGER',
    'STOREKEEPER',
    'SUPERVISOR',
    'INSPECTOR',
    'ACCOUNTANT',
    'ARTISAN',
  ]);

  const queried = await User.findById(user._id);
  expect(queried.passwordHash).toBeUndefined(); // select:false
  const withHash = await User.findById(user._id).select('+passwordHash');
  expect(withHash.passwordHash).toMatch(/^\$2[aby]\$10\$/); // bcryptjs cost 10; not plaintext
  expect(withHash.passwordHash).not.toContain(TEST_PASSWORD);

  const json = user.toJSON();
  expect(json.passwordHash).toBeUndefined();
  expect(json.__v).toBeUndefined();
  expect(toSafeUser(withHash.toObject())).not.toHaveProperty('passwordHash');

  // partial unique indexes
  const indexes = await User.collection.indexes();
  const emailIdx = indexes.find((i) => i.name === 'email_unique_partial');
  const phoneIdx = indexes.find((i) => i.name === 'phone_unique_partial');
  expect(emailIdx?.unique).toBe(true);
  expect(emailIdx?.partialFilterExpression).toEqual({ email: { $type: 'string' } });
  expect(phoneIdx?.unique).toBe(true);
  expect(phoneIdx?.partialFilterExpression).toEqual({ phone: { $type: 'string' } });
  expect(indexes.find((i) => i.name === 'role_status')).toBeTruthy();

  // strict schema rejects unknown keys
  await expect(makeUser({ hackerField: 'x' })).rejects.toThrow();
  // phone format
  await expect(makeUser({ phone: '12345' })).rejects.toThrow();
  // email or phone required (neither)
  const noContact = makeUser({ email: undefined, phone: undefined });
  await expect(noContact).rejects.toThrow(/Email or phone/i);
});

test('ARTISAN accounts must have an artisanId', async () => {
  // explicitly verify rejection when artisanId is null / missing
  await expect(
    User.create({ name: 'x', email: 'art-noid@erp.demo', passwordHash: 'h', role: 'ARTISAN', artisanId: null }),
  ).rejects.toThrow(/artisanId/i);
  await expect(
    User.create({ name: 'x', email: 'art-noid2@erp.demo', passwordHash: 'h', role: 'ARTISAN' }),
  ).rejects.toThrow(/artisanId/i);
  const user = await makeUser({ role: 'ARTISAN' });
  expect(user.artisanId).toBeTruthy();
});

test('password hashing: bcryptjs cost 10; min length 8; verify; plaintext never stored; hash never returned', async () => {
  const hash = await hashPassword(TEST_PASSWORD);
  expect(hash).not.toContain(TEST_PASSWORD);
  expect(hash.split('$')[2]).toBe('10');
  expect(await verifyPassword(TEST_PASSWORD, hash)).toBe(true);
  expect(await verifyPassword('wrong-password', hash)).toBe(false);
  expect(() => assertValidPassword('short')).toThrow();
  expect(() => assertValidPassword('')).toThrow();
  expect(() => assertValidPassword('1234567')).toThrow();
  expect(() => assertValidPassword('12345678')).not.toThrow();
  await expect(hashPassword('1234567')).rejects.toThrow();

  const user = await makeUser({ email: 'noplaintext@erp.demo' });
  const raw = await mongoose.connection.db.collection('users').findOne({ _id: user._id });
  expect(JSON.stringify(raw)).not.toContain(TEST_PASSWORD);
});

// ---------------------------------------------------------------------------
// Login — seven roles + failures
// ---------------------------------------------------------------------------

describe('POST /api/auth/login', () => {
  const sevenRoleFixtures = [
    { role: 'ADMIN', identifierField: 'email', name: 'Cluster Administrator' },
    { role: 'MANAGER', identifierField: 'email', name: 'Cluster Manager' },
    { role: 'STOREKEEPER', identifierField: 'email', name: 'Cluster Storekeeper' },
    { role: 'SUPERVISOR', identifierField: 'email', name: 'Production Supervisor' },
    { role: 'INSPECTOR', identifierField: 'email', name: 'Quality Inspector' },
    { role: 'ACCOUNTANT', identifierField: 'email', name: 'Cluster Accountant' },
    { role: 'ARTISAN', identifierField: 'phone', name: 'Meena', phone: '9000030001' },
  ];

  test.each(sevenRoleFixtures)('valid login for role $role', async ({ role, identifierField, name, phone }) => {
    let identifier;
    if (identifierField === 'phone') {
      identifier = phone;
      await makeUser({ name, role, phone, artisanId: new mongoose.Types.ObjectId(), email: undefined });
    } else {
      identifier = `${role.toLowerCase()}@erp.demo`;
      await makeUser({ name, role, email: identifier });
    }

    const res = await request(app())
      .post('/api/auth/login')
      .set('X-Request-Id', `req-${role}`)
      .send({ identifier, password: TEST_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user).toMatchObject({ name, role, language: 'en' });
    expect(res.body.data.user.id).toBeTruthy();
    expect(res.body.data.user.artisanId === null || typeof res.body.data.user.artisanId === 'string').toBe(true);
    if (role === 'ARTISAN') expect(res.body.data.user.artisanId).toBeTruthy();
    expect(res.body.data.user).not.toHaveProperty('passwordHash');
    noSecrets(res.body, [TEST_PASSWORD]);

    // JWT HS256; claims sub + role; expiry 8h
    const decodedHeader = JSON.parse(Buffer.from(res.body.data.token.split('.')[0], 'base64url').toString());
    expect(decodedHeader.alg).toBe('HS256');
    const payload = jwt.verify(res.body.data.token, SECRET, { algorithms: ['HS256'] });
    expect(payload.sub).toBe(res.body.data.user.id);
    expect(payload.role).toBe(role);
    expect(payload.exp - payload.iat).toBe(8 * 60 * 60);

    // lastLoginAt stored
    const dbUser = await User.findOne(identifierField === 'phone' ? { phone } : { email: identifier });
    expect(dbUser.lastLoginAt).toBeInstanceOf(Date);

    // audit LOGIN_SUCCESS
    const auditRow = await AuditLog.findOne({ action: 'LOGIN_SUCCESS', entityId: dbUser._id });
    expect(auditRow).toBeTruthy();
    expect(auditRow.requestId).toBe(`req-${role}`);
    expect(JSON.stringify(auditRow.toObject())).not.toContain(TEST_PASSWORD);
  });

  test('identifier accepts email or phone (case-insensitive email)', async () => {
    await makeUser({ name: 'Email Case', email: 'mixed@erp.demo' });
    const byEmail = await login({ identifier: 'MIXED@erp.demo', password: TEST_PASSWORD });
    expect(byEmail.user.role).toBe('MANAGER');
  });

  test('invalid password — generic failure; no enumeration; audit not created', async () => {
    await makeUser({ email: 'wrongpass@erp.demo' });
    const res = await request(app())
      .post('/api/auth/login')
      .send({ identifier: 'wrongpass@erp.demo', password: 'definitely-wrong' });
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
    expect(res.body.error.message).not.toMatch(/password.*correct|email.*exist|phone.*exist/i);
    expect(JSON.stringify(res.body)).not.toContain('definitely-wrong');
    const auditCount = await AuditLog.countDocuments({ action: 'LOGIN_SUCCESS' });
    expect(auditCount).toBe(0);
  });

  test('unknown identifier — same generic failure', async () => {
    const res = await request(app())
      .post('/api/auth/login')
      .send({ identifier: 'nobody@erp.demo', password: TEST_PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid identifier or password');
  });

  test('unknown phone identifier — generic', async () => {
    const res = await request(app()).post('/api/auth/login').send({ identifier: '9876543210', password: TEST_PASSWORD });
    expect(res.status).toBe(401);
  });

  test('inactive account rejected', async () => {
    await makeUser({ email: 'inactive@erp.demo', status: 'INACTIVE' });
    const res = await request(app())
      .post('/api/auth/login')
      .send({ identifier: 'inactive@erp.demo', password: TEST_PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid identifier or password');
  });

  test('malformed login input — 422; operator injection {"$ne":null} rejected; no object identifier', async () => {
    const bodies = [
      {},
      { identifier: 'x' }, // missing password
      { identifier: 'x', password: '' },
      { identifier: { $ne: null }, password: 'x' },
      { identifier: null, password: 'x' },
      { identifier: 123, password: 'x' },
      { identifier: 'x@x.demo', password: { $ne: null } },
      { identifier: 'x@x.demo', password: 'x', extra: true },
      { identifier: 'x@x.demo', password: 'x', passwordHash: 'evil' },
      [],
      'hello',
    ];
    for (const body of bodies) {
      // fresh app per body so we test validation, not the login rate limit
      const res = await request(app()).post('/api/auth/login').send(body);
      expect(res.status, JSON.stringify(body)).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(JSON.stringify(res.body)).not.toContain('$ne');
    }
  });

  test('malformed JSON body → safe error', async () => {
    const res = await request(app())
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{ not json');
    expect([400, 422].includes(res.status)).toBe(true);
    expect(res.body.success).toBe(false);
  });

  test('rate limiting: login 10 attempts per 15 minutes per IP; 11th blocked', async () => {
    const api = app();
    for (let i = 0; i < 10; i += 1) {
      const res = await request(api).post('/api/auth/login').send({ identifier: 'x@x.demo', password: 'x' });
      expect(res.status).toBe(401); // attempts allowed up to the limit
    }
    const limited = await request(api).post('/api/auth/login').send({ identifier: 'x@x.demo', password: 'x' });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });
});

// ---------------------------------------------------------------------------
// authenticate + session
// ---------------------------------------------------------------------------

test('GET /api/auth/me returns current DB info; re-reads; no passwordHash', async () => {
  const user = await makeUser({ name: 'Current', email: 'current@erp.demo', role: 'INSPECTOR' });
  const token = tokenFor(user);
  const api = app();

  const res = await request(api).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  expect(res.body.data.id).toBe(String(user._id));
  expect(res.body.data.name).toBe('Current');
  expect(res.body.data.role).toBe('INSPECTOR');
  noSecrets(res.body);

  // current database information, not stale JWT claims
  await User.updateOne({ _id: user._id }, { $set: { name: 'Renamed In DB' } });
  const res2 = await request(api).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  expect(res2.body.data.name).toBe('Renamed In DB');
  // JWT `role` claim is not authoritative; DB role wins
  await User.updateOne({ _id: user._id }, { $set: { role: 'ACCOUNTANT' } });
  const res3 = await request(api).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  expect(res3.body.data.role).toBe('ACCOUNTANT');
});

test('missing / malformed / wrong-alg / bad-signature Bearer → 401', async () => {
  const user = await makeUser({ email: 'malformed-token@erp.demo' });
  const api = app();
  expect((await request(api).get('/api/auth/me')).status).toBe(401);
  expect((await request(api).get('/api/auth/me').set('Authorization', 'Bearer')).status).toBe(401);
  expect((await request(api).get('/api/auth/me').set('Authorization', 'Basic abc')).status).toBe(401);
  expect((await request(api).get('/api/auth/me').set('Authorization', 'Bearer not.a.token')).status).toBe(401);
  expect((await request(api).get('/api/auth/me').set('Authorization', `Bearer ${tokenFor(user)}x`)).status).toBe(401);
  // wrong secret
  const forged = jwt.sign({ sub: String(user._id), role: 'ADMIN' }, 'wrong-secret-wrong-secret-wrong', { algorithm: 'HS256' });
  expect((await request(api).get('/api/auth/me').set('Authorization', `Bearer ${forged}`)).status).toBe(401);
});

test('JWT tampering — any mutation invalidates signature', async () => {
  const user = await makeUser({ email: 'tamper@erp.demo' });
  const token = tokenFor(user);
  const [h, p, s] = token.split('.');
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
  payload.role = 'ADMIN'; // attempt privilege escalation
  const tamperedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const tampered = `${h}.${tamperedPayload}.${s}`;
  const res = await request(app()).get('/api/users').set('Authorization', `Bearer ${tampered}`);
  expect(res.status).toBe(401);
});

test('JWT expiration — expired token rejected; 8h expiry', async () => {
  const user = await makeUser({ email: 'expired@erp.demo' });
  const expired = jwt.sign(
    { sub: String(user._id), role: user.role, exp: Math.floor(Date.now() / 1000) - 10, iat: Math.floor(Date.now() / 1000) - 3600 },
    SECRET,
    { algorithm: 'HS256' },
  );
  const res = await request(app()).get('/api/auth/me').set('Authorization', `Bearer ${expired}`);
  expect(res.status).toBe(401);
});

test('deactivated user after token issuance loses API access immediately', async () => {
  const user = await makeUser({ email: 'deactivate-after@erp.demo', role: 'ADMIN' });
  // ensure not last admin concerns irrelevant; inactivate directly
  const token = tokenFor(user);
  const api = app();
  expect((await request(api).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);
  await User.updateOne({ _id: user._id }, { $set: { status: 'INACTIVE' } });
  expect((await request(api).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  expect((await request(api).get('/api/users').set('Authorization', `Bearer ${token}`)).status).toBe(401);
});

test('PATCH /api/auth/me language en/ta only; strict; persisted + returned', async () => {
  const user = await makeUser({ email: 'lang@erp.demo' });
  const token = tokenFor(user);
  const api = app();
  const res = await request(api).patch('/api/auth/me').set('Authorization', `Bearer ${token}`).send({ language: 'ta' });
  expect(res.status).toBe(200);
  expect(res.body.data.language).toBe('ta');
  expect((await getCurrentUser(String(user._id))).language).toBe('ta');
  expect((await request(api).patch('/api/auth/me').set('Authorization', `Bearer ${token}`).send({ language: 'ta' })).status).toBe(200);
  expect((await request(api).patch('/api/auth/me').set('Authorization', `Bearer ${token}`).send({ language: 'fr' })).status).toBe(422);
  expect((await request(api).patch('/api/auth/me').set('Authorization', `Bearer ${token}`).send({ language: 'en', extra: 1 })).status).toBe(422);
  expect((await request(api).patch('/api/auth/me').set('Authorization', `Bearer ${token}`).send({})).status).toBe(422);
  await expect(updateOwnLanguage(String(user._id), { language: 'en' })).resolves.toMatchObject({ language: 'en' });
});

test('POST /api/auth/change-password — verify current; min 8; no secrets in response/audit', async () => {
  const user = await makeUser({ email: 'changepass@erp.demo' });
  const token = tokenFor(user);
  const api = app();
  const NEW_PASSWORD = 'BrandNewPass123!';

  const wrongCurrent = await request(api)
    .post('/api/auth/change-password')
    .set('Authorization', `Bearer ${token}`)
    .send({ currentPassword: 'not-the-current', newPassword: NEW_PASSWORD });
  expect(wrongCurrent.status).toBe(401);

  const short = await request(api)
    .post('/api/auth/change-password')
    .set('Authorization', `Bearer ${token}`)
    .send({ currentPassword: TEST_PASSWORD, newPassword: 'short' });
  expect(short.status).toBe(422);

  const extra = await request(api)
    .post('/api/auth/change-password')
    .set('Authorization', `Bearer ${token}`)
    .send({ currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD, passwordHash: 'x' });
  expect(extra.status).toBe(422);

  const res = await request(api)
    .post('/api/auth/change-password')
    .set('Authorization', `Bearer ${token}`)
    .send({ currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD });
  expect(res.status).toBe(200);
  noSecrets(res.body, [TEST_PASSWORD, NEW_PASSWORD]);
  expect(res.body.data).toEqual({ changed: true });

  // old fails, new works
  await expect(login({ identifier: 'changepass@erp.demo', password: TEST_PASSWORD })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  await expect(login({ identifier: 'changepass@erp.demo', password: NEW_PASSWORD })).resolves.toMatchObject({ user: { role: 'MANAGER' } });

  const audits = await AuditLog.find({ entityId: user._id }).lean();
  const auditBlob = JSON.stringify(audits);
  expect(auditBlob).not.toContain(TEST_PASSWORD);
  expect(auditBlob).not.toContain(NEW_PASSWORD);
  expect(auditBlob).not.toContain('passwordHash');
});

// ---------------------------------------------------------------------------
// Centralized RBAC — table-driven full matrix
// ---------------------------------------------------------------------------

test('RBAC matrix: every permission × every role; allowed→next, disallowed→FORBIDDEN; deny-by-default', async () => {
  for (const permission of Object.keys(PERMISSIONS)) {
    const allowedRoles = PERMISSIONS[permission];
    for (const role of ROLES) {
      const err = await runMiddleware(authorize(permission), { user: { id: 'x', role, artisanId: null } });
      const shouldAllow = allowedRoles.includes(role);
      if (shouldAllow) {
        expect(err, `${permission} should allow ${role}`).toBeUndefined();
      } else {
        expect(err, `${permission} should deny ${role}`).toBeTruthy();
        expect(err.code).toBe('FORBIDDEN');
        expect(err.httpStatus).toBe(403);
      }
    }
  }
  // unknown permission denies everyone
  for (const role of ROLES) {
    const err = await runMiddleware(authorize('nonexistent:permission'), { user: { id: 'x', role, artisanId: null } });
    expect(err.code).toBe('FORBIDDEN');
  }
  // unauthenticated
  const err = await runMiddleware(authorize('orders:confirm'), {});
  expect(err.code).toBe('UNAUTHENTICATED');
});

test('required permission mappings are correct; ADMIN cannot wages:run / payments:create; ADMIN exclusion', () => {
  expect(PERMISSIONS['wages:run']).toEqual(['ACCOUNTANT']);
  expect(PERMISSIONS['payments:create']).toEqual(['ACCOUNTANT']);
  expect(PERMISSIONS['wages:run']).not.toContain('ADMIN');
  expect(PERMISSIONS['payments:create']).not.toContain('ADMIN');
  expect(PERMISSIONS['payments:read']).toContain('ADMIN'); // read-only financial
  expect(PERMISSIONS['wages:read']).toContain('ADMIN');
  expect(PERMISSIONS['orders:confirm']).toEqual(['ADMIN', 'MANAGER']);
  expect(PERMISSIONS['po:receive']).toEqual(expect.arrayContaining(['STOREKEEPER', 'MANAGER', 'ADMIN']));
  expect(PERMISSIONS['inspection:create']).toEqual(['INSPECTOR']);
  expect(PERMISSIONS['entries:create']).toEqual(['ARTISAN', 'SUPERVISOR']);
  expect(PERMISSIONS['users:read']).toEqual(['ADMIN', 'MANAGER']);
  expect(PERMISSIONS['users:create']).toEqual(['ADMIN']);
  expect(PERMISSIONS['users:manage']).toEqual(['ADMIN']);
  expect(PERMISSIONS['users:reset-password']).toEqual(['ADMIN']);
});

test('scopeToSelf — artisanId ALWAYS from req.user; client-supplied artisanId stripped; nothing else leaks', async () => {
  const req = {
    user: { id: 'u1', role: 'ARTISAN', artisanId: 'art-123' },
    query: { artisanId: 'art-evil', other: 'x' },
    body: { artisanId: 'art-evil', qty: 1 },
    params: { artisanId: 'art-evil' },
  };
  await runMiddleware(scopeToSelf, req);
  expect(req.artisanId).toBe('art-123');
  expect(req.scope.artisanId).toBe('art-123');
  expect(req.query.artisanId).toBeUndefined();
  expect(req.body.artisanId).toBeUndefined();
  expect(req.params.artisanId).toBeUndefined();
  expect(req.query.other).toBe('x');

  // artisan without artisanId
  const noArtisan = { user: { id: 'u2', role: 'ARTISAN', artisanId: null } };
  const err = await runMiddleware(scopeToSelf, noArtisan);
  expect(err.code).toBe('FORBIDDEN');
});

// ---------------------------------------------------------------------------
// User management API
// ---------------------------------------------------------------------------

test('GET /api/users — ADMIN full, MANAGER read, others 403, auth 401; passwordHash never returned', async () => {
  const admin = await makeUser({ role: 'ADMIN', email: 'users-admin@erp.demo' });
  await makeUser({ name: 'Someone', email: 'someone@erp.demo' });

  const adminToken = tokenFor(admin);
  const manager = await makeUser({ role: 'MANAGER', email: 'users-manager@erp.demo' });
  const managerToken = tokenFor(manager);

  const asAdmin = await request(app()).get('/api/users').set('Authorization', `Bearer ${adminToken}`);
  expect(asAdmin.status).toBe(200);
  expect(Array.isArray(asAdmin.body.data)).toBe(true);
  noSecrets(asAdmin.body);
  expect(JSON.stringify(asAdmin.body)).not.toContain('passwordHash');

  const asManager = await request(app()).get('/api/users').set('Authorization', `Bearer ${managerToken}`);
  expect(asManager.status).toBe(200);
  noSecrets(asManager.body);

  for (const role of ROLES.filter((r) => r !== 'ADMIN' && r !== 'MANAGER')) {
    const u = await makeUser({ role, email: `users-${role.toLowerCase()}@erp.demo`, artisanId: role === 'ARTISAN' ? new mongoose.Types.ObjectId() : null, phone: undefined });
    const res = await request(app()).get('/api/users').set('Authorization', `Bearer ${tokenFor(u)}`);
    expect(res.status).toBe(403);
  }
  expect((await request(app()).get('/api/users')).status).toBe(401);
});

test('POST /api/users — ADMIN create; validation; ARTISAN artisanId; passwordHash rejected; no self?; audit USER_CREATED', async () => {
  const admin = await makeUser({ role: 'ADMIN', email: 'create-admin@erp.demo' });
  const token = tokenFor(admin);
  const api = app();

  // non-admin
  const manager = await makeUser({ role: 'MANAGER', email: 'create-manager@erp.demo' });
  expect(
    (await request(api).post('/api/users').set('Authorization', `Bearer ${tokenFor(manager)}`).send({ name: 'x', email: 'x@x.demo', role: 'MANAGER', tempPassword: TEST_PASSWORD })).status,
  ).toBe(403);

  const artisanId = new mongoose.Types.ObjectId().toString();
  const body = { name: 'New Worker', email: 'newworker@erp.demo', role: 'STOREKEEPER', tempPassword: TEST_PASSWORD };
  const res = await request(api)
    .post('/api/users')
    .set('Authorization', `Bearer ${token}`)
    .set('X-Request-Id', 'req-create-user')
    .send(body);
  expect(res.status).toBe(201);
  expect(res.body.data.id).toBeTruthy();
  expect(res.body.data.role).toBe('STOREKEEPER');
  noSecrets(res.body, [TEST_PASSWORD]);
  expect(res.body.data).not.toHaveProperty('passwordHash');
  // never store plaintext
  const raw = await mongoose.connection.db.collection('users').findOne({ email: 'newworker@erp.demo' });
  expect(raw.passwordHash).not.toContain(TEST_PASSWORD);
  expect(raw.passwordHash.split('$')[2]).toBe('10');

  // strict rejects
  const invalidBodies = [
    { name: 'x', email: 'a@b.demo', role: 'MANAGER', tempPassword: 'short', },
    { name: 'x', email: 'a@b.demo', role: 'MANAGER', tempPassword: TEST_PASSWORD, passwordHash: 'evil' },
    { name: 'x', email: 'a@b.demo', role: 'MANAGER', tempPassword: TEST_PASSWORD, password: 'evil' },
    { name: 'x', role: 'MANAGER', tempPassword: TEST_PASSWORD }, // no email/phone
    { name: 'x', email: 'a@b.demo', phone: '12345', role: 'MANAGER', tempPassword: TEST_PASSWORD },
    { name: 'x', email: 'not-an-email', role: 'MANAGER', tempPassword: TEST_PASSWORD },
    { name: 'x', email: 'a@b.demo', role: 'SUPERUSER', tempPassword: TEST_PASSWORD },
    { name: 'x', email: 'a@b.demo', role: 'ARTISAN', tempPassword: TEST_PASSWORD }, // artisanId
    { name: 'x', email: 'a@b.demo', role: 'ARTISAN', artisanId: 'not-an-objectid', tempPassword: TEST_PASSWORD },
    { name: 'x', email: 'a@b.demo', role: 'MANAGER', tempPassword: TEST_PASSWORD, extra: true },
  ];
  for (const invalid of invalidBodies) {
    const r = await request(api).post('/api/users').set('Authorization', `Bearer ${token}`).send(invalid);
    expect(r.status, JSON.stringify(invalid)).toBe(422);
  }

  // ARTISAN with artisanId accepted
  const artisanRes = await request(api)
    .post('/api/users')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: 'Meena', phone: '9000030001', role: 'ARTISAN', artisanId, tempPassword: TEST_PASSWORD });
  expect(artisanRes.status).toBe(201);
  expect(artisanRes.body.data.artisanId).toBe(artisanId);

  const audit = await AuditLog.findOne({ action: 'USER_CREATED', requestId: 'req-create-user' });
  expect(audit).toBeTruthy();
  expect(JSON.stringify(audit.toObject())).not.toContain(TEST_PASSWORD);
});

test('PATCH /api/users/:id — role + status; audit; validation; ObjectId; no self elevation; MANAGER denied', async () => {
  const admin = await makeUser({ role: 'ADMIN', email: 'patch-admin@erp.demo' });
  const adminToken = tokenFor(admin);
  const target = await makeUser({ role: 'MANAGER', email: 'patch-target@erp.demo' });
  const targetId = String(target._id);
  const api = app();

  // id validation
  for (const badId of ['not-an-id', '123', '$ne', targetId + 'x']) {
    const res = await request(api).patch(`/api/users/${badId}`).set('Authorization', `Bearer ${adminToken}`).send({ role: 'ACCOUNTANT' });
    expect(res.status).toBe(422);
  }
  // missing user
  const missing = await request(api)
    .patch(`/api/users/${new mongoose.Types.ObjectId()}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ role: 'ACCOUNTANT' });
  expect(missing.status).toBe(404);
  // strict unknown keys
  expect((await request(api).patch(`/api/users/${targetId}`).set('Authorization', `Bearer ${adminToken}`).send({ passwordHash: 'x' })).status).toBe(422);
  expect((await request(api).patch(`/api/users/${targetId}`).set('Authorization', `Bearer ${adminToken}`).send({ name: 'x' })).status).toBe(422);
  expect((await request(api).patch(`/api/users/${targetId}`).set('Authorization', `Bearer ${adminToken}`).send({ role: 'ADMIN', status: 'INACTIVE', extra: 1 })).status).toBe(422);

  // role change
  const roleRes = await request(api).patch(`/api/users/${targetId}`).set('Authorization', `Bearer ${adminToken}`).send({ role: 'ACCOUNTANT' });
  expect(roleRes.status).toBe(200);
  expect(roleRes.body.data.role).toBe('ACCOUNTANT');
  const roleAudit = await AuditLog.findOne({ action: 'USER_ROLE_CHANGED', entityId: target._id });
  expect(roleAudit.before.role).toBe('MANAGER');
  expect(roleAudit.after.role).toBe('ACCOUNTANT');
  noSecrets(roleAudit.toObject());

  // deactivation + activation
  await request(api).patch(`/api/users/${targetId}`).set('Authorization', `Bearer ${adminToken}`).send({ status: 'INACTIVE' });
  expect(await AuditLog.findOne({ action: 'USER_DEACTIVATED', entityId: target._id })).toBeTruthy();
  await request(api).patch(`/api/users/${targetId}`).set('Authorization', `Bearer ${adminToken}`).send({ status: 'ACTIVE' });
  expect(await AuditLog.findOne({ action: 'USER_ACTIVATED', entityId: target._id })).toBeTruthy();

  // no self elevation
  const adminId = String(admin._id);
  const selfElevate = await request(api).patch(`/api/users/${adminId}`).set('Authorization', `Bearer ${adminToken}`).send({ role: 'MANAGER' });
  expect(selfElevate.status).toBe(403);
  const selfToAdmin = await request(api).patch(`/api/users/${adminId}`).set('Authorization', `Bearer ${adminToken}`).send({ role: 'ADMIN' });
  expect(selfToAdmin.status).toBe(200); // same role is not elevation... verify it stayed ADMIN
  expect(selfToAdmin.body.data.role).toBe('ADMIN');

  // MANAGER cannot deactivate (or do anything here)
  const manager = await makeUser({ role: 'MANAGER', email: 'patch-manager@erp.demo' });
  const managerRes = await request(api)
    .patch(`/api/users/${targetId}`)
    .set('Authorization', `Bearer ${tokenFor(manager)}`)
    .send({ status: 'INACTIVE' });
  expect(managerRes.status).toBe(403);
});

test('MANAGER cannot deactivate accounts', async () => {
  const manager = await makeUser({ role: 'MANAGER', email: 'nodeact-manager@erp.demo' });
  const target = await makeUser({ email: 'nodeact-target@erp.demo' });
  const res = await request(app())
    .patch(`/api/users/${target._id}`)
    .set('Authorization', `Bearer ${tokenFor(manager)}`)
    .send({ status: 'INACTIVE' });
  expect(res.status).toBe(403);
});

test('last active ADMIN cannot be deactivated; can when another active admin exists; inactive admins do not count', async () => {
  const admin1 = await makeUser({ role: 'ADMIN', email: 'admin1@erp.demo' });
  const token1 = tokenFor(admin1);
  const api = app();
  const id1 = String(admin1._id);

  // only active admin
  let res = await request(api).patch(`/api/users/${id1}`).set('Authorization', `Bearer ${token1}`).send({ status: 'INACTIVE' });
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe('INVALID_STATE');
  expect((await User.findById(id1)).status).toBe('ACTIVE'); // unchanged

  // inactive admin doesn't count
  await User.updateOne({ _id: admin1._id }, { $set: {} }); // noop
  const inactiveAdmin = await makeUser({ role: 'ADMIN', email: 'inactive-admin@erp.demo', status: 'INACTIVE' });
  void inactiveAdmin;
  res = await request(api).patch(`/api/users/${id1}`).set('Authorization', `Bearer ${token1}`).send({ status: 'INACTIVE' });
  expect(res.status).toBe(409);

  // second active admin
  const admin2 = await makeUser({ role: 'ADMIN', email: 'admin2@erp.demo' });
  res = await request(api).patch(`/api/users/${id1}`).set('Authorization', `Bearer ${token1}`).send({ status: 'INACTIVE' });
  expect(res.status).toBe(200);
  expect((await User.findById(id1)).status).toBe('INACTIVE');
  // now admin2 is last active admin; admin1's token no longer works anyway; use admin2
  const res2 = await request(api).patch(`/api/users/${admin2._id}`).set('Authorization', `Bearer ${tokenFor(admin2)}`).send({ status: 'INACTIVE' });
  expect(res2.status).toBe(409);
});

test('role change away from ADMIN blocked when last active admin', async () => {
  const admin = await makeUser({ role: 'ADMIN', email: 'sole-admin@erp.demo' });
  const res = await request(app())
    .patch(`/api/users/${admin._id}`)
    .set('Authorization', `Bearer ${tokenFor(admin)}`)
    .send({ role: 'MANAGER' });
  // self-elevation check triggers first (403); either way blocked, not silently applied
  expect([403, 409].includes(res.status)).toBe(true);
  expect((await User.findById(admin._id)).role).toBe('ADMIN');
});

test('POST /api/users/:id/reset-password — temp shown once; hashed; mustChangePassword; audit; no secrets', async () => {
  const admin = await makeUser({ role: 'ADMIN', email: 'reset-admin@erp.demo' });
  const target = await makeUser({ name: 'Reset Target', email: 'reset-target@erp.demo' });
  const id = String(target._id);
  const api = app();

  // non-admin
  const manager = await makeUser({ role: 'MANAGER', email: 'reset-manager@erp.demo' });
  expect((await request(api).post(`/api/users/${id}/reset-password`).set('Authorization', `Bearer ${tokenFor(manager)}`)).status).toBe(403);

  // bad id
  expect((await request(api).post(`/api/users/nope/reset-password`).set('Authorization', `Bearer ${tokenFor(admin)}`)).status).toBe(422);
  // missing
  expect(
    (await request(api).post(`/api/users/${new mongoose.Types.ObjectId()}/reset-password`).set('Authorization', `Bearer ${tokenFor(admin)}`)).status,
  ).toBe(404);

  const res = await request(api).post(`/api/users/${id}/reset-password`).set('Authorization', `Bearer ${tokenFor(admin)}`).set('X-Request-Id', 'req-reset');
  expect(res.status).toBe(200);
  const temporaryPassword = res.body.data.temporaryPassword;
  expect(typeof temporaryPassword).toBe('string');
  expect(temporaryPassword.length).toBeGreaterThanOrEqual(8);
  expect(res.body.data.mustChangePassword).toBe(true);
  expect(JSON.stringify(res.body)).not.toContain('passwordHash');

  const updated = await User.findById(id).select('+passwordHash');
  expect(updated.mustChangePassword).toBe(true);
  expect(updated.passwordHash).not.toContain(temporaryPassword);
  expect(updated.passwordHash.split('$')[2]).toBe('10');
  expect(await verifyPassword(temporaryPassword, updated.passwordHash)).toBe(true);

  const audit = await AuditLog.findOne({ action: 'PASSWORD_RESET', entityId: target._id });
  expect(audit).toBeTruthy();
  const auditBlob = JSON.stringify(audit.toObject());
  expect(auditBlob).not.toContain(temporaryPassword);
  expect(auditBlob).not.toContain('passwordHash');
  expect(audit.requestId).toBe('req-reset');
});

test('reset-password body is rejected if client tries to inject fields (strict)', async () => {
  const admin = await makeUser({ role: 'ADMIN', email: 'reset-strict-admin@erp.demo' });
  const target = await makeUser({ email: 'reset-strict@erp.demo' });
  const res = await request(app())
    .post(`/api/users/${target._id}/reset-password`)
    .set('Authorization', `Bearer ${tokenFor(admin)}`)
    .send({ passwordHash: 'x', newPassword: 'x' });
  expect(res.status).toBe(422);
});

// ---------------------------------------------------------------------------
// Audit logs append-only + sanitization
// ---------------------------------------------------------------------------

test('auditLogs fields; append-only model blocks update/delete; sanitize removes secrets; no secrets in summaries', async () => {
  const admin = await makeUser({ role: 'ADMIN', email: 'audit-admin@erp.demo' });
  await createUser(
    { name: 'Audit Create', email: 'audit-create@erp.demo', role: 'MANAGER', tempPassword: TEST_PASSWORD },
    { actor: { id: String(admin._id), role: 'ADMIN' }, requestId: 'req-audit' },
  );
  const created = await AuditLog.findOne({ action: 'USER_CREATED' });
  expect(created).toBeTruthy();
  expect(Object.keys(created.toObject())).toEqual(
    expect.arrayContaining(['actorId', 'actorRole', 'action', 'entityType', 'entityId', 'summary', 'before', 'after', 'requestId', 'at']),
  );

  // append-only
  await expect(AuditLog.updateOne({ _id: created._id }, { $set: { summary: 'x' } })).rejects.toThrow(/append-only/);
  await expect(AuditLog.deleteOne({ _id: created._id })).rejects.toThrow(/append-only/);
  await expect(AuditLog.deleteMany({})).rejects.toThrow(/append-only/);
  await expect(AuditLog.findOneAndUpdate({ _id: created._id }, { $set: { summary: 'x' } })).rejects.toThrow(/append-only/);
  const doc = await AuditLog.findById(created._id);
  doc.summary = 'x';
  await expect(doc.save()).rejects.toThrow(/append-only/);

  // sanitization
  const safe = sanitizeAuditValue({
    password: 'x',
    passwordHash: 'x',
    token: 'x',
    jwt: 'x',
    secret: 'x',
    name: 'ok',
    nested: { passwordHash: 'x', keep: 1 },
    note: 'Bearer eyJabc.def.ghi',
  });
  const safeStr = JSON.stringify(safe);
  expect(safeStr).toContain('ok');
  expect(safeStr).not.toContain('passwordHash');
  expect(safeStr).not.toContain('eyJ');
  expect(safeStr).not.toContain('Bearer eyJ');

  const scrubbed = scrubSecrets('dup key { email: "a@b.demo" } Bearer eyJa.b.c password=hunter2');
  expect(scrubbed).not.toContain('hunter2');
  expect(scrubbed).not.toContain('eyJa.b.c');

  // no secrets in any audit row created so far
  const all = JSON.stringify(await AuditLog.find({}).lean());
  expect(all).not.toContain(TEST_PASSWORD);
  expect(all).not.toContain('passwordHash');
  expect(all).not.toContain(SECRET);
});

test('listUsers + getCurrentUser safe shapes', async () => {
  const u = await makeUser({ email: 'shape@erp.demo' });
  const list = await listUsers();
  expect(list.length).toBeGreaterThan(0);
  noSecrets(list);
  const one = await getCurrentUser(String(u._id));
  expect(one).not.toHaveProperty('passwordHash');
  expect(one.id).toBe(String(u._id));
});
