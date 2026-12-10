/**
 * MongoDB Atlas (Mongoose). Connection pooling `maxPoolSize: 10`,
 * `serverSelectionTimeoutMS: 8000`, TLS handled by Atlas `mongodb+srv`.
 * Strict + `sanitizeFilter`. Automatic index creation OFF in production
 * (`npm run db:indexes` builds indexes). Transaction support is *probed* at
 * startup — never assumed. `USE_TRANSACTIONS=auto|on|off`. Connection
 * failures are logged; the HTTP server can still start; health reports truth.
 */
import mongoose from 'mongoose';
import { getEnv } from './env.js';
import { scrubSecrets, logger } from './logger.js';

mongoose.set('strictQuery', true);
mongoose.set('sanitizeFilter', true);
mongoose.set('autoIndex', (process.env.NODE_ENV ?? 'development') !== 'production');

/** Runtime DB + transaction probe state (real, not assumed). */
export const db = {
  transactionsSupported: false, // effective, after USE_TRANSACTIONS override
  transactionsProbeResult: false, // raw probe result
  transactionsMode: 'auto',
  lastProbeAt: null,
  connectionError: null,
  transactionsProbeError: null,
};

function safeErrorMessage(err) {
  return scrubSecrets(err instanceof Error ? err.message : String(err)).slice(0, 300);
}

function readTransactionsMode() {
  const mode = process.env.USE_TRANSACTIONS ?? 'auto';
  return mode === 'on' || mode === 'off' ? mode : 'auto';
}

/**
 * Trivial multi-document transaction probe (Section 12.5). Inserts + removes a
 * marker inside one transaction. Returns whether the deployment supports
 * transactions. Cleans up any leftover marker. No secrets. Does not assume.
 * @returns {Promise<boolean>}
 */
export async function probeTransactions() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    db.transactionsProbeError = 'database not connected';
    return false;
  }
  const collection = mongoose.connection.db.collection('_agribyte_transaction_probe');
  const markerId = new mongoose.Types.ObjectId();
  const session = await mongoose.startSession();
  let supported = false;
  try {
    await session.withTransaction(async () => {
      await collection.insertOne({ _id: markerId, probe: true, at: new Date() }, { session });
      await collection.deleteOne({ _id: markerId }, { session });
    });
    supported = true;
    db.transactionsProbeError = null;
  } catch (err) {
    supported = false;
    db.transactionsProbeError = safeErrorMessage(err);
  } finally {
    await session.endSession();
    // Clean up any marker in case a partial/aborted attempt left one.
    try {
      await collection.deleteOne({ _id: markerId });
    } catch (cleanupErr) {
      logger.warn({ errMessage: safeErrorMessage(cleanupErr) }, 'transaction probe cleanup failed');
    }
  }
  db.lastProbeAt = new Date().toISOString();
  return supported;
}

/**
 * Run the probe and compute effective `transactionsSupported` from
 * `USE_TRANSACTIONS`. `auto` uses probe; `off` forces off; `on` requests on
 * (probe still runs; `transactionsProbeResult` reports actual support).
 * @param {'auto'|'on'|'off'} [mode]
 */
export async function checkTransactionSupport(mode = readTransactionsMode()) {
  db.transactionsMode = mode;
  if (mode === 'off') {
    db.transactionsSupported = false;
    db.transactionsProbeResult = false;
    db.transactionsProbeError = null;
    db.lastProbeAt = new Date().toISOString();
    return db.transactionsSupported;
  }
  const probeResult = await probeTransactions();
  db.transactionsProbeResult = probeResult;
  db.transactionsSupported = mode === 'on' ? true : probeResult;
  return db.transactionsSupported;
}

/**
 * Connect to MongoDB. Returns false (not throw) when unconfigured/failed; the
 * server stays up and `/api/health` reports precisely what is wrong.
 * @returns {Promise<boolean>}
 */
export async function connectDb() {
  let env;
  try {
    env = getEnv();
  } catch (err) {
    db.connectionError = safeErrorMessage(err);
    logger.error({ errMessage: db.connectionError }, 'environment invalid; database not connected');
    return false;
  }

  if (!env.MONGODB_URI) {
    db.connectionError = 'MONGODB_URI is not configured';
    db.transactionsSupported = false;
    db.transactionsProbeResult = false;
    logger.warn(
      { missingConfiguration: ['MONGODB_URI'] },
      'MongoDB not configured. Set MONGODB_URI (MongoDB Atlas). Health will report not_configured.',
    );
    return false;
  }

  try {
    await mongoose.connect(env.MONGODB_URI, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 8000,
      autoIndex: (process.env.NODE_ENV ?? 'development') !== 'production',
      // Fail-fast per request anyway; don't let startup hang forever.
    });
    db.connectionError = null;
    logger.info({ dbName: mongoose.connection.name }, 'mongodb connected');
    await checkTransactionSupport(env.USE_TRANSACTIONS);
    return true;
  } catch (err) {
    db.connectionError = safeErrorMessage(err);
    db.transactionsSupported = false;
    db.transactionsProbeResult = false;
    logger.error({ errMessage: db.connectionError }, 'mongodb connection failed');
    return false;
  }
}

export async function disconnectDb() {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}

/** Real-time DB connectivity + exact missing configuration. */
export function databaseStatus() {
  const readyState = mongoose.connection.readyState; // 0 disconnected 1 connected 2 connecting 3 disconnecting
  const connected = readyState === 1;

  const configured = Boolean((process.env.MONGODB_URI ?? '').trim());

  const missingConfiguration = configured ? [] : ['MONGODB_URI'];
  let status;
  if (connected) status = 'connected';
  else if (!configured) status = 'not_configured';
  else status = 'disconnected';

  return {
    connected,
    status,
    readyState,
    dbName: connected ? mongoose.connection.name : null,
    missingConfiguration,
    error: db.connectionError ? scrubSecrets(String(db.connectionError)) : null,
    // Convenience alias used in deployment smoke checks.
    db: connected ? 'up' : 'down',
  };
}

/** Convenience accessor for `withTransaction`. */
export function transactionsSupported() {
  return db.transactionsSupported;
}

export { mongoose };
