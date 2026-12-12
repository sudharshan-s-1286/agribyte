/** i18n keys: English + Tamil key parity; every `t('key')` used in app code exists. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import en from './en.json';
import ta from './ta.json';

function flatten(obj, prefix = '', acc = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, acc);
    else acc[key] = v;
  }
  return acc;
}

const enFlat = flatten(en);
const taFlat = flatten(ta);

test('English + Tamil have identical key sets; no empty strings', () => {
  expect(Object.keys(enFlat).sort()).toEqual(Object.keys(taFlat).sort());
  for (const [k, v] of Object.entries(enFlat)) expect(v, k).toBeTruthy();
  for (const [k, v] of Object.entries(taFlat)) expect(v, k).toBeTruthy();
});

test('every literal t(...) key referenced in source exists in English', () => {
  const root = join(process.cwd(), 'src');
  /** @type {string[]} */
  const files = [];
  (function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (/\.(jsx?|js)$/.test(entry.name)) files.push(p);
    }
  })(root);

  /** @type {Set<string>} */
  const used = new Set();
  for (const file of files) {
    if (file.includes('.test.')) continue;
    const src = readFileSync(file, 'utf8');
    let m;
    const re = /\bt\(\s*'([a-zA-Z0-9_.]+)'/g;
    while ((m = re.exec(src))) used.add(m[1]);
  }
  // A key called with { count } resolves to its i18next plural forms (key_one / key_other).
  const missing = [...used].filter((k) => !(k in enFlat) && !(`${k}_one` in enFlat && `${k}_other` in enFlat));
  expect(missing, `missing i18n keys: ${missing.join(', ')}`).toEqual([]);
});

test('dynamic keys used by nav config + welcome exist', () => {
  // navConfig stores i18n key strings rendered via t(item.labelKey).
  // eslint-disable-next-line no-undef
  return import('../app/navConfig.js').then(({ NAV_BY_ROLE, ROLE_WELCOME }) => {
    for (const items of Object.values(NAV_BY_ROLE)) {
      for (const item of items) expect(enFlat[item.labelKey], item.labelKey).toBeTruthy();
    }
    for (const welcome of Object.values(ROLE_WELCOME)) {
      expect(enFlat[welcome.titleKey], welcome.titleKey).toBeTruthy();
    }
  });
});
