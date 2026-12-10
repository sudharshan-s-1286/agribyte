#!/usr/bin/env node
/**
 * Time-boxed warm-up (Blueprint Section 20.6). Hits `GET /api/health` on the
 * Node API and `GET /health` on the FastAPI service to wake free-tier services
 * **10 minutes before** and again just before a demo. NOT a keep-alive pinger;
 * run it manually for a time-boxed window. No secrets. No cloud checks.
 *
 * Usage:
 *   node scripts/warmup.mjs [apiBaseUrl] [aiServiceUrl]
 *   # or env API_URL / AI_SERVICE_URL
 */
const apiBase = (process.argv[2] ?? process.env.API_URL ?? 'http://localhost:5000').replace(/\/+$/, '');
const apiUrl = apiBase.endsWith('/api') ? apiBase.slice(0, -4) : apiBase;
const aiBase = (process.argv[3] ?? process.env.AI_SERVICE_URL ?? 'http://localhost:8000').replace(/\/+$/, '');

async function ping(name, url, { deep = false } = {}) {
  const startedAt = Date.now();
  try {
    const target = deep ? `${url}?deep=1` : url;
    const res = await fetch(target, { headers: { Accept: 'application/json' } });
    const ms = Date.now() - startedAt;
    const ok = res.ok;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  status=${res.status}  ${ms}ms`);
    return ok;
  } catch (err) {
    const ms = Date.now() - startedAt;
    console.log(`FAIL  ${name}  ${ms}ms  ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

async function main() {
  const results = [];
  // Deep check wakes FastAPI via Node; direct FastAPI ping as well.
  results.push(await ping('GET /api/health', `${apiUrl}/api/health`, { deep: true }));
  results.push(await ping('GET /api/health (node)', `${apiUrl}/api/health`));
  results.push(await ping('GET /health (FastAPI)', `${aiBase}/health`));

  const ok = results.every(Boolean);
  console.log(ok ? '\nWarm-up requests sent; services responding.' : '\nSome checks failed; retry in a minute (cold start can take ~1 min).');
  process.exitCode = ok ? 0 : 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
