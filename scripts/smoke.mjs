#!/usr/bin/env node
/**
 * Deployment verification smoke test (M0/M1). No secrets printed. Requires
 * live URLs + a seeded account + SEED_DEFAULT_PASSWORD in env. NOT run against
 * any live URL by the repo; no cloud checks performed here.
 *
 * Usage:
 *   node scripts/smoke.mjs <apiBaseUrl> <webUrl>
 *   # env: SEED_DEFAULT_PASSWORD, SEED_IDENTIFIER=manager@erp.demo
 */
const apiBase = (process.argv[2] ?? process.env.API_URL ?? 'http://localhost:5000').replace(/\/+$/, '');
const apiUrl = apiBase.endsWith('/api') ? apiBase : `${apiBase}/api`;
const webUrl = (process.argv[3] ?? process.env.WEB_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
const aiUrl = (process.argv[4] ?? process.env.AI_SERVICE_URL ?? 'http://localhost:8000').replace(/\/+$/, '');

const password = process.env.SEED_DEFAULT_PASSWORD;
const identifier = process.env.SEED_IDENTIFIER ?? 'manager@erp.demo';

let failed = 0;
function check(name, ok, detail = '') {
  if (ok) console.log(`PASS  ${name}`);
  else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function main() {
  // 1. GET /api/health
  try {
    const healthRes = await fetch(`${apiUrl}/health`, { headers: { Accept: 'application/json' } });
    const health = await healthRes.json();
    check('GET /api/health 200', healthRes.status === 200, `status=${healthRes.status}`);
    check('API reports app status', health?.data?.applicationStatus === 'ok' || health?.data?.status === 'ok');
    check('API reports database status', typeof health?.data?.database?.connected === 'boolean');
    const dbConnected = health?.data?.database?.connected === true;
    check('Database connected', dbConnected, health?.data?.database?.status ?? 'unknown');
    check('Transaction probe reported', typeof health?.data?.transactionsSupported === 'boolean');
    check('Environment reported', typeof health?.data?.environment === 'string');
    const missing = health?.data?.missingConfiguration ?? health?.data?.database?.missingConfiguration ?? [];
    if (!dbConnected) console.log(`      missing/disconnected: ${JSON.stringify(missing)}`);
  } catch (err) {
    check('GET /api/health', false, err instanceof Error ? err.message : String(err));
  }

  // 2. Login for a seeded account
  if (!password) {
    check('Login check', false, 'SEED_DEFAULT_PASSWORD is not set in env (not printed).');
  } else {
    try {
      const loginRes = await fetch(`${apiUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });
      const body = await loginRes.json();
      check('POST /api/auth/login 200', loginRes.status === 200, `status=${loginRes.status}`);
      check('Login returns token', Boolean(body?.data?.token));
      check('Login returns safe user', Boolean(body?.data?.user?.id && body?.data?.user?.role));
      check('No passwordHash in response', !JSON.stringify(body).includes('passwordHash'));

      // 3. GET /api/auth/me + read-only ERP endpoints with token
      if (body?.data?.token) {
        const headers = { Authorization: `Bearer ${body.data.token}` };
        const meRes = await fetch(`${apiUrl}/auth/me`, { headers });
        check('GET /api/auth/me with token', meRes.status === 200, `status=${meRes.status}`);
        for (const path of ['/orders?limit=5', '/materials?limit=5', '/batches?limit=5', '/dashboard/summary', '/reports/inventory-status', '/ai/tools']) {
          const r = await fetch(`${apiUrl}${path}`, { headers });
          check(`GET /api${path}`, r.status === 200, `status=${r.status}`);
        }
        const askRes = await fetch(`${apiUrl}/ai/ask`, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: 'Which materials are low in stock?' }),
        });
        const askBody = await askRes.json();
        check('POST /api/ai/ask 200', askRes.status === 200 && askBody?.data?.isGenerative === false, `status=${askRes.status}`);
      }
      // 4. Wrong role / no token checks
      const noToken = await fetch(`${apiUrl}/users`, { headers: { Accept: 'application/json' } });
      check('No token → 401', noToken.status === 401, `status=${noToken.status}`);
    } catch (err) {
      check('Login check', false, err instanceof Error ? err.message : String(err));
    }
  }

  // 5. FastAPI health (optional)
  try {
    const aiRes = await fetch(`${aiUrl}/health`, { headers: { Accept: 'application/json' } });
    check('FastAPI GET /health 200', aiRes.status === 200, `status=${aiRes.status}`);
  } catch (err) {
    console.log(`INFO  FastAPI /health unreachable (${err instanceof Error ? err.message : String(err)}); Node fallback handles recommendations.`);
  }

  // 6. Frontend serves
  try {
    const webRes = await fetch(webUrl);
    const html = await webRes.text();
    check('Frontend page serves', webRes.status === 200, `status=${webRes.status}`);
    check('Frontend has app root', html.includes('id="root"') || html.includes('AgriByte'));
  } catch (err) {
    check('Frontend page serves', false, err instanceof Error ? err.message : String(err));
  }

  console.log(failed === 0 ? '\nAll smoke checks passed.' : `\n${failed} check(s) failed.`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
