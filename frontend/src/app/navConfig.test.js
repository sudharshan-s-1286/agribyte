import { expect, test } from 'vitest';
import { NAV_BY_ROLE, navForRole, ROLES, ROLE_WELCOME, welcomeForRole } from './navConfig.js';
import { isValidIdentifier } from '../lib/validation.js';

test('seven roles; per-role navigation; only implemented routes linked; no fake screens', () => {
  expect(ROLES).toEqual(['ADMIN','MANAGER','STOREKEEPER','SUPERVISOR','INSPECTOR','ACCOUNTANT','ARTISAN']);
  for (const role of ROLES) {
    const items = NAV_BY_ROLE[role];
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]).toMatchObject({ key: 'dashboard', to: '/dashboard', implemented: true }); // every role lands on Dashboard
    expect(items.some((i) => i.key === 'home')).toBe(false); // no Home launcher
    for (const item of items) {
      if (item.implemented) expect(item.to).toBeTruthy();
      else expect(item.implemented).toBe(false);
    }
    expect(welcomeForRole(role).titleKey).toBe(ROLE_WELCOME[role].titleKey);
  }
  expect(navForRole('ADMIN').some((i) => i.key === 'users')).toBe(true);
  expect(navForRole('STOREKEEPER').some((i) => i.key === 'inventory')).toBe(true);
  expect(navForRole('ARTISAN').some((i) => i.key === 'myWages')).toBe(true);
  expect(navForRole(null)).toEqual([]);
});

test('role welcome titles match required workspaces', () => {
  expect(ROLE_WELCOME.ADMIN.workspace).toBe('Administration workspace');
  expect(ROLE_WELCOME.MANAGER.workspace).toBe('Cluster management workspace');
  expect(ROLE_WELCOME.STOREKEEPER.workspace).toBe('Inventory workspace');
  expect(ROLE_WELCOME.SUPERVISOR.workspace).toBe('Production workspace');
  expect(ROLE_WELCOME.INSPECTOR.workspace).toBe('Quality workspace');
  expect(ROLE_WELCOME.ACCOUNTANT.workspace).toBe('Finance workspace');
  expect(ROLE_WELCOME.ARTISAN.workspace).toBe('My Work workspace');
});

test('identifier validation accepts email or locked phone', () => {
  expect(isValidIdentifier('a@b.demo')).toBe(true);
  expect(isValidIdentifier('9000030001')).toBe(true);
  expect(isValidIdentifier('12345')).toBe(false);
  expect(isValidIdentifier('a@b')).toBe(false);
});
