/**
 * `npm run seed:admin` — idempotent bootstrap for the single initial ADMIN
 * account (`admin@erp.demo` or `ADMIN_EMAIL`). Password comes ONLY from
 * `ADMIN_PASSWORD` (min 8). Never hardcoded, never fallback, never printed.
 * Does NOT create any other demo role accounts and never resets an existing
 * admin's password.
 */
import mongoose from 'mongoose';
import { hashPassword } from '../modules/auth/auth.service.js';
import { PASSWORD_MIN_LENGTH as MIN_LEN, USER_STATUS } from '../config/constants.js';
import { User } from '../modules/auth/user.model.js';
import { loadDotEnv } from '../config/env.js';

export const DEFAULT_ADMIN_EMAIL = 'admin@erp.demo';

/**
 * Bootstrap the single ADMIN account against an already-connected mongoose.
 * @param {string} passwordPlain
 * @param {string} [adminEmail]
 */
export async function seedAdmin(passwordPlain, adminEmail = DEFAULT_ADMIN_EMAIL) {
  const email = String(adminEmail || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new Error('ADMIN_EMAIL must be a valid email address.');
  }
  if (typeof passwordPlain !== 'string' || passwordPlain.length < MIN_LEN) {
    throw new Error(
      `ADMIN_PASSWORD is missing or too short. Set ADMIN_PASSWORD to a value of at least ${MIN_LEN} characters ` +
        '(in backend/.env or environment). It will never be printed.',
    );
  }

  const existing = await User.findOne({ email });
  if (existing) {
    return { created: 0, existing: 1, email };
  }

  const passwordHash = await hashPassword(passwordPlain);
  await User.create({
    name: 'Cluster Administrator',
    email,
    passwordHash,
    role: 'ADMIN',
    artisanId: null,
    status: USER_STATUS.ACTIVE,
    language: 'en',
    mustChangePassword: false,
  });

  return { created: 1, existing: 0, email };
}

async function main() {
  loadDotEnv();
  const mongodbUri = process.env.MONGODB_URI?.trim();
  const adminPassword = process.env.ADMIN_PASSWORD;
  const adminEmail = process.env.ADMIN_EMAIL?.trim() || DEFAULT_ADMIN_EMAIL;

  if (!mongodbUri) {
    throw new Error('MONGODB_URI is not configured. Cannot bootstrap admin.');
  }
  if (!adminPassword || adminPassword.length < MIN_LEN) {
    throw new Error(
      `ADMIN_PASSWORD is required. Set it to a password of at least ${MIN_LEN} characters ` +
        'in backend/.env or environment. It will never be printed.',
    );
  }

  await mongoose.connect(mongodbUri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 });
  try {
    const result = await seedAdmin(adminPassword, adminEmail);
    console.log(`admin bootstrap complete: created=${result.created}, existing=${result.existing}`);
  } finally {
    await mongoose.disconnect();
  }
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('seedAdmin.js')) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
