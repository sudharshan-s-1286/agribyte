/**
 * Boot: env validation → db connect (non-fatal if unconfigured) → listen.
 * The server starts even when MongoDB isn't configured; `/api/health` reports
 * exactly what's missing; authentication/user routes require the database.
 */
import { getEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { connectDb } from './config/db.js';
import { createApp } from './app.js';

async function main() {
  let env;
  try {
    env = getEnv();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ errMessage: message }, 'invalid environment; refusing to start');
    console.error(message); // safe: validation messages contain no secret values
    process.exit(1);
  }

  await connectDb(); // logs its own precise error; doesn't kill the server

  const app = createApp();
  const port = env.PORT;

  const server = app.listen(port, () => {
    logger.info({ port, environment: env.NODE_ENV }, 'agribyte api listening');
  });

  // Graceful shutdown
  const shutdown = (signal) => {
    logger.info({ signal }, 'shutting down');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error({ errName: err instanceof Error ? err.name : typeof err }, 'fatal boot error');
  process.exit(1);
});
