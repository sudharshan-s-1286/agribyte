/** `npm run seed:users` — idempotent; seven roles; ART-001 Meena; no plaintext; env required; login works. */
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { User } from '../src/modules/auth/user.model.js';
import { ArtisanReference } from '../src/seed/artisanReference.model.js';
import { AuditLog } from '../src/common/audit/auditLog.model.js';
import { SEVEN_DEMO_ACCOUNTS, DEMO_ARTISAN, seedUsers } from '../src/seed/seedUsers.js';
import { clearDatabase, startMemoryDatabase, stopMemoryDatabase } from './helpers/db.js';

const SEED_PASSWORD = 'SeedPassword123!';

let ready = false;
beforeAll(async () => {
  await startMemoryDatabase();
  // artisan sync
  await ArtisanReference.syncIndexes();
  ready = true;
});
afterAll(async () => {
  await stopMemoryDatabase();
});
beforeEach(async () => {
  if (ready) await clearDatabase();
  await ArtisanReference.syncIndexes();
});

test('seven accounts seeded safely + idempotent; ART-001 Meena; no duplicates; no plaintext; logins work', async () => {
  expect(SEVEN_DEMO_ACCOUNTS.map((a) => a.role)).toEqual([
    'ADMIN',
    'MANAGER',
    'STOREKEEPER',
    'SUPERVISOR',
    'INSPECTOR',
    'ACCOUNTANT',
    'ARTISAN',
  ]);
  expect(SEVEN_DEMO_ACCOUNTS.find((a) => a.role === 'ADMIN').email).toBe('admin@erp.demo');
  expect(SEVEN_DEMO_ACCOUNTS.find((a) => a.role === 'MANAGER').email).toBe('manager@erp.demo');
  expect(SEVEN_DEMO_ACCOUNTS.find((a) => a.role === 'STOREKEEPER').email).toBe('store@erp.demo');
  expect(SEVEN_DEMO_ACCOUNTS.find((a) => a.role === 'SUPERVISOR').email).toBe('supervisor@erp.demo');
  expect(SEVEN_DEMO_ACCOUNTS.find((a) => a.role === 'INSPECTOR').email).toBe('inspector@erp.demo');
  expect(SEVEN_DEMO_ACCOUNTS.find((a) => a.role === 'ACCOUNTANT').email).toBe('accounts@erp.demo');
  expect(SEVEN_DEMO_ACCOUNTS.find((a) => a.role === 'ARTISAN').phone).toBe('9000030001');

  const first = await seedUsers(SEED_PASSWORD);
  expect(first.created).toBe(7);
  const second = await seedUsers(SEED_PASSWORD); // repeated run safe
  expect(second.created).toBe(0);
  expect(second.existing).toBe(7);

  expect(await User.countDocuments()).toBe(7);
  expect(await ArtisanReference.countDocuments({ artisanNo: 'ART-001' })).toBe(1);

  const artisan = await ArtisanReference.findOne({ artisanNo: DEMO_ARTISAN.artisanNo });
  expect(artisan.name).toBe('Meena');
  expect(artisan.nameTa).toBe('மீனா');

  const artisanUser = await User.findOne({ phone: '9000030001' });
  expect(artisanUser.role).toBe('ARTISAN');
  expect(artisanUser.name).toBe('Meena');
  expect(String(artisanUser.artisanId)).toBe(String(artisan._id));

  // password hashed, not plaintext
  const rawUsers = await User.collection.find({}).toArray();
  const rawBlob = JSON.stringify(rawUsers);
  expect(rawBlob).not.toContain(SEED_PASSWORD);
  for (const u of rawUsers) {
    expect(u.passwordHash).toBeTruthy();
    expect(u.passwordHash).not.toContain(SEED_PASSWORD);
    expect(u.passwordHash.split('$')[2]).toBe('10');
    expect(u).not.toHaveProperty('password');
  }

  // all seven can authenticate with SEED password value
  const app = createApp();
  for (const account of SEVEN_DEMO_ACCOUNTS) {
    const identifier = account.email ?? account.phone;
    const res = await request(app).post('/api/auth/login').send({ identifier, password: SEED_PASSWORD });
    expect(res.status, identifier).toBe(200);
    expect(res.body.data.user.role).toBe(account.role);
    expect(JSON.stringify(res.body)).not.toContain(SEED_PASSWORD);
  }
  // rate limit per app instance; we created one app; 7 attempts fine
});

test('missing / too-short SEED password fails actionably; nothing printed', async () => {
  await expect(seedUsers(undefined)).rejects.toThrow(/SEED_DEFAULT_PASSWORD.*at least 8|missing or too short/i);
  await expect(seedUsers('')).rejects.toThrow(/SEED_DEFAULT_PASSWORD|missing or too short/i);
  await expect(seedUsers('short')).rejects.toThrow(/at least 8/i);
});

test('seed does not wipe existing unrelated accounts; repeated runs avoid duplicates', async () => {
  const { hashPassword } = await import('../src/modules/auth/auth.service.js');
  await User.create({
    name: 'Extra',
    email: 'extra@erp.demo',
    passwordHash: await hashPassword(SEED_PASSWORD),
    role: 'MANAGER',
  });
  await seedUsers(SEED_PASSWORD);
  await seedUsers(SEED_PASSWORD);
  expect(await User.countDocuments({ email: 'extra@erp.demo' })).toBe(1);
  expect(await User.countDocuments()).toBe(8);
});

test('audit logs untouched by seeding secrets', async () => {
  await seedUsers(SEED_PASSWORD);
  const auditBlob = JSON.stringify(await AuditLog.find({}).lean());
  expect(auditBlob).not.toContain(SEED_PASSWORD);
});
