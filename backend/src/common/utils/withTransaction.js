/**
 * Run `fn(session)` in a Mongo transaction when supported; otherwise run
 * `fn(null)`. Every service remains correct in fallback mode through guarded
 * atomic updates + idempotency keys + ordered recovery. `USE_TRANSACTIONS=off`
 * simply leaves `db.transactionsSupported=false`.
 */
import mongoose from 'mongoose';
import { db } from '../../config/db.js';

/**
 * @template T
 * @param {(session: import('mongoose').ClientSession|null) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withTransaction(fn) {
  if (!db.transactionsSupported) return fn(null);
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => fn(session));
  } finally {
    await session.endSession();
  }
}
