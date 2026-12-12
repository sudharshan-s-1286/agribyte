// @vitest-environment jsdom
/** Accent switch re-themes the whole workspace (§3.4 / §14.6) and swaps the background photo. */
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ACCENTS, PREFS_KEY, PREFS_VERSION, PreferencesProvider, usePreferences } from './PreferencesProvider.jsx';
import { THEME_VARS } from './themes.js';

afterEach(() => { cleanup(); localStorage.clear(); });

function Switcher() {
  const prefs = usePreferences();
  return Object.keys(ACCENTS).map((key) => <button key={key} type="button" onClick={() => prefs.setAccent(key)}>{key}</button>);
}

const css = (name) => document.documentElement.style.getPropertyValue(name);

test('every accent defines the same complete set of theme variables', () => {
  const keys = Object.keys(THEME_VARS.wine).sort();
  expect(Object.keys(THEME_VARS).sort()).toEqual(Object.keys(ACCENTS).sort());
  for (const [accent, vars] of Object.entries(THEME_VARS)) expect(Object.keys(vars).sort(), accent).toEqual(keys);
});

test('every accent has its own background photo (AVIF + WebP, ≤ 300 KB WebP)', () => {
  for (const accent of Object.keys(ACCENTS)) {
    for (const ext of ['avif', 'webp']) {
      const file = join(process.cwd(), 'public', 'bg', `workspace-${accent}.${ext}`);
      expect(existsSync(file), file).toBe(true);
      if (ext === 'webp') expect(statSync(file).size, file).toBeLessThanOrEqual(300 * 1024);
    }
  }
});

test('switching accent swaps surfaces, sidebar, text tints and photo — live and persisted', async () => {
  render(<PreferencesProvider><Switcher /></PreferencesProvider>);
  expect(css('--canvas-2')).toBe(THEME_VARS.wine['canvas-2']);
  expect(css('--photo-webp')).toContain('workspace-wine.webp');

  await act(async () => { screen.getByText('forest').click(); });
  for (const name of ['accent-700', 'canvas-1', 'card-bg', 'dock-bg', 'pop-bg', 'text-2', 'wash-1', 'fallback-1']) {
    expect(css(`--${name}`), name).toBe(THEME_VARS.forest[name]);
  }
  expect(css('--photo-webp')).toContain('workspace-forest.webp');
  expect(css('--photo-avif')).toContain('workspace-forest.avif');
  expect(document.documentElement.dataset.accent).toBe('forest');
  expect(JSON.parse(localStorage.getItem(PREFS_KEY)).accent).toBe('forest');
});

test('a violet accent stored by an older version is migrated to wine once; current-version choices survive', () => {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ v: PREFS_VERSION - 1, accent: 'violet', frost: 100, sidebar: 'dock' }));
  const first = render(<PreferencesProvider><Switcher /></PreferencesProvider>);
  expect(document.documentElement.dataset.accent).toBe('wine');
  expect(JSON.parse(localStorage.getItem(PREFS_KEY))).toMatchObject({ v: PREFS_VERSION, accent: 'wine' });
  first.unmount();
  localStorage.setItem(PREFS_KEY, JSON.stringify({ v: PREFS_VERSION, accent: 'violet', frost: 100, sidebar: 'dock' }));
  render(<PreferencesProvider><Switcher /></PreferencesProvider>);
  expect(document.documentElement.dataset.accent).toBe('violet');
});
