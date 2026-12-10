/**
 * M0 real-database status + Section 12.5 transaction capability probe. Runs
 * against mongodb-memory-server replica set when available; disconnected case
 * tested separately. Single worker.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { checkTransactionSupport, databaseStatus, db, probeTransactions } from '../src/config/db.js';
import { startMemoryDatabase, stopMemoryDatabase } from './helpers/db.js';

test('MongoDB disconnected status is truthful', async () => {
  await mongoose.disconnect();
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/nonexistent';
  db.connectionError = 'test disconnected';
  const status = databaseStatus();
  expect(status.connected).toBe(false);
  expect(status.status).toBe('disconnected');
  expect(status.db).toBe('down');
  expect(status.missingConfiguration).toEqual([]);
});

describe('with in-memory MongoDB replica set', () => {
  let connected = false;
  beforeAll(async () => {
    try {
      await startMemoryDatabase();
      connected = true;
    } catch (err) {
      // Infrastructure bootstrap only (e.g. can't download binary / no network);
      // we still run every test we can + report. We do not `.skip` security tests.
      console.error('mongodb-memory-server failed to start:', err instanceof Error ? err.message : err);
    }
  });
  afterAll(async () => {
    await stopMemoryDatabase();
  });

  test('MongoDB connected status when configured', async () => {
    if (!connected) throw new Error('mongodb-memory-server unavailable in this environment');
    const status = databaseStatus();
    expect(status.connected).toBe(true);
    expect(status.status).toBe('connected');
    expect(status.db).toBe('up');
    expect(status.missingConfiguration).toEqual([]);
  });

  test('transaction probe returns real boolean; effective flag honours USE_TRANSACTIONS', async () => {
    if (!connected) throw new Error('mongodb-memory-server unavailable in this environment');
    const raw = await probeTransactions();
    expect(typeof raw).toBe('boolean');

    const auto = await checkTransactionSupport('auto');
    expect(auto).toBe(raw); // auto uses actual probe
    expect(db.transactionsProbeResult).toBe(raw);
    expect(db.transactionsSupported).toBe(raw);
    expect(db.transactionsMode).toBe('auto');

    const off = await checkTransactionSupport('off');
    expect(off).toBe(false);
    expect(db.transactionsSupported).toBe(false);

    // leftover probe markers cleaned up
    const count = await mongoose.connection.db.collection('_agribyte_transaction_probe').countDocuments();
    expect(count).toBe(0);
  });

  test('GET /api/health reflects connected DB + transaction probe + environment', async () => {
    if (!connected) throw new Error('mongodb-memory-server unavailable in this environment');
    await checkTransactionSupport(process.env.USE_TRANSACTIONS ?? 'auto');
    const app = createApp();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.data.database.connected).toBe(true);
    expect(res.body.data.database.status).toBe('connected');
    expect(typeof res.body.data.transactionsSupported).toBe('boolean');
    expect(res.body.data.environment).toBe('test');
  });
});
