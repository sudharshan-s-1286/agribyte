import { defineConfig } from 'vitest/config';

/**
 * Single-worker tests to respect the 8 GB laptop. In-memory MongoDB tests are
 * slow; one worker keeps memory bounded.
 */
export default defineConfig({
  test: {
    environment: 'node',
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    include: ['tests/**/*.test.js', 'src/**/*.test.js'],
    testTimeout: 30000,
    hookTimeout: 30000,
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-only-jwt-secret-test-only-jwt-secret-32',
      JWT_EXPIRES_IN: '8h',
      CORS_ORIGINS: 'http://localhost:5173',
      LOG_LEVEL: 'silent',
      MONGODB_URI: '',
    },
  },
});
