/** Sidebar fit-to-height: density tiers, no folding, truncation with a Customize row, saved prefs. */
import { expect, test } from 'vitest';
import { DENSITY, applySidebarPrefs, fitSidebar, lockedKeys, neededHeight } from './sidebarLayout.js';
import { NAV_META, ROLES, groupNav, navForRole } from './navConfig.js';

const admin = navForRole('ADMIN');
const adminGroups = groupNav(admin);
const count = (groups) => groups.reduce((n, g) => n + g.items.length, 0);

test('unknown height (jsdom) → comfortable, everything shown', () => {
  for (const mode of ['open', 'dock']) {
    const fit = fitSidebar(adminGroups, 0, mode);
    expect(fit.tier.name).toBe('comfortable');
    expect(fit.cut).toBe(0);
    expect(count(fit.groups)).toBe(admin.length);
  }
});

test('picks the largest tier that fits, in both modes', () => {
  for (const mode of ['open', 'dock']) {
    const [comfortable, compact, dense] = DENSITY[mode];
    expect(fitSidebar(adminGroups, neededHeight(adminGroups, comfortable), mode).tier.name).toBe('comfortable');
    expect(fitSidebar(adminGroups, neededHeight(adminGroups, comfortable) - 1, mode).tier.name).toBe('compact');
    expect(fitSidebar(adminGroups, neededHeight(adminGroups, compact) - 1, mode).tier.name).toBe('dense');
    const exact = fitSidebar(adminGroups, neededHeight(adminGroups, dense), mode);
    expect(exact.tier.name).toBe('dense');
    expect(exact.cut).toBe(0);
  }
});

test('dense overflow: saved order until full, locked pages kept, room for the Customize row', () => {
  for (const mode of ['open', 'dock']) {
    const dense = DENSITY[mode][2];
    for (const available of [200, 320, 450, neededHeight(adminGroups, dense) - 1]) {
      const fit = fitSidebar(adminGroups, available, mode, lockedKeys(admin));
      const shown = fit.groups.flatMap((g) => g.items.map((i) => i.key));
      expect(fit.cut).toBeGreaterThan(0);
      expect(shown.length + fit.cut).toBe(admin.length);
      expect(shown).toContain('dashboard');
      expect(shown).toContain('settings');
      // never taller than the space, including the Customize row
      expect(neededHeight(fit.groups, dense) + dense.row + dense.sep).toBeLessThanOrEqual(available);
      // the non-locked pages shown are a prefix of the saved order
      const free = adminGroups.flatMap((g) => g.items).map((i) => i.key).filter((k) => k !== 'dashboard' && k !== 'settings');
      const shownFree = shown.filter((k) => k !== 'dashboard' && k !== 'settings');
      expect(free.slice(0, shownFree.length)).toEqual(shownFree);
    }
  }
});

test('every role fits fully at the measured 900 px nav heights (dock 638 px, open 627 px)', () => {
  for (const role of ROLES) {
    const groups = groupNav(navForRole(role));
    expect(fitSidebar(groups, 638, 'dock').cut).toBe(0);
    expect(fitSidebar(groups, 627, 'open').cut).toBe(0);
  }
});

test('AI pages are ordinary sidebar items (no separate AI menu)', () => {
  const keys = fitSidebar(adminGroups, 2000, 'dock').groups.flatMap((g) => g.items.map((i) => i.key));
  expect(keys).toContain('aiInsights');
  expect(keys).toContain('chatbot');
});

test('applySidebarPrefs: order within groups, hidden pages and groups, locked pages stay', () => {
  const prefs = { order: ['users', 'artisans', 'settings', 'activity'], hidden: ['reports', 'dashboard'], hiddenGroups: ['system'] };
  const { visible, groups, hiddenCount } = applySidebarPrefs(admin, prefs);
  const keys = visible.map((i) => i.key);
  expect(keys).not.toContain('reports');
  expect(keys).toContain('dashboard'); // locked
  expect(keys).toContain('settings'); // locked even though System is hidden
  expect(keys).not.toContain('activity');
  expect(keys).not.toContain('chatbot');
  expect(groups.find((g) => g.group === 'people').items.map((i) => i.key)).toEqual(['users', 'artisans']);
  expect(hiddenCount).toBe(admin.length - visible.length);
  for (const item of visible) expect(NAV_META[item.key]).toBeTruthy();
});

test('every role locks Dashboard and Settings', () => {
  expect([...lockedKeys(navForRole('ARTISAN'))].sort()).toEqual(['dashboard', 'settings']);
  expect([...lockedKeys(admin)].sort()).toEqual(['dashboard', 'settings']);
});
