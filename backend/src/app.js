/**
 * Express application factory. No listening here (tests + server share it).
 *
 * Pipeline (Section 11.1):
 *   requestId → helmet → cors(allowlist) → rateLimit → json(100kb)
 *   → mongoSanitize → routes(authenticate → authorize → validate → controller
 *   → service → model) → notFound → errorHandler
 *
 * Public: `POST /api/auth/login`, `GET /api/health`. Everything else requires
 * `authenticate` + `authorize`. `trust proxy` = 1 for Render. No wildcard CORS.
 * No secrets in logs. No stack in production responses.
 */
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { getEnv } from './config/env.js';
import { scrubSecrets, logger } from './config/logger.js';
import { requestId } from './common/middleware/requestId.js';
import { mongoSanitize } from './common/middleware/mongoSanitize.js';
import { createGeneralRateLimiter } from './common/middleware/rateLimit.js';
import { errorHandler, notFound } from './common/errors/errorHandler.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createUsersRouter } from './modules/auth/users.routes.js';
import { createCustomersRouter } from './modules/masterdata/customers.routes.js';
import { createProductsRouter } from './modules/masterdata/products.routes.js';
import { createSuppliersRouter } from './modules/masterdata/suppliers.routes.js';
import { createMaterialsRouter } from './modules/inventory/materials.routes.js';
import { createInventoryRouter } from './modules/inventory/inventory.routes.js';
import { createOrdersRouter } from './modules/orders/orders.routes.js';
import { createPurchaseOrdersRouter } from './modules/procurement/purchaseOrders.routes.js';
import { createArtisansRouter } from './modules/artisans/artisans.routes.js';
import { createBatchesRouter } from './modules/production/batches.routes.js';
import { createAttendanceRouter } from './modules/workforce/attendance.routes.js';
import { createProductionEntriesRouter } from './modules/production/productionEntries.routes.js';
import { createMeRouter } from './modules/me/me.routes.js';
import { createAiRouter } from './modules/ai/ai.routes.js';
import { createQualityRouter, createInspectionsRouter } from './modules/quality/quality.routes.js';
import { createWageRatesRouter, createWagesRouter, createPaymentsRouter } from './modules/wages/wages.routes.js';
import { createDashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { createReportsRouter } from './modules/reports/reports.routes.js';

export function createApp() {
  const env = getEnv();
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render sits behind a proxy; per-IP rate limiting stays correct.

  app.use(requestId);
  app.use(helmet());

  const allowedOrigins = env.CORS_ORIGINS;
  app.use(
    cors({
      origin(origin, callback) {
        // Non-browser clients (curl, health checks) send no Origin.
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        return callback(null, false); // no CORS header; no wildcard; no error leak
      },
      credentials: false,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'Idempotency-Key', 'X-Filename'],
      exposedHeaders: ['X-Request-Id'],
      maxAge: 600,
    }),
  );

  app.use(createGeneralRateLimiter());
  app.use(express.json({ limit: '100kb', strict: true }));
  app.use(mongoSanitize());

  // Request logging — never bodies; URLs scrubbed; no Authorization.
  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.on('finish', () => {
      logger.info(
        {
          requestId: req.id,
          method: req.method,
          url: scrubSecrets(req.originalUrl ?? req.url ?? ''),
          status: res.statusCode,
          ms: Date.now() - startedAt,
        },
        'request',
      );
    });
    next();
  });

  app.use('/api/health', createHealthRouter());
  app.use('/api/auth', createAuthRouter());
  app.use('/api/users', createUsersRouter());
  app.use('/api/customers', createCustomersRouter());
  app.use('/api/products', createProductsRouter());
  app.use('/api/suppliers', createSuppliersRouter());
  app.use('/api/materials', createMaterialsRouter());
  app.use('/api/inventory', createInventoryRouter());
  app.use('/api/orders', createOrdersRouter());
  app.use('/api/purchase-orders', createPurchaseOrdersRouter());
  app.use('/api/artisans', createArtisansRouter());
  app.use('/api/batches', createBatchesRouter());
  app.use('/api/attendance', createAttendanceRouter());
  app.use('/api/production-entries', createProductionEntriesRouter());
  app.use('/api/me', createMeRouter());
  app.use('/api/ai', createAiRouter());
  app.use('/api/quality', createQualityRouter());
  app.use('/api/inspections', createInspectionsRouter());
  app.use('/api/wage-rates', createWageRatesRouter());
  app.use('/api/wages', createWagesRouter());
  app.use('/api/payments', createPaymentsRouter());
  app.use('/api/dashboard', createDashboardRouter());
  app.use('/api/reports', createReportsRouter());

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export default createApp;
