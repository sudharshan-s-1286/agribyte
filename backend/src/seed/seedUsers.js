/**
 * `npm run seed:users` — idempotent development seed for the seven M1 accounts
 * (Blueprint Section 24 + M1). Passwords come ONLY from `SEED_DEFAULT_PASSWORD`
 * (min 8). Nothing is hardcoded; passwords are never printed or logged. Hash
 * (bcryptjs cost 10) before saving. No duplicates. Safe to re-run.
 *
 * Requires `MONGODB_URI`. Minimal artisan reference for ART-001 Meena is
 * created/safely upserted; full artisan management is M2.
 */
import mongoose from 'mongoose';
import { hashPassword } from '../modules/auth/auth.service.js';
import { PASSWORD_MIN_LENGTH as MIN_LEN } from '../config/constants.js'; // single floor re-exported below
import { User } from '../modules/auth/user.model.js';
import { ArtisanReference } from './artisanReference.model.js';
import { loadDotEnv } from '../config/env.js';

export const SEVEN_DEMO_ACCOUNTS = Object.freeze([
  { name: 'Cluster Administrator', email: 'admin@erp.demo', role: 'ADMIN' },
  { name: 'Cluster Manager', email: 'manager@erp.demo', role: 'MANAGER' },
  { name: 'Cluster Storekeeper', email: 'store@erp.demo', role: 'STOREKEEPER' },
  { name: 'Production Supervisor', email: 'supervisor@erp.demo', role: 'SUPERVISOR' },
  { name: 'Quality Inspector', email: 'inspector@erp.demo', role: 'INSPECTOR' },
  { name: 'Cluster Accountant', email: 'accounts@erp.demo', role: 'ACCOUNTANT' },
  { name: 'Meena', phone: '9000030001', role: 'ARTISAN' }, // ART-001 Meena
]);

export const DEMO_ARTISAN = Object.freeze({
  artisanNo: 'ART-001',
  name: 'Meena',
  nameTa: 'மீனா',
  phone: '9000030001',
  village: 'Vellalur',
  skills: ['WEAVING'],
  paymentPreference: 'CASH',
  status: 'ACTIVE',
});

/** Pure helper (testable): build validated seed payloads; never returns plaintext. */
export function buildSeedAccountDefinitions() {
  return SEVEN_DEMO_ACCOUNTS.map((account) => ({ ...account }));
}

/**
 * Seed against an already-connected mongoose. Idempotent. `passwordPlain` is
 * the one-time plaintext read from env; it is hashed before saving and never
 * printed. Returns counts only.
 * @param {string} passwordPlain
 */
export async function seedUsers(passwordPlain) {
  if (typeof passwordPlain !== 'string' || passwordPlain.length < MIN_LEN) {
    throw new Error(
      `SEED_DEFAULT_PASSWORD is missing or too short. Set SEED_DEFAULT_PASSWORD to a value of at least ${MIN_LEN} characters ` +
        '(in backend/.env or the environment). It will never be printed.',
    );
  }

  // 1) Minimal artisan reference for ART-001 Meena (safe upsert).
  let artisan = await ArtisanReference.findOne({ artisanNo: DEMO_ARTISAN.artisanNo });
  if (!artisan) {
    artisan = await ArtisanReference.create(DEMO_ARTISAN);
  } else if (!artisan.phone) {
    artisan.phone = DEMO_ARTISAN.phone;
    await artisan.save();
  }
  const artisanId = artisan._id;

  let created = 0;
  let existing = 0;

  for (const account of SEVEN_DEMO_ACCOUNTS) {
    const identifierQuery = account.email ? { email: account.email } : { phone: account.phone };
    let user = await User.findOne(identifierQuery);

    if (user) {
      existing += 1;
      // Safe repeated runs: don't overwrite passwords or roles; only fill a
      // missing artisan link for the artisan account.
      if (account.role === 'ARTISAN' && !user.artisanId) {
        user.artisanId = artisanId;
        await user.save();
      }
      continue;
    }

    const passwordHash = await hashPassword(passwordPlain); // bcryptjs cost 10
    await User.create({
      name: account.name,
      email: account.email,
      phone: account.phone,
      passwordHash,
      role: account.role,
      artisanId: account.role === 'ARTISAN' ? artisanId : null,
      status: 'ACTIVE',
      language: 'en',
      mustChangePassword: false,
    });
    created += 1;
  }

  return { created, existing, total: SEVEN_DEMO_ACCOUNTS.length };
}

async function main() {
  loadDotEnv();

  const mongodbUri = process.env.MONGODB_URI?.trim();
  const seedPassword = process.env.SEED_DEFAULT_PASSWORD;

  if (!mongodbUri) {
    throw new Error(
      'MONGODB_URI is not configured. Set MONGODB_URI to your MongoDB Atlas connection string ' +
        '(e.g. in backend/.env). No database account has been created.',
    );
  }
  if (!seedPassword || seedPassword.length < MIN_LEN) {
    throw new Error(
      `SEED_DEFAULT_PASSWORD is required. Set it to a password of at least ${MIN_LEN} characters ` +
        'in backend/.env or the environment. It will never be printed.',
    );
  }

  await mongoose.connect(mongodbUri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 });
  try {
    // Build indexes explicitly (autoIndex is off in production).
    await User.syncIndexes();
    await ArtisanReference.syncIndexes();

    const result = await seedUsers(seedPassword);
    // Print identifiers + counts only. NEVER print passwords.
    console.log(`seed:users complete — created=${result.created} existing=${result.existing} total=${result.total}`);
    for (const account of SEVEN_DEMO_ACCOUNTS) {
      const identifier = account.email ?? account.phone;
      console.log(` - ${identifier}  ${account.role}  ${identifier === DEMO_ARTISAN.phone ? 'ART-001 Meena' : ''}`.trimEnd());
    }
  } finally {
    await mongoose.disconnect();
  }
}

// Run when invoked directly (npm run seed:users), not when imported in tests.
const invokedDirectly = process.argv[1] && process.argv[1].endsWith('seedUsers.js');
if (invokedDirectly) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
